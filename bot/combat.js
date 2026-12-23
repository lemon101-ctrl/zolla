'use strict'
const { sleep } = require('./util'); const { goals } = require('mineflayer-pathfinder')
const WEAPON = { netherite: 4, diamond: 3, iron: 2, stone: 1, golden: 0, wooden: 0 }
const heals = /^(enchanted_golden_apple|golden_apple)$/
class Combat {
  constructor(agent) { this.a = agent; this.bot = agent.bot; this.modern = !!this.bot.supportFeature('doesntHaveOffHandSlot') === false; this.old = !this.modern; this.on = this.tick.bind(this); this.cd = 100; this.hurt = 0; this.ehurt = 0; this.use = 'none'; this.ut = 0; this.shieldOff = 0; this.active = false
    this.bot.on('entityHurt', e => { if (e === this.bot.entity) this.hurt = 10; else if (e === this.target) this.ehurt = 10 }); this.last = null; this.swap = 0; this.stats = { crystal: 0, pop: 0, obsidian: 0 } }
  weapon() {
    const s = this.a.style; const it = this.bot.inventory.items(); const score = i => { const m = i.name.match(/^(\w+?)_(sword|axe)$/); if (!m) return -1; const t = WEAPON[m[1]] ?? 0; const axe = m[2] === 'axe'
      const enemyShield = this.target && shieldUp(this.target, this.bot); return t * 2 + (axe ? (s === 'axe' ? 5 : enemyShield && this.modern ? 4 : -1) : (s === 'axe' ? 0 : 1)) }
    return it.filter(i => score(i) >= 0).sort((x, y) => score(y) - score(x))[0]
  }
  async ready() { // armour, off-hand, weapon
    const b = this.bot; const rank = { leather: 0, golden: 1, chainmail: 2, iron: 3, turtle: 2, diamond: 4, netherite: 5 }
    for (const [suf, dest] of [['helmet', 'head'], ['chestplate', 'torso'], ['leggings', 'legs'], ['boots', 'feet']]) {
      const best = b.inventory.items().filter(i => i.name.endsWith('_' + suf)).sort((x, y) => (rank[y.name.split('_')[0]] ?? 0) - (rank[x.name.split('_')[0]] ?? 0))[0]; const cur = b.inventory.slots[b.getEquipmentDestSlot(dest)]
      if (best && (!cur || (rank[best.name.split('_')[0]] ?? 0) > (rank[cur.name.split('_')[0]] ?? 0))) await b.equip(best, dest).catch(() => {})
    }
    if (this.modern) { const cur = b.inventory.slots[45]; const off = b.inventory.items().find(i => i.name === 'totem_of_undying') || b.inventory.items().find(i => i.name === 'shield'); if (off && (!cur || (off.name === 'totem_of_undying' && cur.name !== off.name))) await b.equip(off, 'off-hand').catch(() => {}) }
    const w = this.weapon(); if (w && b.heldItem?.slot !== w.slot) await b.equip(w, 'hand').catch(() => {})
  }
  start(target) { if (this.active && this.target === target) return; this.stop(); this.target = target; this.active = true; this.bot.pathfinder.setGoal(null); this.bot.on('physicsTick', this.on) }
  stop() { if (!this.active) return; this.active = false; this.target = null; this.bot.removeListener('physicsTick', this.on); this.release(); this.bot.clearControlStates() }
  release() { if (this.use !== 'none') { try { this.bot.deactivateItem() } catch {} } this.use = 'none'; this.ut = 0 }
  /** distance in blocks (max 8) until a dangerous drop, lava or fire in direction (dx,dz) */
  edge(dx, dz) {
    const p = this.bot.entity.position; const fall = this.a.style === 'sumo' ? 2 : 4
    for (let d = 1; d <= 8; d++) { let ok = false; for (let k = 1; k >= -fall; k--) { const b = this.bot.blockAt(p.offset(dx * d, k - 0.5, dz * d), false); if (!b) { ok = true; break } if (/lava|fire|magma|cactus/.test(b.name)) return d - 1; if (b.boundingBox === 'block' || b.name === 'water') { ok = true; break } } if (!ok) return d - 1 }
    return 8
  }
  obs() {
    const b = this.bot; const me = b.entity; const e = this.target; const dx = e.position.x - me.position.x; const dz = e.position.z - me.position.z; const h = Math.max(1e-3, Math.hypot(dx, dz)); const f = [dx / h, dz / h]; const r = [-f[1], f[0]]
    const ev = this.last ? [e.position.x - this.last.x, e.position.y - this.last.y, e.position.z - this.last.z] : [0, 0, 0]; this.last = e.position.clone(); this.ev = ev
    const held = b.heldItem?.name || ''; const eh = e.heldItem?.name || e.equipment?.[0]?.name || ''; const spd = /axe$/.test(held) ? 20 : /sword$/.test(held) ? 12.5 : 5; const as = this.attackSpeed(); this.fast = !this.old && as > 15; this.spd = this.old || this.fast ? 1 : spd
    const has = n => b.inventory.items().filter(i => n.test(i.name)).reduce((s, i) => s + i.count, 0); const gap = has(heals); const arr = has(/arrow$/); const bow = has(/^(bow)$/); const sh = this.modern && b.inventory.slots[45]?.name === 'shield'; const esh = (e.equipment || []).some(i => i?.name === 'shield')
    const tier = n => { const m = n.match(/^(\w+?)_(sword|axe)$/); return m ? (WEAPON[m[1]] ?? 0) + (m[2] === 'axe' ? 9 : 4) : 1 }; const armour = this.armour(b.inventory.slots.slice(5, 9)); const ea = this.armour((e.equipment || []).slice(1, 6)); const v = me.velocity; const og = Math.abs(ev[1]) < 0.02
    this.can = { shield: sh && this.shieldOff <= 0 && this.a.style !== 'sumo', bow: bow && arr && this.a.style !== 'sumo', eat: gap > 0 && this.a.style !== 'sumo' }; this.h = h
    const u = ['none', 'shield', 'bow', 'eat'].map(k => +(this.use === k)); const ehp = typeof e.health === 'number' && e.health > 0 ? Math.min(1.2, e.health / 20) : -1
    return [Math.min(3, h / 8), clamp(h - 3, -1, 1), (e.position.y - me.position.y) / 3, (v.x * f[0] + v.z * f[1]) * 4, (v.x * r[0] + v.z * r[1]) * 4, v.y * 2, (ev[0] * f[0] + ev[2] * f[1]) * 4, (ev[0] * r[0] + ev[2] * r[1]) * 4, ev[1] * 2, +me.onGround, +og, b.health / 20, ehp,
      Math.min(1, this.cd / spd), this.hurt / 10, this.ehurt / 10, +(this.old || this.fast), +/axe$/.test(held), +/axe$/.test(eh), +sh, +esh, +shieldUp(e, b), 0, this.shieldOff / 100, Math.min(4, gap) / 4, this.can.bow ? Math.min(1, arr / 8) : 0, this.ut / 32,
      tier(held) * ea / 10, tier(eh) * armour / 10, +!!b.controlState.sprint, this.edge(f[0], f[1]) / 8, this.edge(-f[0], -f[1]) / 8, this.edge(r[0], r[1]) / 8, this.edge(-r[0], -r[1]) / 8, ...u]
  }
  armour(sl) { const P = { leather: 0.28, golden: 0.44, chainmail: 0.48, iron: 0.6, diamond: 0.8, netherite: 0.8, turtle: 0.4 }; const w = [0.15, 0.4, 0.3, 0.15]; let r = 0; (sl || []).forEach((i, k) => { if (i) r += (P[i.name.split('_')[0]] || 0) * (w[k] || 0) }); return Math.max(0.2, 1 - r) }
  tick() {
    const b = this.bot; const e = this.target; if (!e || !e.isValid) return this.stop()
    this.cd++; this.hurt = Math.max(0, this.hurt - 1); this.ehurt = Math.max(0, this.ehurt - 1); this.shieldOff = Math.max(0, this.shieldOff - 1)
    const o = this.obs(); const far = this.h > 16 || Math.abs(e.position.y - b.entity.position.y) > 3.5
    if (far) { this.release(); if (!b.pathfinder.isMoving()) b.pathfinder.setGoal(new goals.GoalFollow(e, 2), true); return } else if (b.pathfinder.goal) { b.pathfinder.setGoal(null); b.clearControlStates() }
    const a = this.policy_(o); const creeper = e.name === 'creeper'
    if (creeper && this.creeper(e)) return
    if (a.use !== 'none' && !this.can[a.use]) a.use = 'none'; if (a.use === 'eat' && b.health > 14) a.use = 'none'
    // The sim has open terrain: walk around walls and never step over an edge the sensors see.
    const dirs = { f: o[30] * 8, b: o[31] * 8, r: o[32] * 8, l: o[33] * 8 }; if (a.forward > 0 && dirs.f < 1.5) a.forward = 0; if (a.forward < 0 && dirs.b < 1.5) a.forward = 0; if (a.strafe > 0 && dirs.r < 1.5) a.strafe = 0; if (a.strafe < 0 && dirs.l < 1.5) a.strafe = 0
    if (this.a.style === 'sumo') a.jump = false // airborne players fly much further when hit
    if (b.entity.isCollidedHorizontally && a.forward > 0) a.jump = true
    const ready = this.old || this.fast ? this.cd >= 2 : this.cd >= this.spd * 0.95; if (ready && (!this.can.shield || process.env.ZE) && a.use !== 'eat' && a.use !== 'bow' && this.reach() <= 3 && (!shieldUp(e, b) || /axe$/.test(b.heldItem?.name || ''))) { a.attack = true; a.use = 'none' } // never miss the first chance to hit
    if (this.refill() || this.potion()) return
    this.aim(a.use === 'bow'); b.setControlState('forward', a.forward > 0); b.setControlState('back', a.forward < 0); b.setControlState('right', a.strafe > 0); b.setControlState('left', a.strafe < 0); b.setControlState('jump', a.jump || !!b.entity.isInWater); b.setControlState('sprint', a.sprint && a.forward > 0)
    this.item(a.use)
    if (a.attack && this.use === 'none' && !this.swap && this.reach() <= 3 && (this.old || this.fast ? this.cd >= 2 : this.cd >= this.spd * 0.9)) { b.attack(e); this.cd = 0 }
  }
  /** Creepers: hit at full reach with a charged weapon, otherwise run; a hissing one is only hit if there is still time. */
  creeper(e) {
    const b = this.bot; const me = b.entity.position; const all = Object.values(b.entities).filter(x => x.name === 'creeper' && x.isValid && x.position.distanceTo(me) < 8); const lit = x => { const s = x.metadata?.[16]; return s === 1 || (s === undefined && x.position.distanceTo(me) < 3) }; const hiss = all.some(lit); const near = all.filter(x => x !== e).some(x => x.position.distanceTo(me) < 4.5); if (this.foe !== e.id) { this.foe = e.id; this.fuse = 0 } this.fuse = hiss ? this.fuse + 1 : Math.max(0, this.fuse - 1); const ready = this.old || this.fast ? this.cd >= 5 : this.cd >= this.spd * 0.95; const r = this.reach()
    this.item('none'); if (ready && r <= 3 && this.fuse < (all.length > 1 ? 8 : 18)) { this.aim(false); b.attack(e); this.cd = 0; return true }
    const away = near || (this.fuse > 0 ? (this.h < 8 && !(ready && this.fuse < 6 && r < 3.6)) : !ready && this.h < 5.5); const d = e.position.minus(me).scaled(0); for (const x of all.length ? all : [e]) { const v = me.minus(x.position); const n = Math.max(0.5, Math.hypot(v.x, v.z)); d.x += v.x / n / n; d.z += v.z / n / n } if (!away) { d.x = me.x - e.position.x; d.z = me.z - e.position.z } let yaw = away ? Math.atan2(-d.x, -d.z) : Math.atan2(d.x, d.z)
    if (away) { let best = -1; for (const k of [0, 0.6, -0.6, 1.2, -1.2]) { const y = yaw + k; const p = b.entity.position; let free = 0; while (free < 6) { const q = p.offset(-Math.sin(y) * (free + 1), 0, -Math.cos(y) * (free + 1)); const f = b.blockAt(q.offset(0, 1.1, 0), false); const g = b.blockAt(q.offset(0, 0.1, 0), false); const g2 = b.blockAt(q.offset(0, 2.1, 0), false); if (f?.boundingBox === 'block' || (g?.boundingBox === 'block' && g2?.boundingBox === 'block')) break; free++ } const v = Math.min(free, this.edge(-Math.sin(y), -Math.cos(y))) - Math.abs(k); if (v > best) { best = v; this.flee = y } } yaw = this.flee }
    const go = away || this.h > 2.6; if (away) b.look(yaw, 0, true); else this.aim(false)
    b.setControlState('back', false); b.setControlState('left', false); b.setControlState('right', false); b.setControlState('forward', go); b.setControlState('sprint', go); b.setControlState('jump', (go && b.entity.isCollidedHorizontally) || !!b.entity.isInWater); return true
  }
  attackSpeed() { const at = this.bot.entity.attributes || {}; const k = Object.keys(at).find(k => /attack_?speed/i.test(k)); return k ? at[k].value ?? 4 : 4 }
  policy_(o) { return this.a.policy.act(o) }
  reach() { const e = this.target; const eye = this.bot.entity.position.offset(0, 1.62, 0); const w = (e.width || 0.6) / 2; const p = e.position; const c = [clamp(eye.x, p.x - w, p.x + w), clamp(eye.y, p.y, p.y + (e.height || 1.8)), clamp(eye.z, p.z - w, p.z + w)]; return Math.hypot(eye.x - c[0], eye.y - c[1], eye.z - c[2]) }
  aim(bow) {
    const b = this.bot; const e = this.target; const eye = b.entity.position.offset(0, 1.62, 0); let p = e.position.offset(0, (e.height || 1.8) * 0.75, 0)
    if (bow) { const t = this.h / 2.6; p = p.offset(this.ev[0] * t, 0.05 * t * t / 2 * 0.9, this.ev[2] * t) }
    const d = p.minus(eye); const yaw = Math.atan2(-d.x, -d.z); const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); const dy = Math.atan2(Math.sin(yaw - b.entity.yaw), Math.cos(yaw - b.entity.yaw)); const mx = 0.7
    b.look(b.entity.yaw + clamp(dy, -mx, mx), b.entity.pitch + clamp(pitch - b.entity.pitch, -mx, mx), true)
  }
  /** A used totem is replaced at once. */
  refill() {
    if (!this.modern || this.swap || this.bot.inventory.slots[45]?.name === 'totem_of_undying') return false; const t = this.bot.inventory.items().find(i => i.name === 'totem_of_undying'); if (!t) return false
    this.release(); this.swap = 1; this.bot.equip(t, 'off-hand').catch(() => {}).finally(() => { this.swap = 0 }); return true
  }
  healPot() { return this.bot.inventory.items().find(i => i.name === 'splash_potion' && /healing/.test(JSON.stringify(i.nbt || i.components || '')) || i.name === 'potion' && this.old && (i.metadata & 0x400f) === 0x4005) }
  /** Splash healing at the feet, looking straight down. */
  potion() {
    const b = this.bot; if (this.potting) { b.look(b.entity.yaw, -1.57, true); return true } if (this.swap || b.health > 10 || Date.now() - (this.potAt || 0) < 900 || !b.entity.onGround) return false; const p = this.healPot(); if (!p) return false
    this.release(); this.potting = true; this.swap = 1; b.setControlState('sprint', false); (async () => { try { await b.equip(p, 'hand'); await b.look(b.entity.yaw, -1.57, true); await sleep(60); b.activateItem(); this.potAt = Date.now(); await sleep(60); const w = this.weapon(); if (w) await b.equip(w, 'hand') } catch {} finally { this.potting = false; this.swap = 0; this.cd = 0 } })(); return true
  }
  item(u) {
    const b = this.bot; if (this.swap) return
    if (this.use === 'eat' && this.ut < 34 && b.health > 0) { this.ut++; return } // finish the bite
    if (u === this.use) { this.ut++; if (u === 'bow' && this.ut > 22) this.release(); return }
    this.release(); if (u === 'none') { const w = this.weapon(); if (w && b.heldItem?.name !== w.name) this.hold(w, () => {}); return }
    if (u === 'shield') { b.activateItem(true); this.use = 'shield'; return }
    const it = b.inventory.items().find(i => u === 'bow' ? i.name === 'bow' : heals.test(i.name)); if (it) this.hold(it, () => { b.activateItem(); this.use = u; this.ut = 0 })
  }
  hold(it, then) { this.swap = 1; this.bot.equip(it, 'hand').then(() => { if (this.active) then() }).catch(() => {}).finally(() => { this.swap = 0; this.cd = 0 }) }
  /** Fight until the target is gone. Resolves 'won' | 'lost' | 'retreat'. */
  async fight(target, { minHp = 7, ms = 180000 } = {}) {
    const b = this.bot; let dead = false; const f = e => { if (e === target) dead = true }; b.on('entityDead', f); const t0 = Date.now(); const ep = this.a.epoch
    try {
      await this.ready(); if (this.a.style === 'crystal') this.crystalLoop(target).catch(e => this.a.log(e.message)); this.start(target)
      while (true) { await sleep(50); if (dead) return 'won'; if (!target.isValid) { await sleep(200); return dead ? 'won' : 'lost' } if (ep !== this.a.epoch) throw new Error('interrupted'); if (b.health < minHp && !b.inventory.items().some(i => heals.test(i.name))) return 'retreat'; if (Date.now() - t0 > ms) return 'lost'; if (!this.active) this.start(target) }
    } finally { b.removeListener('entityDead', f); if (this.target === target) this.stop() }
  }
  /** Rough end-crystal damage before armour, at distance d with clear sight. */
  blast(d) { const i = Math.max(0, 1 - d / 12); return (i * i + i) / 2 * 84 + 1 }
  /** Scripted end-crystal play on top of the learned movement: hit crystals near the target, place new ones, lay obsidian if there is none. */
  async crystalLoop(target) {
    const b = this.bot; const { Vec3 } = require('vec3'); const eye = () => b.entity.position.offset(0, 1.62, 0); const air = p => { const k = b.blockAt(p, false); return k && k.boundingBox === 'empty' && !/lava|water/.test(k.name) }
    const clearOf = p => !Object.values(b.entities).some(e => e.name !== 'item' && Math.abs(e.position.x - p.x - 0.5) < 0.8 && Math.abs(e.position.z - p.z - 0.5) < 0.8 && e.position.y < p.y + 2 && e.position.y + (e.height || 1.8) > p.y)
    const armed = () => b.inventory.slots[45]?.name === 'totem_of_undying'; const good = c => { const dt = c.distanceTo(target.position); const dm = c.distanceTo(b.entity.position); return dt < 5 && this.blast(dt) - this.blast(dm) * 1.3 }
    while (target.isValid && this.a.style === 'crystal') {
      await sleep(50); if (!this.active || this.target !== target) { if (this.done) return; continue } if (this.swap || !b.inventory.items().some(i => i.name === 'end_crystal') || (!armed() && b.health < 12)) continue
      const hit = Object.values(b.entities).filter(e => e.name === 'end_crystal' && e.position.distanceTo(eye()) < 3.9 && good(e.position) > 2).sort((x, y) => good(y.position) - good(x.position))[0]
      if (hit) { this.release(); b.lookAt(hit.position.offset(0, 0.8, 0), true); b.attack(hit); this.stats.pop++; await sleep(100); continue }
      const o = target.position.floored(); let best = null; let ob = null
      for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = -2; y <= 0; y++) { const p = o.offset(x, y, z); const top = p.offset(0.5, 1, 0.5); if (top.distanceTo(eye()) > 4.2) continue; const v = good(top); if (!(v > 2)) continue; const k = b.blockAt(p, false); if (!k || !air(p.offset(0, 1, 0)) || !air(p.offset(0, 2, 0)) || !clearOf(p.offset(0, 1, 0))) continue; if (/^(obsidian|bedrock)$/.test(k.name)) { if (!best || v > best.v) best = { v, k } } else if (k.boundingBox === 'empty' && b.blockAt(p.offset(0, -1, 0), false)?.boundingBox === 'block' && clearOf(p) && (!ob || v > ob.v)) ob = { v, k: b.blockAt(p.offset(0, -1, 0)) } }
      const pick = best || ob; const it = b.inventory.items().find(i => i.name === (best ? 'end_crystal' : 'obsidian')); if (!pick || !it) continue
      this.release(); this.swap = 1; try { await b.equip(it, 'hand'); await b.lookAt(pick.k.position.offset(0.5, 1, 0.5), true); await b._genericPlace(pick.k, new Vec3(0, 1, 0), { forceLook: 'ignore', swingArm: 'right' }); this.stats[best ? 'crystal' : 'obsidian']++; await sleep(60) } catch (e) { this.stats.err = e.message } finally { this.swap = 0 }
    }
  }
}
function shieldUp(e, bot) { const m = e.metadata; if (!m || !(e.equipment || []).some(i => i?.name === 'shield')) return false; const v = m[bot.supportFeature('itemsWithComponents') || bot.registry.isNewerOrEqualTo?.('1.17') ? 8 : 7]; return typeof v === 'number' && (v & 1) === 1 }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
module.exports = { Combat }
