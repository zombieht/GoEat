import { setTimeout as delay } from 'node:timers/promises'
import { digestPattern, eligible, image, repository } from './engine.mjs'

export function replacement(old, next) {
  // Keep Compose configuration, dropping the old image's version and generated hostname.
  const { Env, Labels, ...config } = old.Config
  delete config.Hostname
  const networks = Object.fromEntries(
    Object.entries(old.NetworkSettings.Networks).map(([name, network]) => [
      name,
      { Aliases: network.Aliases, IPAMConfig: network.IPAMConfig },
    ]),
  )
  return {
    ...config,
    Image: image,
    Env: Env.filter((value) => !value.startsWith('APP_VERSION=')),
    Labels: {
      ...Labels,
      ...next.Config.Labels,
      'com.docker.compose.image': next.Id,
    },
    HostConfig: old.HostConfig,
    NetworkingConfig: { EndpointsConfig: networks },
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

export async function replace(api, id, digest, healthy = waitHealthy) {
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
  const config = replacement(old, next)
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
  console.log('GoEat updated')
}
