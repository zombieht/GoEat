import { digestPattern, repository } from './engine.mjs'

export async function latestDigest() {
  const signal = AbortSignal.timeout(15000)
  const options = { cache: 'no-store', signal, redirect: 'error' }
  const scope = repository.slice('ghcr.io/'.length)
  const auth = await fetch(
    'https://ghcr.io/token?service=ghcr.io&scope=repository:' + scope + ':pull',
    options,
  )
  if (!auth.ok) throw Error('GHCR token')
  const { token } = await auth.json()
  const result = await fetch(
    'https://ghcr.io/v2/' + scope + '/manifests/latest',
    {
      ...options,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept:
          'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json',
      },
    },
  )
  const digest = result.headers.get('docker-content-digest')
  if (!result.ok || !digest || !digestPattern.test(digest))
    throw Error('GHCR digest')
  await result.body?.cancel()
  return digest
}
