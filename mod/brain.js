'use strict'
// Started by the Minecraft mod. The bot reads a copy of the game's own connection and only moves the player while the user allows it.
const net = require('net'); const path = require('path'); const os = require('os'); const { Agent } = require('../bot/agent'); const { Bridge, NATIVE, NEWER } = require('../bot/bridge')
const link = net.connect(+process.env.ZOLLA_MOD_PORT, '127.0.0.1'); const tx = o => { if (!link.destroyed) link.write(JSON.stringify(o) + '\n') }
const dir = path.join(process.env.APPDATA || os.homedir(), 'zolla', 'viaproxy'); const a = new Agent({ lang: 'it', dataDir: dir, reactive: false }); const log = m => console.log(new Date().toISOString().slice(11, 19), m)
let game; let bridge; let port; let up; let on = false; let ready = false; let me = null; let queued = null; let left; let resumeWith = null
a.paused = true // the player is in charge until they ask for something
a.on('log', log); a.on('say', m => tx({ t: 'say', text: m })); a.on('status', s => log('status ' + JSON.stringify(s)))
function release() { on = false; a.halt(); a.paused = true; tx({ t: 'drive', on: false }) }
a.on('task', v => { clearTimeout(left); if (!v) left = setTimeout(() => { if (on && !a.running) release() }, 400) })
/** Waits for control, then runs the queued jobs. */
function take() { if (!on) { on = true; tx({ t: 'drive', on: true }) } }
function driving() { const b = a.bot; if (!b?.entity || !me) return; b.entity.position.set(me.x, me.y, me.z); b.entity.velocity.set(0, 0, 0); b.entity.yaw = (180 - me.yaw) * Math.PI / 180; b.entity.pitch = -me.pitch * Math.PI / 180; b.quickBarSlot = me.slot; b.clearControlStates(); b.physicsEnabled = true; setTimeout(() => { if (!on) return; a.paused = false; a.epoch++ }, 300) } // the inventory is resent meanwhile
const enqueue = a.enqueue.bind(a); a.enqueue = list => { if (list.every(j => j.name === 'recover') && !on) return; take(); return enqueue(list) }
async function join() {
  ready = false; const life = join.life = {}; const v = game.version
  try {
    if (NEWER.includes(v) || game.protocol > require('minecraft-data')(NATIVE).version.version) { if (!up) { bridge ||= new Bridge(dir, log, (k, v) => tx({ t: 'say', text: a.t('bridge_' + k, v) })); up = bridge.start('127.0.0.1', game.port, NEWER.includes(v) ? v : undefined, null) } port = await up } else port = game.port
    if (life !== join.life) return; const b = a.join({ host: '127.0.0.1', port, username: game.name, version: port === game.port ? v : NATIVE, auth: 'offline' }); b.physicsEnabled = false; b.chat = t => tx({ t: 'chat', text: String(t) })
    b.once('spawn', () => { if (life !== join.life) return; b.physicsEnabled = false; a.owner = null; ready = true; log('ready'); tx({ t: 'ready' }); if (queued) { const q = queued; queued = null; command(q) } }); b.on('death', () => { a.stopAll(); if (on) release() })
  } catch (e) { up = null; log(e.stack); if (life === join.life) tx({ t: 'say', text: e.code === 'NOJAVA' ? a.t('noJava') : e.message }) }
}
async function command(text) {
  if (!ready) { queued = text; return } if (!text) return a.say(a.t('modHi'))
  if (/^(s[iì]|ok|riprendi|continua|yes|resume|continue)(?=[\s!.,]|$)/i.test(text) && a.task && a.paused) { take(); return }
  if (/^(stop|basta|fermati|ferma|no|annulla|cancel)(?=[\s!.,]|$)/i.test(text)) { a.stopAll(); if (on) release(); return a.say(a.t('modStop')) }
  await a.command(text, null)
}
let buf = ''; link.setEncoding('utf8'); link.on('connect', () => link.write(process.env.ZOLLA_MOD_SECRET + '\n')); link.on('error', () => process.exit()); link.on('close', () => { bridge?.stop(); process.exit() })
link.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { on_(JSON.parse(l)) } catch (e) { log(e.stack) } } })
function on_(m) {
  if (m.t === 'hello') { game = m; a.lang = m.lang; log('game ' + m.version) }
  else if (m.t === 'join') { a.serverVersion = game.version; join() }
  else if (m.t === 'server') a.serverName = m.text
  else if (m.t === 'leave') { join.life = null; ready = false; on = false; a.paused = true; a.disconnect() }
  else if (m.t === 'pos') { me = m; const e = a.bot?.entity; if (e && !on) { e.position.set(m.x, m.y, m.z); e.yaw = (180 - m.yaw) * Math.PI / 180; e.pitch = -m.pitch * Math.PI / 180; a.bot.quickBarSlot = m.slot } }
  else if (m.t === 'cmd') command(m.text).catch(e => tx({ t: 'say', text: e.message }))
  else if (m.t === 'driving') driving()
  else if (m.t === 'released') { on = false; a.halt(); a.paused = true; if (a.bot) a.bot.physicsEnabled = false }
  else if (m.t === 'touch') { on = false; a.halt(); a.paused = true; if (a.bot) a.bot.physicsEnabled = false; if (a.task) a.say(a.t('modTouch')) }
}
process.on('unhandledRejection', e => log(String(e?.stack || e))); process.on('uncaughtException', e => log(String(e?.stack || e)))
