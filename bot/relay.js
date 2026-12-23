'use strict'
// Shows the bot's live session inside the user's original Minecraft client.
// The client joins a server on this PC only; it receives exactly the packets the bot receives from the real server.
// Any input in that client pauses the bot and hands control to the user until they allow the bot to go on.
const mc = require('minecraft-protocol'); const S = mc.states
const SWALLOW = new Set(['keep_alive', 'teleport_confirm', 'chunk_batch_received', 'settings', 'client_information', 'pong', 'chat_session_update', 'message_acknowledgement', 'configuration_acknowledged', 'custom_payload', 'player_loaded', 'tick_end', 'chat_message', 'chat', 'chat_command', 'chat_command_signed', 'client_command', 'resource_pack_receive', 'cookie_response', 'ping_request'])
const ACTS = new Set(['block_dig', 'block_place', 'use_item', 'use_entity', 'attack', 'arm_animation', 'window_click', 'held_item_slot', 'entity_action', 'set_creative_slot'])
class Relay {
  constructor(agent, port = 25570) { this.a = agent; this.port = port; this.c = null; this.hist = []; this.tid = 1 << 28 }
  /** `join` must (re)connect the bot; it is called when the user's client arrives so that nothing of the stream is missed. */
  start(version, identity, join) {
    this.stop(); this.join = join
    this.srv = mc.createServer({ 'online-mode': false, host: '127.0.0.1', port: this.port, version, motd: 'Zolla', maxPlayers: 1, keepAlive: true, kickTimeout: 60000, hideErrors: true, beforeLogin: c => { c.uuid = identity.uuid; c.username = identity.username } })
    this.srv.on('error', e => this.a.log('relay: ' + e.message)); this.srv.on('login', c => this.login(c)); return this.port
  }
  stop() { this.detach(); if (this.srv) { try { this.srv.close() } catch {} this.srv = null } }
  detach() { const c = this.c; this.c = null; clearInterval(this.timer); this.a.bot && (this.a.bot.physicsEnabled = true); if (c) { try { c.end('Zolla') } catch {} this.a.emit('relay', 'waiting') } }
  login(c) {
    if (this.c) { c.end('Zolla'); return } this.c = c; this.q = []; this.play = false; this.hist = []; this.slot = null
    c.removeAllListeners('login_acknowledged'); c.on('error', e => this.a.log('relay client: ' + e.message)); c.on('end', () => { if (this.c === c) { this.c = null; clearInterval(this.timer); if (this.a.bot) this.a.bot.physicsEnabled = true; this.a.emit('relay', 'waiting') } }); this.a.emit('relay', 'joining')
    const go = () => { this.bot = null; const bot = this.join(); this.hook(bot, c) }
    if (c.supportFeature('hasConfigurationState')) { c.once('login_acknowledged', () => { c.state = S.CONFIGURATION; go() }); c.on('finish_configuration', () => { c.state = S.PLAY; this.open(c) }) } else { this.play = true; go() }
    c.on('raw', (buf, meta) => { if (this.c === c && this.play && meta.state === S.PLAY) this.fromUser(buf, meta, c) }); c.on('packet', (d, meta) => { if (this.c === c && this.play && meta.state === S.PLAY) this.input(d, meta) })
  }
  open(c) { this.play = true; for (const b of this.q.splice(0)) c.writeRaw(b) }
  hook(bot, c) {
    const k = bot._client; this.bot = bot
    k.on('raw', (buf, meta) => {
      if (this.c !== c || this.a.bot !== bot || meta.name === 'keep_alive' || meta.name === 'compress') return
      if (meta.state === S.CONFIGURATION) { if (!this.play) c.writeRaw(buf) } else if (meta.state === S.PLAY) { if (meta.name === 'start_configuration') { c.end('Zolla'); return } this.play ? c.writeRaw(buf) : this.q.push(buf) }
    })
    const write = k.write.bind(k); k.write = (n, d) => { write(n, d); if (this.c === c && this.play && !this.a.paused) this.mirror(n, d) }
    bot.once('spawn', () => { if (this.c !== c) return; this.a.emit('relay', 'live'); this.ready(); this.timer = setInterval(() => this.pose(), 50); this.say(this.a.t('relayHi')) }); bot.once('end', () => { if (this.c === c) { this.c = null; clearInterval(this.timer); c.end('Zolla') } })
  }
  /** 1.20.3+ clients stay on the loading screen until told that chunks are coming; not every server says so. */
  ready() { const v = this.bot.registry.version.version; if (v >= 765 && !this.bot.registry.isOlderThan?.('1.20.3')) { let r = 13; try { const m = JSON.stringify(this.bot.registry.protocol.play.toClient.types.packet_game_state_change); if (/start_waiting|wait_for|level_chunks_load_start/.test(m)) r = m.match(/"(\w*(?:waiting|wait_for|chunks_load)\w*)"/)[1] } catch {} this.send('game_state_change', { reason: r, gameMode: 0 }) } }
  send(n, d) { try { this.c?.write(n, d) } catch (e) { if (!this.warned) { this.warned = true; this.a.log('relay ' + n + ': ' + e.message) } } }
  mirror(n, d) { // things a client normally does for itself
    if (n === 'held_item_slot') { this.slot = d.slotId; this.send('held_item_slot', { slot: d.slotId }) }
    if (n === 'arm_animation') { this.swung = Date.now(); this.send('animation', { entityId: this.bot.entity.id, animation: 0 }) }
    if (n === 'close_window') this.send('close_window', { windowId: d.windowId })
  }
  pose() {
    const b = this.bot; if (!this.c || !this.play || this.a.paused || !b?.entity || !(b.health > 0)) return; const e = b.entity; const yaw = ((180 - e.yaw * 180 / Math.PI) % 360 + 540) % 360 - 180; const pitch = -e.pitch * 180 / Math.PI; const p = e.position
    this.hist.push([p.x, p.y, p.z, yaw, pitch]); if (this.hist.length > 40) this.hist.shift()
    const flags = b.supportFeature('positionPacketHasBitflags') ? {} : 0; this.send('position', { x: p.x, y: p.y, z: p.z, dx: 0, dy: 0, dz: 0, yaw, pitch, flags, teleportId: ++this.tid, dismountVehicle: false })
  }
  input(d, meta) {
    const n = meta.name; const a = this.a
    if (n === 'chat_message' || n === 'chat' || n === 'chat_command') { const s = (n === 'chat_command' ? '/' : '') + (d.message ?? d.command ?? ''); const m = s.match(/^\W*zolla[ ,:]+(.+)/i); if (m) { if (/^(s[iì]|ok|yes|riprendi|continua|resume|continue)(?=[\s!.,]|$)/i.test(m[1]) && a.paused) return a.resume(); a.command(m[1], a.owner).catch(e => a.log(e.message)); return } if (a.paused && this.bot) this.bot.chat(s); return }
    if (a.paused) { const e = this.bot?.entity; if (!e) return; if (d.x != null && /position/.test(n)) { e.position.set(d.x, d.y ?? d.stance, d.z); e.velocity.set(0, 0, 0) } if (d.yaw != null && /look/.test(n)) { e.yaw = (180 - d.yaw) * Math.PI / 180; e.pitch = -d.pitch * Math.PI / 180 } if (n === 'held_item_slot') this.bot.quickBarSlot = d.slotId; return }
    let touched = ACTS.has(n) && !(n === 'arm_animation' && Date.now() - (this.swung || 0) < 1500) && !(n === 'held_item_slot' && d.slotId === this.slot) && this.hist.length > 5; if (n === 'player_input') { const i = d.inputs || {}; touched = Object.values(i).some(v => v === true) }
    if (/^(position|look|position_look)$/.test(n) && this.hist.length > 20) { const A = (x, y) => Math.abs(((x - y) % 360 + 540) % 360 - 180); if (d.yaw != null && !this.hist.some(h => A(h[3], d.yaw) + Math.abs(h[4] - d.pitch) < 2)) touched = true; if (d.x != null && !this.hist.some(h => Math.hypot(h[0] - d.x, h[2] - d.z) < 0.35)) touched = true }
    if (touched) { a.log(`relay input: ${n} ${JSON.stringify(d)} last ${JSON.stringify(this.hist.at(-1))}`); a.pause('user'); if (this.bot) this.bot.physicsEnabled = false; this.say(a.t('relayAsk')) }
  }
  fromUser(buf, meta) { if (!this.a.paused || SWALLOW.has(meta.name) || !this.bot) return; try { this.bot._client.writeRaw(buf) } catch {} }
  resumed() { if (this.bot) this.bot.physicsEnabled = true; this.hist = [] }
  say(text) { const b = this.bot; if (!this.c || !this.play || !b) return; const t = '[Zolla] ' + text; const j = JSON.stringify({ text: t, color: 'green' }); const nbt = { type: 'compound', name: '', value: { text: { type: 'string', value: t }, color: { type: 'string', value: 'green' } } }; if (b.supportFeature('chatPacketsUseNbtComponents')) this.send('system_chat', { content: nbt, isActionBar: false }); else if (b.supportFeature('signedChat')) this.send('system_chat', { content: j, isActionBar: false, type: 1 }); else this.send('chat', { message: j, position: 1, sender: '0' }) }
}
module.exports = { Relay }
