import { chmod, mkdtemp, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { setTimeout as delay } from 'node:timers/promises'
import { digestPattern, eligible, image, repository } from './engine.mjs'

export async function snapshotDatabase(dir = '/data') {
  const temporary = await mkdtemp(join(dir, '.pre-update-'))
  try {
    const file = join(temporary, 'app.db')
    const db = new Database(join(dir, 'app.db'), { readonly: true })
    try {
      await db.backup(file)
    } finally {
      db.close()
    }
    await chmod(file, 0o600)
    await rename(file, join(dir, 'app.db.pre-update'))
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

function endpoints(old) {
  return Object.entries(old.NetworkSettings.Networks).map(([name, network]) => [
    name,
    { Aliases: network.Aliases, IPAMConfig: network.IPAMConfig },
  ])
}

export function replacement(old, next, defaults = {}) {
  // 只继承用户覆盖的环境变量和标签，运行命令、探针等以新镜像为准。
  const env = new Map()
  for (const value of next.Config.Env ?? [])
    env.set(value.split('=', 1)[0], value)
  for (const value of old.Config.Env ?? []) {
    if (!value.startsWith('APP_VERSION=') && !defaults.Env?.includes(value)) {
      env.set(value.split('=', 1)[0], value)
    }
  }
  const labels = { ...next.Config.Labels }
  for (const [key, value] of Object.entries(old.Config.Labels ?? {})) {
    if (defaults.Labels?.[key] !== value) labels[key] = value
  }
  const { Cmd, Entrypoint, Healthcheck, ExposedPorts, WorkingDir, User } =
    next.Config
  const networks = endpoints(old)
  const host = { ...old.HostConfig }
  if (networks.length > 1) host.NetworkMode = networks[0][0]
  return {
    Cmd,
    Entrypoint,
    Healthcheck,
    ExposedPorts,
    WorkingDir,
    User,
    Image: image,
    Env: [...env.values()],
    Labels: { ...labels, 'com.docker.compose.image': next.Id },
    HostConfig: host,
    NetworkingConfig: {
      EndpointsConfig: Object.fromEntries(networks.slice(0, 1)),
    },
  }
}

async function waitHealthy(api, id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    await delay(2000)
    const { State } = await api('GET', '/containers/' + id + '/json')
    if (State.Health?.Status === 'healthy') return
    if (!State.Running || State.Health?.Status === 'unhealthy') break
  }
  throw Error('Replacement did not become healthy')
}

export async function replace(
  api,
  id,
  digest,
  healthy = waitHealthy,
  snapshot = snapshotDatabase,
) {
  if (!/^[a-f0-9]{64}$/.test(id) || !digestPattern.test(digest))
    throw Error('Invalid request')
  const target = '/containers/' + id
  const old = await api('GET', target + '/json')
  if (!eligible(old) || old.Id !== id) throw Error('Unexpected container')
  console.log('Pulling GoEat from GHCR')
  await api(
    'POST',
    '/images/create?fromImage=' +
      encodeURIComponent(repository) +
      '&tag=latest',
    undefined,
    true,
  )
  const next = await api('GET', '/images/' + image + '/json')
  if (!next.RepoDigests?.includes(repository + '@' + digest))
    throw Error('Registry version changed')
  if (next.Id === old.Image) return
  const previous = await api('GET', '/images/' + old.Image + '/json').catch(
    () => null,
  )
  const config = replacement(old, next, previous?.Config)
  try {
    await snapshot()
  } catch (error) {
    console.warn('[update] 更新前数据库快照失败', error.code ?? 'unknown')
  }
  await api('POST', target + '/stop?t=20')
  let created
  let renamed = false
  try {
    await api('POST', target + '/rename?name=goeat-previous-' + id.slice(0, 12))
    renamed = true
    created = await api('POST', '/containers/create?name=goeat', config)
    const candidate = await api('GET', '/containers/' + created.Id + '/json')
    if (candidate.Image !== next.Id)
      throw Error('Image changed during replacement')
    for (const [name, EndpointConfig] of endpoints(old).slice(1)) {
      await api('POST', '/networks/' + encodeURIComponent(name) + '/connect', {
        Container: created.Id,
        EndpointConfig,
      })
    }
    await api('POST', '/containers/' + created.Id + '/start')
    await healthy(api, created.Id)
  } catch (error) {
    console.error('Restoring previous GoEat container')
    if (created) await api('DELETE', '/containers/' + created.Id + '?force=1')
    if (renamed) await api('POST', target + '/rename?name=goeat')
    await api('POST', target + '/start')
    throw error
  }
  await api('DELETE', target)
  // 不强制删除仍被其他容器引用的镜像。
  await api('DELETE', '/images/' + old.Image + '?force=0&noprune=1').catch(
    () => {},
  )
  console.log('GoEat updated')
}
