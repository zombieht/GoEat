import http from 'node:http'
import { hostname } from 'node:os'

export const socket = '/var/run/docker.sock'
export const repository = 'ghcr.io/zombieht/goeat'
export const image = repository + ':latest'
export const helper = 'goeat-update'
export const digestPattern = /^sha256:[a-f0-9]{64}$/

// Docker errors may include host paths and configuration. Keep them out of responses.
export function request(method, path, body, pull = false) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: socket,
        method,
        path,
        signal: AbortSignal.timeout(pull ? 900000 : 45000),
        headers: body ? { 'Content-Type': 'application/json' } : {},
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('error', reject)
        res.on('data', (chunk) => {
          text += chunk
          if (pull) {
            const lines = text.split('\n')
            text = lines.pop()
            if (lines.some((line) => /"error(Detail)?"\s*:/.test(line))) {
              req.destroy(new Error('Docker pull failed'))
            }
          }
        })
        res.on('end', () => {
          if (
            res.statusCode < 200 ||
            res.statusCode >= 300 ||
            (pull && /"error(Detail)?"\s*:/.test(text))
          ) {
            return reject(
              Object.assign(new Error('Docker request failed'), {
                status: res.statusCode,
              }),
            )
          }
          try {
            resolve(!pull && text ? JSON.parse(text) : null)
          } catch (e) {
            reject(e)
          }
        })
      },
    )
    req.on('error', reject)
    req.end(body ? JSON.stringify(body) : undefined)
  })
}

export async function engine() {
  const { ApiVersion } = await request('GET', '/version')
  if (!/^1\.\d+$/.test(ApiVersion)) throw Error('Invalid Docker API version')
  return (method, path, body, pull) =>
    request(method, '/v' + ApiVersion + path, body, pull)
}

export function eligible(container) {
  return (
    container.Config.Image === image &&
    container.Name === '/goeat' &&
    container.State.Running &&
    container.Config.Labels?.['com.docker.compose.service'] === 'goeat' &&
    container.Mounts.some(
      (m) =>
        m.Destination === '/data' &&
        m.RW &&
        ['volume', 'bind'].includes(m.Type),
    ) &&
    container.Mounts.some(
      (m) => m.Destination === socket && m.Source === socket,
    ) &&
    container.Config.Healthcheck?.Test?.[0] === 'CMD'
  )
}

export async function currentContainer(api) {
  const id = hostname()
  if (!/^[a-f0-9]{12,64}$/.test(id)) return null
  const current = await api('GET', '/containers/' + id + '/json')
  return current.Id.startsWith(id) && eligible(current) ? current : null
}

export async function running(api) {
  try {
    const job = await api('GET', '/containers/' + helper + '/json')
    return job.State.Running || job.State.Status === 'created'
  } catch (e) {
    if (e.status === 404) return false
    throw e
  }
}

export async function launch(api, current, digest) {
  if (!eligible(current) || !digestPattern.test(digest))
    throw Error('Invalid target')
  // A fixed name also acts as a daemon-wide lock during concurrent requests.
  const job = await api('POST', '/containers/create?name=' + helper, {
    Image: current.Image,
    Entrypoint: ['node', '/app/updater/run.mjs'],
    Cmd: [current.Id, digest],
    HostConfig: {
      AutoRemove: true,
      NetworkMode: 'none',
      Binds: [socket + ':' + socket],
    },
  })
  try {
    await api('POST', '/containers/' + job.Id + '/start')
  } catch (error) {
    await api('DELETE', '/containers/' + job.Id + '?v=1').catch(() => {})
    throw error
  }
}
