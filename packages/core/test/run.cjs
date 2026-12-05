const { Worker: NodeWorker } = require('node:worker_threads')
const fs = require('node:fs')
const assert = require('node:assert/strict')

const sources = new Map()
class FakeBlob { constructor(parts) { this.text = parts.join('') } }
globalThis.Blob = FakeBlob
URL.createObjectURL = (blob) => { const u = 'blob:test/' + sources.size; sources.set(u, blob.text); return u }
URL.revokeObjectURL = () => {}

const SHIM = "const { parentPort } = require('node:worker_threads');" +
  "globalThis.self = globalThis;" +
  "globalThis.postMessage = (m) => parentPort.postMessage(m);" +
  "globalThis.addEventListener = (t, fn) => { if (t === 'message') parentPort.on('message', (d) => fn({ data: d })); };\n"

class FakeWorker {
  constructor(url) {
    this.w = new NodeWorker(SHIM + sources.get(url), { eval: true })
    this.w.on('error', (e) => (this.errorListeners || []).forEach((fn) => fn({ message: e.message, preventDefault() {} })))
    this.w.on('message', (data) => (this.messageListeners || []).forEach((fn) => fn({ data })))
  }
  addEventListener(type, fn) {
    if (type === 'message') (this.messageListeners ||= []).push(fn)
    if (type === 'error') (this.errorListeners ||= []).push(fn)
  }
  postMessage(m) { this.w.postMessage(m) }
  terminate() { this.w.terminate() }
}
globalThis.Worker = FakeWorker

const { ExtensionManager, ExtensionError } = require('../.test-out/index.js')

function makeAdapter(files = {}) {
  const store = new Map()
  const httpLog = []
  return {
    store, httpLog,
    adapter: {
      pickTextFile: async () => (files.pick ? { name: 'x.js', text: files.pick } : null),
      fetchText: async (url) => { if (!files[url]) throw new Error('404'); return files[url] },
      http: async (url, init) => { httpLog.push([url, init]); return { status: 200, ok: true, headers: { 'Content-Type': 'application/json' }, text: JSON.stringify({ hello: 'world' }) } },
      storage: {
        getItem: async (k) => (store.has(k) ? store.get(k) : null),
        setItem: async (k, v) => { store.set(k, v) },
        removeItem: async (k) => { store.delete(k) },
      },
    },
  }
}

const results = []
async function test(name, fn) {
  const t0 = Date.now()
  try { await fn(); results.push(['PASS', name, Date.now() - t0]) }
  catch (e) { results.push(['FAIL', name, Date.now() - t0, e && e.stack || String(e)]) }
}
async function expectCode(promise, code) {
  try { await promise } catch (e) { assert.ok(e instanceof ExtensionError, 'not ExtensionError: ' + e); assert.equal(e.code, code, e.message); return e }
  assert.fail('expected rejection with ' + code)
}
const wrap = (manifest, body) => `registerExtension({ manifest: ${manifest}, ${body} })`
const M = (extra = '') => `{ id: 'test-ext', name: 'Test', version: '1.0.0', apiVersion: 1, hosts: ['api.example.com'] ${extra} }`

;(async () => {
  const sample = fs.readFileSync(require('node:path').join(__dirname, '../../../extensions/sample-provider.js'), 'utf8')

  await test('sample-provider: install, search, streams, persistence', async () => {
    const { adapter, store } = makeAdapter({ pick: sample })
    const logs = []
    const m = new ExtensionManager(adapter, { onLog: (id, args) => logs.push([id, args]) })
    await m.init()
    const installed = await m.installFromFile()
    assert.equal(installed.manifest.id, 'sample-provider')
    const all = await m.searchAll('')
    assert.equal(all.failures.length, 0)
    assert.equal(all.results.length, 3)
    const sintel = await m.searchAll('sintel')
    assert.equal(sintel.results.length, 1)
    assert.equal(sintel.results[0].item.title, 'Sintel')
    const streams = await m.getStreams('sample-provider', 'sintel')
    assert.deepEqual(streams.map((s) => s.quality), ['480p', '720p', '1080p'])
    assert.ok(logs.some(([id, a]) => id === 'sample-provider' && a[0] === 'search'))
    assert.deepEqual(await m.getStreams('sample-provider', 'nope'), [])
    m.dispose()
    // reload from storage with a fresh manager
    const m2 = new ExtensionManager(adapter)
    await m2.init()
    assert.equal(m2.list().length, 1)
    assert.equal((await m2.searchAll('bunny')).results.length, 1)
    await m2.setEnabled('sample-provider', false)
    assert.equal((await m2.searchAll('')).results.length, 0)
    await m2.setEnabled('sample-provider', true)
    assert.equal((await m2.searchAll('')).results.length, 3)
    await m2.remove('sample-provider')
    assert.equal(m2.list().length, 0)
    assert.ok(JSON.parse(store.get('media-hub.extensions.v1')).extensions.length === 0)
    m2.dispose()
  })

  await test('duplicate install rejected', async () => {
    const { adapter } = makeAdapter()
    const m = new ExtensionManager(adapter); await m.init()
    await m.installFromSource(sample)
    await expectCode(m.installFromSource(sample), 'duplicate')
    m.dispose()
  })

  await test('installFromUrl: https only, fetch used', async () => {
    const { adapter } = makeAdapter({ 'https://x.test/e.js': sample })
    const m = new ExtensionManager(adapter); await m.init()
    await expectCode(m.installFromUrl('http://x.test/e.js'), 'invalid-source')
    await expectCode(m.installFromUrl('not a url'), 'invalid-source')
    const e = await m.installFromUrl('https://x.test/e.js')
    assert.equal(e.manifest.id, 'sample-provider')
    m.dispose()
  })

  await test('host.http: allowed host, subdomain, denied host, protocol', async () => {
    const body = `async search() {
      const ok = await host.http('https://api.example.com/a', { method: 'POST', headers: { 'X-A': '1' }, body: 'b' });
      const sub = await host.http('https://v2.api.example.com/b');
      let denied = '', proto = '';
      try { await host.http('https://evil.com/x') } catch (e) { denied = e.code }
      try { await host.http('file:///etc/passwd') } catch (e) { proto = e.code }
      return [{ id: 'r', title: [ok.status, JSON.parse(ok.text).hello, sub.ok, denied, proto].join('|') }]
    }, async getStreams() { return [] }`
    const { adapter, httpLog } = makeAdapter()
    const m = new ExtensionManager(adapter); await m.init()
    await m.installFromSource(wrap(M(), body))
    const r = await m.search('test-ext', 'q')
    assert.equal(r[0].title, '200|world|true|host-denied|host-denied')
    assert.equal(httpLog.length, 2)
    assert.equal(httpLog[0][0], 'https://api.example.com/a')
    assert.deepEqual(httpLog[0][1], { method: 'POST', headers: { 'X-A': '1' }, body: 'b' })
    m.dispose()
  })

  await test('uncaught host-denied inside search is reported with code', async () => {
    const body = `async search() { await host.http('https://evil.com/'); return [] }, async getStreams() { return [] }`
    const { adapter } = makeAdapter()
    const m = new ExtensionManager(adapter); await m.init()
    await m.installFromSource(wrap(M(), body))
    const out = await m.searchAll('x')
    assert.equal(out.failures.length, 1)
    assert.equal(out.failures[0].error.code, 'host-denied')
    m.dispose()
  })

  await test('sandbox: dangerous globals are removed', async () => {
    const body = `async search() { return [{ id: 'g', title: [typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof importScripts, typeof postMessage, typeof Worker, typeof host.http, typeof registerExtension].join(',') }] }, async getStreams() { return [] }`
    const { adapter } = makeAdapter()
    const m = new ExtensionManager(adapter); await m.init()
    await m.installFromSource(wrap(M(), body))
    const r = await m.search('test-ext', '')
    assert.equal(r[0].title, 'undefined,undefined,undefined,undefined,undefined,undefined,function,function')
    m.dispose()
  })

  await test('install errors: syntax, no register, double register, bad manifest, api version', async () => {
    const { adapter } = makeAdapter()
    const m = new ExtensionManager(adapter); await m.init()
    await expectCode(m.installFromSource('this is not js ((('), 'invalid-source')
    await expectCode(m.installFromSource('var a = 1'), 'invalid-source')
    await expectCode(m.installFromSource('throw new Error("boom")'), 'invalid-source')
    const ok = `{ manifest: ${M()}, async search(){return []}, async getStreams(){return []} }`
    await expectCode(m.installFromSource(`registerExtension(${ok}); registerExtension(${ok})`), 'invalid-source')
    await expectCode(m.installFromSource(`registerExtension({ manifest: { id: 'x', name: 'N', version: '1.0.0', apiVersion: 1, hosts: [] }, async search(){return []}, async getStreams(){return []} })`), 'invalid-manifest')
    await expectCode(m.installFromSource(`registerExtension({ manifest: { id: 'test-ext', name: 'N', version: '1.0.0', apiVersion: 2, hosts: [] }, async search(){return []}, async getStreams(){return []} })`), 'unsupported-api')
    await expectCode(m.installFromSource(`registerExtension({ manifest: { id: 'test-ext', name: 'N', version: 'x', apiVersion: 1, hosts: [] }, async search(){return []}, async getStreams(){return []} })`), 'invalid-manifest')
    await expectCode(m.installFromSource(`registerExtension({ manifest: { id: 'test-ext', name: 'N', version: '1.0.0', apiVersion: 1, hosts: ['http://bad/path'] }, async search(){return []}, async getStreams(){return []} })`), 'invalid-manifest')
    await expectCode(m.installFromSource(`registerExtension(${ok}); throw new Error('late')`), 'invalid-source')
    await expectCode(m.installFromSource(''), 'invalid-source')
    assert.equal(m.list().length, 0)
    m.dispose()
  })

  await test('invalid-response: bad items and bad streams are rejected whole', async () => {
    const cases = [
      ['search', `async search() { return [{ id: 'a' }] }`, 'invalid-response'],
      ['search', `async search() { return 'nope' }`, 'invalid-response'],
      ['search', `async search() { return [{ id: 'a', title: 'T', rating: 11 }] }`, 'invalid-response'],
      ['search', `async search() { return [{ id: 'a', title: 'T', poster: 'javascript:alert(1)' }] }`, 'invalid-response'],
      ['search', `async search() { return [{ id: 'a', title: 'T', poster: 'data:image/png;base64,AAAA' }] }`, null],
      ['search', `async search() { return [{ id: 'a', title: 'T' }, { id: 'a', title: 'T2' }] }`, null],
      ['search', `async search() { return [{ id: 'a', title: 'T', fn: () => 1 }] }`, 'runtime'],
      ['search', `async search() { return [{ id: 'a', title: 'T', cb: function(){} }] }`, 'runtime'],
    ]
    for (const [kind, impl, code] of cases) {
      const { adapter } = makeAdapter()
      const m = new ExtensionManager(adapter); await m.init()
      await m.installFromSource(wrap(M(), `${impl}, async getStreams() { return [] }`))
      if (code) await expectCode(m.search('test-ext', ''), code)
      else await m.search('test-ext', '')
      m.dispose()
    }
    const streamCases = [
      [`[{ url: 'ftp://x', quality: '720p', type: 'hls' }]`, 'invalid-response'],
      [`[{ url: 'https://x.test/a.m3u8', quality: '4k', type: 'hls' }]`, 'invalid-response'],
      [`[{ url: 'https://x.test/a.m3u8', quality: '720p', type: 'dash' }]`, 'invalid-response'],
      [`[{ url: 'https://x.test/a.m3u8', quality: '720p', type: 'hls' }, { url: 'https://x.test/b.m3u8', quality: '720p', type: 'hls' }]`, 'invalid-response'],
      [`[{ url: 'https://x.test/a.m3u8', quality: '720p', type: 'hls' }, { url: 'https://x.test/a.mp4', quality: '720p', type: 'mp4' }]`, null],
    ]
    for (const [impl, code] of streamCases) {
      const { adapter } = makeAdapter()
      const m = new ExtensionManager(adapter); await m.init()
      await m.installFromSource(wrap(M(), `async search() { return [] }, async getStreams() { return ${impl} }`))
      if (code) await expectCode(m.getStreams('test-ext', 'a'), code)
      else assert.equal((await m.getStreams('test-ext', 'a')).length, 2)
      m.dispose()
    }
  })

  await test('item limit: more than 200 results are truncated', async () => {
    const { adapter } = makeAdapter()
    const m = new ExtensionManager(adapter); await m.init()
    await m.installFromSource(wrap(M(), `async search() { const a = []; for (let i = 0; i < 350; i++) a.push({ id: 'i' + i, title: 'T' + i }); return a }, async getStreams() { return [] }`))
    assert.equal((await m.search('test-ext', '')).length, 200)
    m.dispose()
  })

  await test('searchAll isolates a failing extension', async () => {
    const { adapter } = makeAdapter()
    const m = new ExtensionManager(adapter); await m.init()
    await m.installFromSource(sample)
    await m.installFromSource(`registerExtension({ manifest: { id: 'broken-ext', name: 'Broken', version: '1.0.0', apiVersion: 1, hosts: [] }, async search() { throw new Error('upstream down') }, async getStreams() { return [] } })`)
    const out = await m.searchAll('')
    assert.equal(out.results.length, 3)
    assert.equal(out.failures.length, 1)
    assert.equal(out.failures[0].extensionName, 'Broken')
    assert.match(out.failures[0].error.message, /upstream down/)
    m.dispose()
  })

  if (process.env.FULL) await test('timeout: runaway search is aborted after ~20s and extension reloads', async () => {
    const { adapter } = makeAdapter()
    const m = new ExtensionManager(adapter); await m.init()
    await m.installFromSource(wrap(M(), `async search(q) { if (q === 'hang') { while (true) {} } return [{ id: 'ok', title: 'OK' }] }, async getStreams() { return [] }`))
    await expectCode(m.search('test-ext', 'hang'), 'timeout')
    const r = await m.search('test-ext', 'fine')
    assert.equal(r[0].title, 'OK')
    m.dispose()
  })

  for (const [status, name, ms, err] of results) console.log(status, name, ms + 'ms', err ? '\n' + err : '')
  const failed = results.filter((r) => r[0] === 'FAIL').length
  console.log(`\n${results.length - failed}/${results.length} passed`)
  process.exit(failed ? 1 : 0)
})()
