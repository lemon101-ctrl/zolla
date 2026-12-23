'use strict'
// Streams the world around the bot to the app window. Block looks come from assets.js when the game is installed.
const { Vec3 } = require('vec3'); const { Assets, installed } = require('./assets')
class View {
  constructor(bot, send, log = () => {}) {
    this.bot = bot; this.send = send; this.sent = new Set(); this.dirty = new Set(); this.R = 4; this.buf = new Int32Array(18 ** 3); this.L = new Uint8Array(18 ** 3); this.defs = new Map(); this.icons = new Set(); this.skins = new Set(); this.n = 0; send({ t: 'reset' })
    try { this.as = new Assets(bot.registry, installed()); send({ t: 'hud', v: this.as.hud() }) } catch (e) { log('assets: ' + e.message); this.as = null } send({ t: 'look', v: this.as?.version || null })
    const mark = (o, n) => { const p = (n || o)?.position; if (!p) return; for (const [x, y, z] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const k = key(p.x + x, p.y + y, p.z + z); if (this.sent.has(k)) this.dirty.add(k) } }
    bot.on('blockUpdate', mark); bot.on('chunkColumnLoad', p => { for (const k of this.sent) { const [x, , z] = k.split(',').map(Number); if (Math.abs(x * 16 - p.x) + Math.abs(z * 16 - p.z) <= 16) this.dirty.add(k) } }); bot.on('respawn', () => { this.sent.clear(); this.dirty.clear(); send({ t: 'wipe' }) }); this.swing = 0; bot._client.on('arm_animation', () => {}); const sw = bot.swingArm; if (sw) bot.swingArm = (...a) => { this.swing++; return sw.apply(bot, a) }
    const safe = f => () => { try { f.call(this) } catch (e) { if (!this.err) log('view: ' + e.stack); this.err = e } }; this.t1 = setInterval(safe(this.stream), 40); this.t2 = setInterval(safe(this.state), 50); bot.once('end', () => this.stop())
  }
  stop() { clearInterval(this.t1); clearInterval(this.t2) }
  def(id) {
    let d = this.defs.get(id); if (d !== undefined) return d
    if (!id) d = null; else if (this.as) { let m = null; try { m = this.as.build(id) } catch {} d = m && { i: this.n++, solid: m.solid, fluid: m.fluid }; for (const [i, b] of this.as.newTex.splice(0)) this.send({ t: 'tex', i, b }); if (d) this.send({ t: 'def', i: d.i, q: Float32Array.from(m.q), fluid: m.fluid }) } else { const b = this.bot.registry.blocksByStateId?.[id] || this.bot.registry.blocks[id >> 4]; const n = b?.name || 'stone'; d = /(^|_)air$/.test(n) ? null : { i: this.n++, solid: b?.boundingBox === 'block' && !b.transparent, fluid: /water/.test(n) ? 1 : 0 }; if (d) this.send({ t: 'def', i: d.i, c: color(n), fluid: d.fluid, small: b?.boundingBox === 'empty' && !d.fluid }) }
    this.defs.set(id, d); return d
  }
  stream() {
    const p = this.bot.entity?.position; if (!p) return; const cx = Math.floor(p.x / 16); const cy = Math.floor(p.y / 16); const cz = Math.floor(p.z / 16); const gone = []
    for (const k of this.sent) { const [x, y, z] = k.split(',').map(Number); if (Math.abs(x - cx) > this.R + 1 || Math.abs(z - cz) > this.R + 1 || Math.abs(y - cy) > 4) { this.sent.delete(k); this.dirty.delete(k); gone.push(k) } } if (gone.length) this.send({ t: 'drop', keys: gone })
    const t0 = Date.now(); while (Date.now() - t0 < 9) { let k = this.dirty.values().next().value; if (!k) { let bd = 1e9; for (let x = -this.R; x <= this.R; x++) for (let z = -this.R; z <= this.R; z++) for (let y = -3; y <= 3; y++) { const d = x * x + z * z + y * y * 1.5; const q = `${cx + x},${cy + y},${cz + z}`; if (d < bd && !this.sent.has(q) && this.bot.world.getColumn(cx + x, cz + z)) { bd = d; k = q } } } if (!k) return; this.dirty.delete(k); this.sent.add(k); this.section(k) }
  }
  section(k) {
    const [sx, sy, sz] = k.split(',').map(Number); const B = this.buf; const L = this.L; const w = this.bot.world; const v = new Vec3(0, 0, 0); let i = 0; let any = false
    for (let y = -1; y < 17; y++) for (let z = -1; z < 17; z++) for (let x = -1; x < 17; x++) { v.x = sx * 16 + x; v.y = sy * 16 + y; v.z = sz * 16 + z; if ((B[i++] = w.getBlockStateId(v) || 0)) any = true } if (!any) return this.send({ t: 'sec', k, d: new Uint8Array(0) })
    L.fill(255); const over = !/nether|end/.test(this.bot.game?.dimension || ''); const light = q => { if (L[q] === 255) { const y = Math.floor(q / 324) - 1; const z = Math.floor(q % 324 / 18) - 1; const x = q % 18 - 1; v.x = sx * 16 + x; v.y = sy * 16 + y; v.z = sz * 16 + z; let s = w.getSkyLight(v) ?? 15; if (s < 5 && over) { let l = 15; const y0 = v.y; for (let u = 1; u < 48 && l; u++) { v.y = y0 + u; const m = this.def(w.getBlockStateId(v) || 0); if (m) l = m.solid ? 0 : l - 1 } v.y = y0; s = Math.max(s, l) } const b = w.getBlockLight(v) ?? 0; L[q] = (s << 4 | b) === 255 ? 254 : s << 4 | b } return L[q] }
    const out = []; const D = [1, -1, 324, -324, 18, -18]; for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) { const q = (y + 1) * 324 + (z + 1) * 18 + x + 1; const m = this.def(B[q]); if (!m) continue; let mask = 0; let s = 0; let b = 0; for (let f = 0; f < 6; f++) { const o = this.def(B[q + D[f]]); if (o && (o.solid || (m.fluid && o.fluid === m.fluid))) continue; mask |= 1 << f; const l = light(q + D[f]); s = Math.max(s, l >> 4); b = Math.max(b, l & 15) } if (mask) out.push(x, y, z, mask, s << 4 | b, m.i & 255, m.i >> 8, 0) }
    this.send({ t: 'sec', k, d: Uint8Array.from(out) })
  }
  icon(n) { if (!n || this.icons.has(n) || !this.as) return; this.icons.add(n); let v = null; try { v = this.as.icon(n) } catch {} if (v?.png) this.send({ t: 'icon', n, b: v.png, flat: v.flat }) }
  skin(n) { if (this.skins.has(n) || !this.as) return; this.skins.add(n); const b = this.as.skin(n); if (b) this.send({ t: 'skin', n, b }); if (n === 'sheep') { const f = this.as.skin('sheep_fur') || this.as.skin('sheep_wool'); if (f) this.send({ t: 'skin', n: 'sheep_fur', b: f }) } }
  state() {
    const b = this.bot; const e = b.entity; if (!e) return; const p = e.position; const near = []; this.skin('player')
    for (const o of Object.values(b.entities)) if (o !== e && o.position && o.position.distanceTo(p) < 64) { const it = o.name === 'item' ? this.drop(o) : null; const n = o.type === 'player' ? 'player' : (o.name || '').toLowerCase(); this.skin(n); if (it) this.icon(it); near.push({ id: o.id, n, l: o.username, k: o.type === 'player' ? 'p' : o.name === 'item' ? 'i' : 'm', it, x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.yaw, hy: o.headYaw ?? o.yaw, pitch: o.pitch, w: o.width || 0.6, h: o.height || 1.8 }) }
    const bar = b.inventory.slots.slice(36, 45).map(s => { if (s) this.icon(s.name); return s && { n: s.name, d: s.displayName, c: s.count } }); const off = b.inventory.slots[45]?.name; this.icon(off)
    this.send({ t: 'st', x: p.x, y: p.y, z: p.z, yaw: e.yaw, pitch: e.pitch, hp: b.health, food: b.food, xp: b.experience?.level, slot: b.quickBarSlot, time: b.time?.timeOfDay, dim: b.game?.dimension, ent: near, bar, held: b.heldItem?.name, sw: this.swing, dig: b.targetDigBlock ? [b.targetDigBlock.position.x, b.targetDigBlock.position.y, b.targetDigBlock.position.z] : null, sneak: b.controlState?.sneak })
  }
  drop(o) { try { return o.getDroppedItem?.()?.name || null } catch { return null } }
}
const color = n => { const R = [[/water/, 0x3f74c9], [/lava/, 0xe8681c], [/leaves/, 0x4d7a2f], [/grass/, 0x74a645], [/dirt/, 0x86603f], [/sand/, 0xdbcf9f], [/log|wood|planks/, 0xa3804d], [/snow/, 0xf2f7f8], [/stone|ore/, 0x838383]]; for (const [r, c] of R) if (r.test(n)) return c; let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 0x707070 + (h & 0x1f1f1f) }
const key = (x, y, z) => `${Math.floor(x / 16)},${Math.floor(y / 16)},${Math.floor(z / 16)}`
module.exports = { View }
