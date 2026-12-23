'use strict'
const { sleep } = require('./util'); const { goals } = require('mineflayer-pathfinder')
const WEAPON = { netherite: 4, diamond: 3, iron: 2, stone: 1, golden: 0, wooden: 0 }
const heals = /^(enchanted_golden_apple|golden_apple)$/
class Combat {
  constructor(agent) { this.a = agent; this.bot = agent.bot; this.modern = !!this.bot.supportFeature('doesntHaveOffHandSlot') === false; this.old = !this.modern; this.on = this.tick.bind(this); this.cd = 100; this.hurt = 0; this.ehurt = 0; this.use = 'none'; this.ut = 0; this.shieldOff = 0; this.active = false
    this.bot.on('entityHurt', e => { if (e === this.bot.entity) this.hurt = 10; else if (e === this.target) this.ehurt = 10 }); this.last = null; this.swap = 0 }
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
    const held = b.heldItem?.name || ''; const eh = e.heldItem?.name || e.equipment?.[0]?.name || ''; const spd = /axe$/.test(held) ? 20 : /sword$/.test(held) ? 12.5 : 5; this.spd = this.old ? 1 : spd
    const has = n => b.inventory.items().filter(i => n.test(i.name)).reduce((s, i) => s + i.count, 0); const gap = has(heals); const arr = has(/arrow$/); const bow = has(/^(bow)$/); const sh = this.modern && b.inventory.slots[45]?.name === 'shield'; const esh = (e.equipment || []).some(i => i?.name === 'shield')
    const tier = n => { const m = n.match(/^(\w+?)_(sword|axe)$/); return m ? (WEAPON[m[1]] ?? 0) + (m[2] === 'axe' ? 9 : 4) : 1 }; const armour = this.armour(b.inventory.slots.slice(5, 9)); const ea = this.armour((e.equipment || []).slice(1, 6)); const v = me.velocity; const og = Math.abs(ev[1]) < 0.02
    this.can = { shield: sh && this.shieldOff <= 0 && this.a.style !== 'sumo', bow: bow && arr && this.a.style !== 'sumo', eat: gap > 0 && this.a.style !== 'sumo' }; this.h = h
    const u = ['none', 'shield', 'bow', 'eat'].map(k => +(this.use === k)); const ehp = typeof e.health === 'number' && e.health > 0 ? Math.min(1.2, e.health / 20) : -1
    return [Math.min(3, h / 8), clamp(h - 3, -1, 1), (e.position.y - me.position.y) / 3, (v.x * f[0] + v.z * f[1]) * 4, (v.x * r[0] + v.z * r[1]) * 4, v.y * 2, (ev[0] * f[0] + ev[2] * f[1]) * 4, (ev[0] * r[0] + ev[2] * r[1]) * 4, ev[1] * 2, +me.onGround, +og, b.health / 20, ehp,
      Math.min(1, this.cd / spd), this.hurt / 10, this.ehurt / 10, +this.old, +/axe$/.test(held), +/axe$/.test(eh), +sh, +esh, +shieldUp(e, b), 0, this.shieldOff / 100, Math.min(4, gap) / 4, this.can.bow ? Math.min(1, arr / 8) : 0, this.ut / 32,
      tier(held) * ea / 10, tier(eh) * armour / 10, +!!b.controlState.sprint, this.edge(f[0], f[1]) / 8, this.edge(-f[0], -f[1]) / 8, this.edge(r[0], r[1]) / 8, this.edge(-r[0], -r[1]) / 8, ...u]
  }
  armour(sl) { const P = { leather: 0.28, golden: 0.44, chainmail: 0.48, iron: 0.6, diamond: 0.8, netherite: 0.8, turtle: 0.4 }; const w = [0.15, 0.4, 0.3, 0.15]; let r = 0; (sl || []).forEach((i, k) => { if (i) r += (P[i.name.split('_')[0]] || 0) * (w[k] || 0) }); return Math.max(0.2, 1 - r) }
  tick() {
    const b = this.bot; const e = this.target; if (!e || !e.isValid) return this.stop()
    this.cd++; this.hurt = Math.max(0, this.hurt - 1); this.ehurt = Math.max(0, this.ehurt - 1); this.shieldOff = Math.max(0, this.shieldOff - 1)
    const o = this.obs(); const far = this.h > 16 || Math.abs(e.position.y - b.entity.position.y) > 3.5
    if (far) { this.release(); if (!b.pathfinder.isMoving()) b.pathfinder.setGoal(new goals.GoalFollow(e, 2), true); return } else if (b.pathfinder.goal) { b.pathfinder.setGoal(null); b.clearControlStates() }
    const a = this.policy_(o); const creeper = e.name === 'creeper'
    if (creeper && this.h < 4 && this.cd < this.spd) { a.forward = -1; a.sprint = false } // hit, then step away from the blast
    if (a.use !== 'none' && !this.can[a.use]) a.use = 'none'; if (a.use === 'eat' && b.health > 14) a.use = 'none'
    // The sim has open terrain: walk around walls and never step over an edge the sensors see.
    const dirs = { f: o[30] * 8, b: o[31] * 8, r: o[32] * 8, l: o[33] * 8 }; if (a.forward > 0 && dirs.f < 1.5) a.forward = 0; if (a.forward < 0 && dirs.b < 1.5) a.forward = 0; if (a.strafe > 0 && dirs.r < 1.5) a.strafe = 0; if (a.strafe < 0 && dirs.l < 1.5) a.strafe = 0
    if (b.entity.isCollidedHorizontally && a.forward > 0) a.jump = true
    this.aim(a.use === 'bow'); b.setControlState('forward', a.forward > 0); b.setControlState('back', a.forward < 0); b.setControlState('right', a.strafe > 0); b.setControlState('left', a.strafe < 0); b.setControlState('jump', a.jump || !!b.entity.isInWater); b.setControlState('sprint', a.sprint && a.forward > 0)
    this.item(a.use)
    if (a.attack && this.use === 'none' && !this.swap && this.reach() <= 3 && (this.old ? this.cd >= 2 : this.cd >= this.spd * 0.9)) { b.attack(e); this.cd = 0 }
  }
  policy_(o) { return this.a.policy.act(o) }
  reach() { const e = this.target; const eye = this.bot.entity.position.offset(0, 1.62, 0); const w = (e.width || 0.6) / 2; const p = e.position; const c = [clamp(eye.x, p.x - w, p.x + w), clamp(eye.y, p.y, p.y + (e.height || 1.8)), clamp(eye.z, p.z - w, p.z + w)]; return Math.hypot(eye.x - c[0], eye.y - c[1], eye.z - c[2]) }
  aim(bow) {
    const b = this.bot; const e = this.target; const eye = b.entity.position.offset(0, 1.62, 0); let p = e.position.offset(0, (e.height || 1.8) * 0.75, 0)
    if (bow) { const t = this.h / 2.6; p = p.offset(this.ev[0] * t, 0.05 * t * t / 2 * 0.9, this.ev[2] * t) }
    const d = p.minus(eye); const yaw = Math.atan2(-d.x, -d.z); const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); const dy = Math.atan2(Math.sin(yaw - b.entity.yaw), Math.cos(yaw - b.entity.yaw)); const mx = 0.7
    b.look(b.entity.yaw + clamp(dy, -mx, mx), b.entity.pitch + clamp(pitch - b.entity.pitch, -mx, mx), true)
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
  /** Experimental: scripted end-crystal pressure on top of the learned movement. */
  async crystalLoop(target) {
    const b = this.bot; const { Vec3 } = require('vec3')
    while (this.active ? this.target === target : target.isValid && this.a.style === 'crystal') {
      await sleep(150); if (!this.active || this.target !== target) { if (!target.isValid) return; continue } const cr = b.inventory.items().find(i => i.name === 'end_crystal'); if (!cr || b.health < 12) continue
      const near = b.findBlock({ matching: k => k.name === 'obsidian' || k.name === 'bedrock', maxDistance: 4, useExtraInfo: k => b.blockAt(k.position.offset(0, 1, 0))?.name === 'air' && k.position.distanceTo(target.position) < 3 && k.position.distanceTo(b.entity.position) > 2.2 }); if (!near) continue
      this.swap = 1; try { await b.equip(cr, 'hand'); const c = await b.placeEntity(near, new Vec3(0, 1, 0)); if (c) b.attack(c) } catch {} finally { this.swap = 0 }
    }
  }
}
function shieldUp(e, bot) { const m = e.metadata; if (!m || !(e.equipment || []).some(i => i?.name === 'shield')) return false; const v = m[bot.supportFeature('itemsWithComponents') || bot.registry.isNewerOrEqualTo?.('1.17') ? 8 : 7]; return typeof v === 'number' && (v & 1) === 1 }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
module.exports = { Combat }
