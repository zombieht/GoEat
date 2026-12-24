import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  eligible,
  image,
  repository,
  socket,
  launch,
} from '../updater/engine.mjs'
import { replace, replacement } from '../updater/replace.mjs'

const id = 'a'.repeat(64)
const digest = 'sha256:' + 'b'.repeat(64)
const old = {
  Id: id,
  Name: '/goeat',
  Image: 'old',
  Config: {
    Image: image,
    Hostname: id.slice(0, 12),
    Env: ['TZ=Asia/Shanghai', 'APP_VERSION=old'],
    Labels: { 'com.docker.compose.service': 'goeat' },
    Healthcheck: { Test: ['CMD', 'node'] },
  },
  Mounts: [
    { Type: 'bind', Destination: '/data', RW: true },
    { Source: socket, Destination: socket },
  ],
  HostConfig: {
    Binds: ['/home/test/data:/data'],
    PortBindings: { '3000/tcp': [{ HostPort: '5173' }] },
  },
  State: { Running: true },
  NetworkSettings: { Networks: { home: { Aliases: ['goeat'] } } },
}
const next = {
  Id: 'next',
  RepoDigests: [repository + '@' + digest],
  Config: { Labels: {} },
}

test('只允许更新自己的官方 latest 容器，拒绝无数据挂载、固定版本和其他服务', () => {
  assert.ok(eligible(old))
  assert.ok(!eligible({ ...old, Mounts: [] }))
  assert.ok(!eligible({ ...old, Name: '/another' }))
  assert.ok(
    !eligible({
      ...old,
      Config: { ...old.Config, Image: repository + ':sha-123' },
    }),
  )
})

test('更新助手复用本容器镜像，仅挂载 Docker socket', async () => {
  const api = async (
    method: string,
    path: string,
    body?: { Image: string; HostConfig: { Binds: string[] }; Cmd: string[] },
  ) => {
    if (path.includes('create')) {
      assert.ok(body)
      assert.equal(body.Image, old.Image)
      assert.deepEqual(body.HostConfig.Binds, [socket + ':' + socket])
      assert.deepEqual(body.Cmd, [id, digest])
      return { Id: 'updater' }
    }
    assert.equal(path, '/containers/updater/start')
  }
  await launch(api, old, digest)
  await assert.rejects(launch(api, old, 'untrusted'))
})

function fixture(target = next) {
  const actions: string[] = []
  const api = async (
    method: string,
    path: string,
    body?: ReturnType<typeof replacement>,
  ) => {
    actions.push(method + ' ' + path)
    if (path === '/containers/' + id + '/json') return old
    if (path === '/images/' + image + '/json') return target
    if (path === '/containers/create?name=goeat') {
      assert.ok(body)
      assert.deepEqual(body.HostConfig, old.HostConfig)
      assert.deepEqual(body.Env, ['TZ=Asia/Shanghai'])
      assert.ok(!Object.hasOwn(body, 'Hostname'))
      assert.equal(old.Config.Hostname, id.slice(0, 12))
      assert.equal(body.Image, image)
      assert.deepEqual(body.NetworkingConfig.EndpointsConfig.home.Aliases, [
        'goeat',
      ])
      return { Id: 'new' }
    }
    if (path === '/containers/new/json') return { Image: 'next' }
  }
  return { actions, api }
}

test('远端版本发生变化时不会停止原服务', async () => {
  const { api, actions } = fixture({ ...next, RepoDigests: [] })
  await assert.rejects(replace(api, id, digest))
  assert.ok(!actions.some((a) => a.includes('/stop')))
})

test('健康检查通过后才删除旧容器', async () => {
  const { api, actions } = fixture()
  await replace(api, id, digest, async () => {
    actions.push('healthy')
  })
  assert.deepEqual(actions.slice(-2), ['healthy', 'DELETE /containers/' + id])
})

test('健康检查失败时恢复原容器及其名称', async () => {
  const { api, actions } = fixture()
  await assert.rejects(
    replace(api, id, digest, async () => {
      throw Error('failed')
    }),
  )
  assert.deepEqual(actions.slice(-3), [
    'DELETE /containers/new?force=1',
    'POST /containers/' + id + '/rename?name=goeat',
    'POST /containers/' + id + '/start',
  ])
})
