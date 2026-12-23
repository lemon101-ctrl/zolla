'use strict'
const crypto = require('crypto'); const fs = require('fs'); const path = require('path'); const { Agent } = require('../bot/agent'); const { View } = require('../bot/view')
const port = process.parentPort; const send = m => port.postMessage(m); let agent; let view; let key; let dir
/** Microsoft tokens are stored AES-256-GCM encrypted; the key itself is protected by the OS (see main.js). */
function store({ username, cacheName }) {
  const f = path.join(dir, crypto.createHash('sha1').update(username + '|' + cacheName).digest('hex') + '.bin')
  const read = () => { try { const b = fs.readFileSync(f); const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(d.update(b.subarray(28), null, 'utf8') + d.final('utf8')) } catch { return {} } }
  const write = v => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const x = Buffer.concat([c.update(JSON.stringify(v), 'utf8'), c.final()]); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, Buffer.concat([iv, c.getAuthTag(), x])) }
  return { reset: async () => write({}), getCached: async () => read(), setCached: async v => write(v), setCachedPartial: async v => write({ ...read(), ...v }) }
}
function boot(m) {
  key = Buffer.from(m.key, 'hex'); dir = m.authDir; agent = new Agent({ lang: m.lang, owner: m.owner, dataDir: path.join(path.dirname(m.authDir), 'viaproxy') })
  for (const e of ['status', 'say', 'log', 'task', 'paused', 'resumed', 'askResume', 'msa', 'realms', 'chat', 'reflex', 'home', 'owner', 'relay']) agent.on(e, v => send({ t: 'ev', e, v }))
  agent.on('ready', () => { view?.stop(); view = new View(agent.bot, send, m => send({ t: 'ev', e: 'log', v: m })) })
}
port.on('message', ({ data: m }) => {
  try {
    if (m.t === 'boot') return boot(m)
    if (m.t === 'connect') { agent.owner = m.owner || null; if (m.home) agent.home = m.home; return agent.connect({ ...m.o, profilesFolder: store }) }
    if (m.t === 'disconnect') { agent.joining = null; agent.disconnect(); agent.bridge?.stop(); return send({ t: 'ev', e: 'status', v: { state: 'off' } }) }
    if (m.t === 'lang') { agent.lang = m.v; return }
    if (m.t === 'owner') { agent.owner = m.v; return }
    if (m.t === 'command') return agent.command(m.v, null).catch(e => send({ t: 'ev', e: 'say', v: e.message }))
    if (m.t === 'pause') return agent.pause('user')
    if (m.t === 'resume') return agent.resume()
    if (m.t === 'manual') return agent.manual(m.v)
    if (m.t === 'watch') return send({ t: 'ev', e: 'watch', v: agent.watch() })
    if (m.t === 'stop') { agent.stopAll(); return }
    if (m.t === 'schematic') { agent.stopAll(); setTimeout(() => agent.enqueue([{ name: 'schematic', args: { file: m.v } }]), 300) }
  } catch (e) { send({ t: 'ev', e: 'say', v: e.message }) }
})
process.on('unhandledRejection', e => send({ t: 'ev', e: 'log', v: String(e?.stack || e) })); process.on('uncaughtException', e => send({ t: 'ev', e: 'log', v: String(e?.stack || e) }))
