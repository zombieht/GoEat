import Database from 'better-sqlite3'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  eligible,
  image,
  repository,
  socket,
  launch,
} from '../updater/engine.mjs'
import { replace, replacement, snapshotDatabase } from '../updater/replace.mjs'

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
    { Type: 'bind', Source: '/home/test/data', Destination: '/data', RW: true },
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

test('更新助手复用本容器镜像，挂载 Docker socket 和数据卷', async () => {
  const api = async (
    method: string,
    path: string,
    body?: { Image: string; HostConfig: { Binds: string[] }; Cmd: string[] },
  ) => {
    if (method === 'GET') throw Object.assign(Error(), { status: 404 })
    if (path.includes('create')) {
      assert.ok(body)
      assert.equal(body.Image, old.Image)
      assert.deepEqual(body.HostConfig.Binds, [socket + ':' + socket])
      assert.deepEqual(Reflect.get(body.HostConfig, 'Mounts'), [
        { Type: 'bind', Source: '/home/test/data', Target: '/data' },
      ])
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
  await replace(
    api,
    id,
    digest,
    async () => {
      actions.push('healthy')
    },
    async () => {},
  )
  assert.deepEqual(actions.slice(-3), [
    'healthy',
    'DELETE /containers/' + id,
    'DELETE /images/old?force=0&noprune=1',
  ])
})

test('健康检查失败时恢复原容器及其名称', async () => {
  const { api, actions } = fixture()
  await assert.rejects(
    replace(
      api,
      id,
      digest,
      async () => {
        throw Error('failed')
      },
      async () => {},
    ),
  )
  assert.deepEqual(actions.slice(-3), [
    'DELETE /containers/new?force=1',
    'POST /containers/' + id + '/rename?name=goeat',
    'POST /containers/' + id + '/start',
  ])
})

test('快照保留未刷盘的 WAL 事务，重复执行可原子替换', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'goeat-update-'))
  const db = new Database(join(dir, 'app.db'))
  try {
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE sample(id INTEGER)')
    await snapshotDatabase(dir)
    db.exec('INSERT INTO sample VALUES(1)')
    await snapshotDatabase(dir)
    const copy = new Database(join(dir, 'app.db.pre-update'), {
      readonly: true,
    })
    try {
      assert.deepEqual(copy.prepare('SELECT * FROM sample').get(), { id: 1 })
    } finally {
      copy.close()
    }
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('启动前清理停止的助手，保留运行中的助手', async () => {
  for (const status of ['dead', 'exited', 'created', 'running']) {
    const actions: string[] = []
    const api = async (method: string, path: string) => {
      actions.push(method + ' ' + path)
      if (method === 'GET')
        return {
          Id: 'job',
          State: { Status: status, Running: status === 'running' },
        }
      return { Id: 'new' }
    }
    if (status === 'running') {
      await assert.rejects(launch(api, old, digest))
      assert.equal(actions.length, 1)
    } else {
      await launch(api, old, digest)
      assert.equal(actions[1], 'DELETE /containers/job?v=1')
      assert.equal(actions[2], 'POST /containers/create?name=goeat-update')
    }
  }
})

test('使用新镜像默认配置并保留用户覆盖，先连接附加网络再启动', async () => {
  const defaults = { Env: ['PATH=old'], Labels: { version: 'old' } }
  const config = replacement(
    {
      ...old,
      Config: {
        ...old.Config,
        Env: [...old.Config.Env, 'PATH=old'],
        Labels: { ...old.Config.Labels, version: 'old', proxy: 'on' },
      },
    },
    {
      ...next,
      Config: {
        Cmd: ['new'],
        Env: ['PATH=new', 'TZ=UTC', 'APP_VERSION=new'],
        Labels: { version: 'new' },
      },
    },
    defaults,
  )
  assert.deepEqual(config.Cmd, ['new'])
  assert.deepEqual(config.Env, [
    'PATH=new',
    'TZ=Asia/Shanghai',
    'APP_VERSION=new',
  ])
  assert.equal(config.Labels.version, 'new')
  assert.equal(config.Labels.proxy, 'on')
  const { api, actions } = fixture()
  const multi = async (
    method: string,
    path: string,
    body?: ReturnType<typeof replacement>,
  ) => {
    if (path === '/containers/' + id + '/json')
      return {
        ...old,
        NetworkSettings: {
          Networks: {
            ...old.NetworkSettings.Networks,
            proxy: { Aliases: ['web'] },
          },
        },
      }
    if (path.includes('/containers/create')) {
      assert.deepEqual(Object.keys(body!.NetworkingConfig.EndpointsConfig), [
        'home',
      ])
      actions.push('create')
      return { Id: 'new' }
    }
    if (path.startsWith('/images/old?')) throw Error('in use')
    return api(method, path, body)
  }
  await replace(
    multi,
    id,
    digest,
    async () => {},
    async () => {
      throw Error('read only')
    },
  )
  const connect = actions.indexOf('POST /networks/proxy/connect')
  assert.ok(connect > actions.indexOf('create'))
  assert.ok(connect < actions.indexOf('POST /containers/new/start'))
})
