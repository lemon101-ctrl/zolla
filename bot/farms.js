'use strict'
const { Vec3 } = require('vec3'); const { goals } = require('mineflayer-pathfinder'); const lex = require('./lexicon'); const { sleep } = require('./util')
const AIR = /^(air|cave_air|void_air|short_grass|grass|tall_grass|tallgrass|fern|dandelion|poppy|snow|dead_bush)$/
/** Built-in designs that the bot can finish alone. Anything else: web lookup, or a schematic file from the user. */
class Farms {
  constructor(a) { this.a = a; this.bot = a.bot }
  get s() { return this.a.skills }
  async build(text) {
    const id = lex.farm(text); const crop = { wheat: ['wheat_seeds', 'wheat'], carrot: ['carrot', 'carrots'], potato: ['potato', 'potatoes'] }[id]
    if (crop) return this.crops(id, ...crop); if (id === 'sugar_cane') return this.cane(); if (id === 'wood') return this.trees(); if (id === 'enderman') return this.enderman()
    let info; try { info = await require('./web').tutorial(`${{ iron: 'iron golem', gold: 'zombified piglin', mob: 'mob farm', xp: 'experience' }[id] || (id ? id.replace('_', ' ') : text)} farming`) } catch (e) { info = this.a.t('noWeb', { why: e.message }) }
    return this.a.t('farmWeb', { x: info })
  }
  /** Flat, open w x d area with solid ground; returns its low corner at foot level. */
  site(w, d, ground = /^(grass_block|grass|dirt|farmland|coarse_dirt)$/) {
    const o = this.bot.entity.position.floored(); const okCol = (x, y, z) => { const g = this.bot.blockAt(new Vec3(x, y - 1, z), false); return g && ground.test(g.name) && [0, 1, 2].every(k => AIR.test(this.bot.blockAt(new Vec3(x, y + k, z), false)?.name || '')) }
    for (let r = 2; r <= 40; r += 3) for (let k = 0; k < 16; k++) { const x0 = o.x + Math.round(Math.cos(k * 0.3927) * r); const z0 = o.z + Math.round(Math.sin(k * 0.3927) * r); for (let y = o.y + 4; y >= o.y - 5; y--) { if (!okCol(x0, y, z0)) continue; let ok = true; for (let i = 0; i < w && ok; i++) for (let j = 0; j < d && ok; j++) ok = okCol(x0 + i, y, z0 + j); if (ok) return new Vec3(x0, y, z0) } } return null
  }
  async findSite(w, d, g) { for (let i = 0; i < 6; i++) { const p = this.site(w, d, g); if (p) return p; await this.s.wander(50) } throw this.s.F('noFlat') }
  done(id, p) { return this.a.t('farmKnown', { x: id, pos: `${p.x} ${p.y} ${p.z}` }) }
  async pour(p) { await this.a.near(p, 2); await this.a.act(async b => { await b.equip(this.s.id('water_bucket'), 'hand'); await b.lookAt(p.offset(0.5, 0, 0.5), true); b.activateItem(); await sleep(500); if (b.blockAt(p)?.name !== 'water') throw new Error('water') }) }
  async crops(id, seed, plant) {
    const S = this.s; const hoe = () => this.bot.inventory.items().find(i => /_hoe$/.test(i.name)); if (!hoe()) await S.obtain('wooden_hoe', 1); await S.obtain('water_bucket', 1); await S.obtain(seed, id === 'wheat' ? 12 : 4)
    const o = await this.findSite(9, 9); const c = o.offset(4, -1, 4); await this.a.near(c.offset(1, 1, 0), 1); await S.dig(this.bot.blockAt(c)); await this.pour(c)
    const cells = []; for (let x = 0; x < 9; x++) for (let z = 0; z < 9; z++) if (x !== 4 || z !== 4) cells.push(o.offset(x, -1, x % 2 ? 8 - z : z))
    let n = 0; for (const p of cells) { if (!S.count(seed)) break; if (!hoe()) await S.obtain('wooden_hoe', 1); await this.a.near(p, 3); await this.a.act(async b => { const w = b.blockAt(p.offset(0, 1, 0)); if (w && !/air/.test(w.name) && w.name !== plant) await b.dig(w); if (b.blockAt(p).name !== 'farmland') { await b.equip(hoe(), 'hand'); await b.activateBlock(b.blockAt(p), new Vec3(0, 1, 0)); await sleep(150) } if (b.blockAt(p.offset(0, 1, 0)).name !== plant) { await b.equip(S.id(seed), 'hand'); await b.placeBlock(b.blockAt(p), new Vec3(0, 1, 0)) } }).then(() => { n++ }).catch(e => { this.a.check(); this.a.log('plant: ' + e.message) }) }
    return this.a.t('planted', { x: id, n, pos: `${o.x} ${o.y} ${o.z}` })
  }
  async cane() { // water trench with cane on both sides
    const S = this.s; const it = S.id('sugar_cane') != null ? 'sugar_cane' : 'reeds'; await S.obtain('water_bucket', 2); await S.obtain(it, 10); const o = await this.findSite(8, 3)
    const L = Array.from({ length: 6 }, (_, i) => o.offset(i + 1, -1, 1)); for (const p of L) { await this.a.near(p.offset(0, 1, 1), 1); await S.dig(this.bot.blockAt(p)) } await this.pour(L[0]); await this.pour(L[5]); await sleep(1500)
    for (const p of L) for (const z of [-1, 1]) if (S.count(it)) await S.place(p.offset(0, 1, z), it).catch(() => this.a.check()); return this.done('sugar cane', o)
  }
  async trees() { const S = this.s; const w = S.wood(); const sap = S.id(w + '_sapling') != null ? w + '_sapling' : 'sapling'; const has = () => S.count(n => n === sap); if (has() < 4) await S.mineBlocks(b => b === (sap === 'sapling' ? 'leaves' : w + '_leaves'), n => n === sap, 4, sap); const o = await this.findSite(9, 9); let k = 0; for (const [x, z] of [[1, 1], [1, 7], [7, 1], [7, 7], [4, 4]]) if (has()) { await S.place(o.offset(x, 0, z), sap); k++ } return this.done(`${k} ${w}`, o) }
  /** Hand-grinder: a roof 2 blocks high. Endermen are 2.9 tall, so they cannot get in, but they can be hit from inside. */
  async enderman() {
    const S = this.s; const mat = this.bot.game.dimension?.includes('end') ? 'end_stone' : 'cobblestone'; await S.obtain('stone_sword', S.count(n => /_sword$/.test(n)) ? 0 : 1); await S.obtain(mat, 36); const o = await this.findSite(7, 7, /^(grass_block|grass|dirt|stone|sand|end_stone|netherrack|warped_nylium|podzol|coarse_dirt)$/); const L = []
    for (const [x, z] of [[1, 1], [1, 5], [5, 1], [5, 5]]) for (const y of [0, 1]) L.push([o.offset(x, y, z), mat]); for (let x = 1; x <= 5; x++) for (let z = 1; z <= 5; z++) L.push([o.offset(x, 2, z), mat]); await this.blocks(L); const c = o.offset(3, 0, 3); await this.a.goto(new goals.GoalBlock(c.x, c.y, c.z)); this.a.say(this.done('enderman', o)); return this.grind(c, 'enderman')
  }
  async grind(c, mob) { // stay under the roof, provoke by looking, hit when in reach
    const b = this.bot; while (true) {
      await this.a.clear(); if (b.entity.position.distanceTo(c.offset(0.5, 0, 0.5)) > 1.2) await this.a.goto(new goals.GoalBlock(c.x, c.y, c.z), 15000).catch(() => this.a.check()); if (b.health < 9) { await sleep(1000); if (b.food < 20 && this.a.survive.food(true)) await this.a.act(() => this.a.survive.eat(true)).catch(() => this.a.check()); continue }
      const e = this.a.survive.nearest(x => x.name === mob && x.position.distanceTo(c) < 48); if (!e || e.position.distanceTo(c) > 14) { const it = this.a.survive.nearest(x => x.name === 'item' && x.position.distanceTo(c) < 7); if (it) { await this.s.collectDrops(c, 7).catch(() => this.a.check()); continue } } if (!e) { await sleep(500); continue } const d = e.position.distanceTo(b.entity.position); await this.a.act(async x => { const w = this.a.combat.weapon(); if (w && x.heldItem?.type !== w.type) await x.equip(w, 'hand'); if (d < 3.6) { await x.lookAt(e.position.offset(0, 0.8, 0), true); x.attack(e); await sleep(620); return }
        // An enderman freezes while stared at and charges once the player looks away.
        await x.lookAt(e.position.offset(0, 2.55, 0), true); await sleep(450); await x.look(x.entity.yaw + Math.PI / 2, -1.2, true); for (let i = 0; i < 25 && e.isValid && e.position.distanceTo(x.entity.position) >= 3.6; i++) await sleep(100) }, 1).catch(() => this.a.check())
    }
  }
  /** Place [pos, item] pairs bottom-up, each only once it has a neighbour to attach to. */
  async blocks(list) {
    let todo = list.filter(([p, n]) => this.bot.blockAt(p)?.name !== n); this.a.say(this.a.t('building', { x: todo.length })); let bad = 0
    while (todo.length) { const me = this.bot.entity.position; const can = todo.filter(([p]) => [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]].some(d => this.bot.blockAt(p.offset(...d))?.boundingBox === 'block')); if (!can.length) throw new Error('no support'); can.sort((x, y) => x[0].y - y[0].y || x[0].distanceTo(me) - y[0].distanceTo(me)); const j = can[0]; if (!this.s.count(j[1])) await this.s.obtain(j[1], todo.filter(t => t[1] === j[1]).length); try { await this.s.place(j[0], j[1]); todo = todo.filter(t => t !== j); bad = 0 } catch (e) { const { Failed } = require('./agent'); if (e instanceof Failed) throw e; this.a.check(); if (++bad > 6) throw e; todo = [...todo.filter(t => t !== j), j]; await sleep(200) } }
  }
  async schematic(file) {
    const { Schematic } = require('prismarine-schematic'); const s = await Schematic.read(await require('fs').promises.readFile(file), this.bot.version); const a = s.start(); const e = s.end(); const L = []; const need = {}
    for (let y = a.y; y <= e.y; y++) for (let x = a.x; x <= e.x; x++) for (let z = a.z; z <= e.z; z++) { const b = s.getBlock(new Vec3(x, y, z)); if (!b || /air$|^water$|^lava$/.test(b.name)) continue; const n = this.s.id(b.name) != null ? b.name : { redstone_wire: 'redstone', wall_torch: 'torch', wheat: 'wheat_seeds', carrots: 'carrot', potatoes: 'potato' }[b.name]; if (!n) { this.a.log('schematic: skipped ' + b.name); continue } L.push([new Vec3(x - a.x, y - a.y, z - a.z), n]); need[n] = (need[n] || 0) + 1 }
    const w = e.x - a.x + 1; const d = e.z - a.z + 1; this.a.say(this.a.t('need', { x: Object.entries(need).map(([k, n]) => `${n} ${this.s.nice(k)}`).join(', ') })); for (const k in need) await this.s.obtain(k, Math.min(need[k], 256)); const o = await this.findSite(w, d, /^(grass_block|grass|dirt|stone|sand|sandstone|end_stone|netherrack|podzol)$/); await this.blocks(L.map(([p, n]) => [p.plus(o), n])); return this.done('schematic', o)
  }
}
module.exports = { Farms }
