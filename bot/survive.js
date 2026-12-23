'use strict'
const { sleep } = require('./util'); const { goals } = require('mineflayer-pathfinder')
const HOSTILE = /^(zombie|zombie_villager|husk|drowned|skeleton|stray|bogged|wither_skeleton|creeper|spider|cave_spider|witch|slime|magma_cube|blaze|pillager|vindicator|evoker|ravager|phantom|silverfish|endermite|hoglin|zoglin|piglin_brute|guardian|vex|breeze)$/
const BAD = /rotten_flesh|spider_eye|poisonous|pufferfish|^chicken$|chorus|suspicious|golden_apple/
/** Reflexes that can take over from any task. Runs every 250 ms. */
class Survive {
  constructor(agent) { this.a = agent; this.bot = agent.bot; this.busy = false; this.provoked = new Map(); this.hp = 20; this.reactive = true
    this.bot.on('entityHurt', e => { if (e !== this.bot.entity) return; const p = this.nearest(x => x.type === 'player' && x.position.distanceTo(this.bot.entity.position) < 4.5 && x.username?.toLowerCase() !== this.a.owner?.toLowerCase()); if (p) this.provoked.set(p.username, [...(this.provoked.get(p.username) || []).filter(t => Date.now() - t < 8000), Date.now()]) }) }
  nearest(f) { const p = this.bot.entity.position; let r = null; let d = 1e9; for (const e of Object.values(this.bot.entities)) if (e !== this.bot.entity && e.isValid && e.position && f(e)) { const k = e.position.distanceTo(p); if (k < d) { d = k; r = e } } return r }
  threats(r) { const p = this.bot.entity.position; return Object.values(this.bot.entities).filter(e => e !== this.bot.entity && e.isValid && HOSTILE.test(e.name || '') && e.position.distanceTo(p) < r && Math.abs(e.position.y - p.y) < 8) }
  food(any) { const F = this.bot.registry.foodsByName; return this.bot.inventory.items().filter(i => F[i.name] && (any || !BAD.test(i.name))).sort((x, y) => (F[y.name].effectiveQuality || F[y.name].foodPoints) - (F[x.name].effectiveQuality || F[x.name].foodPoints))[0] }
  async eat(any) { const f = this.food(any); if (!f || this.bot.food >= 20) return false; await this.bot.equip(f, 'hand'); await this.bot.consume(); return true }
  async take(name, fn) { if (this.busy) return; this.busy = true; const a = this.a; const had = a.emergency; a.halt(); a.emergency = name; this.a.emit('reflex', name); const ep = a.epoch; try { await fn(() => a.epoch !== ep || a.paused) } catch (e) { a.log(name + ': ' + e.message) } finally { a.emergency = had; if (!a.paused) { a.combat.stop(); this.bot.pathfinder.setGoal(null); this.bot.clearControlStates() } this.busy = false; this.a.emit('reflex', '') } }
  async tick() {
    const b = this.bot; const a = this.a; if (this.busy || a.paused || !b.health || b.health <= 0) return
    const feet = b.blockAt(b.entity.position, false); const head = b.blockAt(b.entity.position.offset(0, 1.6, 0), false); const inLava = b.entity.isInLava || /lava|fire/.test(feet?.name || ''); const duel = a.combat.active && a.combat.target?.type === 'player'
    if (inLava) return this.take('lava', () => this.escape())
    if ((b.oxygenLevel ?? 20) < 7 && head?.name === 'water') return this.take('air', async cut => { const t = Date.now(); while (!cut() && Date.now() - t < 12000 && b.blockAt(b.entity.position.offset(0, 1.6, 0))?.name === 'water') { b.setControlState('jump', true); await sleep(100) } })
    if (duel || a.task?.name === 'pvp') return // the duel has its own retreat rule
    if (a.combat.active && a.combat.target?.name !== 'creeper') { const c = this.nearest(e => e.name === 'creeper' && Math.abs(e.position.y - b.entity.position.y) < 4 && e.position.distanceTo(b.entity.position) < 6); if (c && this.sees(c)) { a.combat.target = c; a.combat.last = null } }
    const near = this.threats(b.health < 9 ? 14 : 7).filter(e => e.name !== 'creeper' || e.position.distanceTo(b.entity.position) < 9)
    if (b.health < 7 && (near.length || this.food(true) || b.health < this.hp)) { this.hp = b.health; return this.take('retreat', cut => this.retreat(cut)) } this.hp = b.health
    if (a.combat.active) return
    if (near.length) { const e = near.sort((x, y) => x.position.distanceTo(b.entity.position) - y.position.distanceTo(b.entity.position))[0]; if (this.sees(e)) { const armed = !!a.combat.weapon(); if ((e.name === 'creeper' && !armed) || near.length > 4 || (b.health < 10 && !armed)) return this.take('retreat', cut => this.retreat(cut)); return this.take('fight', () => this.fight(e)) } }
    if (this.reactive) for (const [n, t] of this.provoked) { const hits = t.filter(x => Date.now() - x < 8000); const p = b.players[n]?.entity; if (hits.length >= 2 && p?.isValid && p.position.distanceTo(b.entity.position) < 12) { this.provoked.delete(n); a.say(a.t('defend')); return this.take('fight', () => this.fight(p)) } }
    if ((b.food <= 14 || (b.health < 16 && b.food < 20)) && !b.targetDigBlock && this.food(b.food < 6)) return this.take('eat', () => this.eat(b.food < 6))
  }
  sees(e) { const from = this.bot.entity.position.offset(0, 1.6, 0); const d = e.position.offset(0, (e.height || 1.8) * 0.7, 0).minus(from); const n = d.norm(); const hit = this.bot.world.raycast(from, d.scaled(1 / n), n); return !hit }
  async fight(e) { const r = await this.a.combat.fight(e, { minHp: 7, ms: 45000 }); if (r === 'retreat') await this.retreat(() => this.a.paused) }
  async go(goal, ms) { let t; try { await Promise.race([this.bot.pathfinder.goto(goal), new Promise(resolve => { t = setTimeout(resolve, ms) })]) } catch {} finally { clearTimeout(t); this.bot.pathfinder.setGoal(null) } }
  async escape() { const b = this.bot; const w = b.findBlock({ matching: k => k.name === 'water', maxDistance: 16 }); b.setControlState('jump', true); if (w) return this.go(new goals.GoalNear(w.position.x, w.position.y, w.position.z, 0), 8000); const s = b.findBlock({ matching: k => k.boundingBox === 'block', maxDistance: 10, useExtraInfo: k => [1, 2].every(i => b.blockAt(k.position.offset(0, i, 0))?.name === 'air') }); if (s) await this.go(new goals.GoalBlock(s.position.x, s.position.y + 1, s.position.z), 8000) }
  async retreat(cut) {
    const b = this.bot; this.a.say(this.a.t('retreat')); const t0 = Date.now()
    const gap = b.inventory.items().find(i => /golden_apple$/.test(i.name)); if (gap && b.health < 9) { await b.equip(gap, 'hand'); await b.consume().catch(() => {}) }
    while (!cut() && Date.now() - t0 < 90000) {
      const T = this.threats(16); if (!T.length) { if (b.food < 20 && this.food(true)) await this.eat(true).catch(() => {}); if (b.health >= 14 || (b.food < 18 && !this.food(true))) return; await sleep(500); continue }
      if (Date.now() - t0 > 9000 && T.some(e => e.position.distanceTo(b.entity.position) < 7) && await this.bunker()) { continue }
      const p = b.entity.position; let x = 0; let z = 0; for (const e of T) { const d = p.minus(e.position); const n = Math.max(1, Math.hypot(d.x, d.z)); x += d.x / n / n; z += d.z / n / n } const n = Math.hypot(x, z) || 1
      await this.go(new goals.GoalNearXZ(p.x + x / n * 20, p.z + z / n * 20, 3), 5000)
    }
  }
  /** Surround the bot with blocks and recover inside. */
  async bunker() {
    const b = this.bot; const { Vec3 } = require('vec3'); const bl = () => b.inventory.items().find(i => /^(cobblestone|dirt|stone|cobbled_deepslate|netherrack|andesite|diorite|granite)$/.test(i.name)); if (!bl() || b.inventory.items().filter(i => i.name === bl().name).reduce((s, i) => s + i.count, 0) < 9) return false
    const o = b.entity.position.floored(); for (const y of [0, 1]) for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = o.offset(x, y, z); if (b.blockAt(t)?.boundingBox === 'block') continue; const u = b.blockAt(t.offset(0, -1, 0)); if (u?.boundingBox !== 'block' || !bl()) return false; await b.equip(bl(), 'hand'); await b.placeBlock(u, new Vec3(0, 1, 0)).catch(() => {}) }
    const w = b.blockAt(o.offset(1, 1, 0)); const top = b.blockAt(o.offset(1, 2, 0)); if (w?.boundingBox === 'block' && top?.boundingBox !== 'block' && bl()) { await b.equip(bl(), 'hand'); await b.placeBlock(w, new Vec3(0, 1, 0)).catch(() => {}); const s = b.blockAt(o.offset(1, 2, 0)); if (s?.boundingBox === 'block' && bl()) await b.placeBlock(s, new Vec3(-1, 0, 0)).catch(() => {}) }
    for (let i = 0; i < 60 && b.health < 18; i++) { if (b.food < 20 && this.food(true)) await this.eat(true).catch(() => {}); if (b.food < 18 && !this.food(true)) break; await sleep(500) } return true
  }
}
module.exports = { Survive, HOSTILE }
