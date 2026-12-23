'use strict'
const { goals } = require('mineflayer-pathfinder'); const { Vec3 } = require('vec3'); const lex = require('./lexicon'); const { sleep } = require('./util'); const { HOSTILE } = require('./survive')
const ORE = { coal: ['coal', 1, 96], raw_iron: ['iron', 2, 16], raw_copper: ['copper', 2, 48], raw_gold: ['gold', 3, -16], diamond: ['diamond', 3, -58], emerald: ['emerald', 3, 232], redstone: ['redstone', 3, -58], lapis_lazuli: ['lapis', 2, 0] }
const OLDY = { coal: 60, raw_iron: 40, iron_ore: 40, raw_gold: 24, gold_ore: 24, diamond: 11, redstone: 11, lapis_lazuli: 16, emerald: 20 }
const MOB = { leather: ['cow'], beef: ['cow'], porkchop: ['pig'], mutton: ['sheep'], chicken: ['chicken'], feather: ['chicken'], rabbit: ['rabbit'], string: ['spider'], spider_eye: ['spider'], bone: ['skeleton'], arrow: ['skeleton'], gunpowder: ['creeper'], rotten_flesh: ['zombie'], ender_pearl: ['enderman'], slime_ball: ['slime'], blaze_rod: ['blaze'], ink_sac: ['squid'], white_wool: ['sheep'], ghast_tear: ['ghast'], magma_cream: ['magma_cube'] }
const SMELT = { iron_ingot: ['raw_iron', 'iron_ore'], gold_ingot: ['raw_gold', 'gold_ore'], copper_ingot: ['raw_copper'], glass: ['sand'], stone: ['cobblestone'], smooth_stone: ['stone'], cooked_beef: ['beef'], cooked_porkchop: ['porkchop'], cooked_chicken: ['chicken'], cooked_mutton: ['mutton'], cooked_rabbit: ['rabbit'], baked_potato: ['potato'], charcoal: ['#log'], brick: ['clay_ball'], netherite_scrap: ['ancient_debris'] }
const DROP = { cobblestone: ['stone', 'cobblestone'], cobbled_deepslate: ['deepslate'], dirt: ['dirt', 'grass_block', 'grass'], sand: ['sand'], gravel: ['gravel'], flint: ['gravel'], clay_ball: ['clay'], quartz: ['nether_quartz_ore', 'quartz_ore'], obsidian: ['obsidian'], sugar_cane: ['sugar_cane', 'reeds'], reeds: ['reeds'], cactus: ['cactus'], pumpkin: ['pumpkin'], melon_slice: ['melon', 'melon_block'], wheat: ['wheat'], wheat_seeds: ['short_grass', 'grass', 'tall_grass', 'tallgrass'], carrot: ['carrots'], potato: ['potatoes'], bamboo: ['bamboo'], kelp: ['kelp_plant', 'kelp'], snowball: ['snow'], netherrack: ['netherrack'], ancient_debris: ['ancient_debris'], oak_sapling: ['oak_leaves'], apple: ['oak_leaves', 'dark_oak_leaves'] }
const RIPE = { wheat: 7, carrots: 7, potatoes: 7, beetroots: 3, nether_wart: 3 }
const NEEDTOOL = { obsidian: 4, ancient_debris: 4 }
const isLog = n => /^(?!stripped).*(_log|_stem)$|^log2?$/.test(n)
class Skills {
  constructor(a) { this.a = a; this.bot = a.bot; this.reg = a.bot.registry; this.depth = 0; this.empty = new Map() }
  F(k, v) { const { Failed } = require('./agent'); return new Failed(this.a.t(k, v)) }
  count(n) { return this.bot.inventory.items().filter(i => typeof n === 'string' ? i.name === n : n(i.name)).reduce((s, i) => s + i.count, 0) }
  id(n) { return this.reg.itemsByName[n]?.id }
  nice(n) { return this.reg.itemsByName[n]?.displayName || n }
  item(t) { const i = lex.item(this.reg, t); if (!i) throw this.F('noItem', { x: t }); return i }
  player(n) { if (!n) { this.a.askedName = true; throw this.F('whoAreYou') }; const e = Object.values(this.bot.players).find(p => p.username?.toLowerCase() === n.toLowerCase())?.entity; if (!e) throw this.F('noPlayer', { x: n }); return e }

  async run({ name, args: g }) {
    const a = this.a; const n = d => lex.count(g.n, d)
    switch (name) {
      case 'gather': { const i = this.item(g.item); const k = n(this.dflt(i)); await this.prepare(k); await this.obtain(i, this.count(i) + k); return a.t('done', { x: `${k} ${this.nice(i)}` }) }
      case 'craft': { const i = this.item(g.item); const k = n(1); await this.obtain(i, this.count(i) + k); return a.t('done', { x: `${k} ${this.nice(i)}` }) }
      case 'smelt': { const i = this.item(g.item); const out = Object.keys(SMELT).find(o => SMELT[o].includes(i) || (o === i)) || (i === 'iron_ore' ? 'iron_ingot' : null); if (!out || !this.id(out)) throw this.F('noWay', { x: g.item }); const k = n(8); await this.smelt(out, k); return a.t('done', { x: `${k} ${this.nice(out)}` }) }
      case 'farm': return a.farms.build(g.type)
      case 'schematic': return a.farms.schematic(g.file)
      case 'attack': return this.hunt(g.mob, n(1))
      case 'pvp': return this.pvp(g.player)
      case 'follow': return this.follow(g.player, false)
      case 'protect': return this.follow(g.player, true)
      case 'come': { const p = this.player(a.task.args?.player || a.owner).position; await a.near(p, 2); return }
      case 'goto': await a.goto(new goals.GoalNear(+g.x, +g.y, +g.z, 1), 600000); return a.t('done', { x: `${g.x} ${g.y} ${g.z}` })
      case 'give': { const i = this.item(g.item); const k = n(this.count(i) || 1); await this.obtain(i, k); const p = this.player(g.player); await a.near(p.position, 2); await a.act(async b => { await b.lookAt(p.position.offset(0, 1.4, 0), true); await b.toss(this.id(i), null, k) }); return a.t('done', { x: `${k} ${this.nice(i)}` }) }
      case 'eat': { if (!a.survive.food(true)) { await this.food(3) } await a.act(() => a.survive.eat(true)); return }
      case 'sleep': return this.sleepNight()
      case 'equip': await a.act(() => a.combat.ready()); return a.t('done', { x: 'equip' })
      case 'gear': await this.gear(); return a.t('done', { x: 'gear' })
      case 'flee': await a.survive.retreat(() => a.paused || !a.task || a.task.cancelled); return
      case 'deposit': return this.deposit()
      case 'home': if (!a.home) throw this.F('noHome'); await a.near(new Vec3(a.home.x, a.home.y, a.home.z), 1).then(() => {}); return a.t('done', { x: 'home' })
      case 'harvest': return this.harvest()
      case 'fish': return this.fish()
      case 'explore': for (let i = 0; i < 5; i++) await this.wander(60); return a.t('done', { x: 'explore' })
      case 'recover': return this.recover()
      default: throw this.F('noWay', { x: name })
    }
  }
  dflt(i) { return this.reg.itemsByName[i].stackSize === 1 ? 1 : /diamond|emerald|netherite|apple|pearl/.test(i) ? 3 : 16 }

  // ---- information ----
  recipes(name) { return (this.reg.recipes[this.id(name)] || []).map(r => { const need = {}; const add = x => { if (x == null || x === -1) return; const id = Array.isArray(x) ? x[0] : typeof x === 'object' ? x.id : x; if (id == null || id < 0) return; const nm = this.reg.items[id]?.name; if (nm) need[nm] = (need[nm] || 0) + 1 }; if (r.inShape) r.inShape.flat().forEach(add); else (r.ingredients || []).forEach(add); const w = r.inShape ? Math.max(...r.inShape.map(x => x.length)) : 0; return { need, makes: r.result?.count || 1, table: r.inShape ? r.inShape.length > 2 || w > 2 : (r.ingredients || []).length > 4 } }).filter(r => Object.keys(r.need).length) }
  recipeText(name) { const sm = SMELT[name]?.find(x => this.id(x) != null); if (sm) return `${this.nice(sm)} -> ${this.nice(name)}`; const r = this.recipes(name)[0]; if (r) return Object.entries(r.need).map(([k, n]) => `${n}x ${this.nice(k)}`).join(' + ') + ` = ${r.makes}x ${this.nice(name)}`; if (SMELT[name]) return `${this.nice(SMELT[name][0].replace('#', 'oak_'))} -> ${this.nice(name)}`; return this.whereText(name) }
  whereText(name) { const raw = this.oreItem(name); if (raw) return `${ORE[raw]?.[0] || raw} ore, Y ${this.oreY(raw)}`; if (MOB[name]) return MOB[name].join(', '); if (DROP[name]) return DROP[name].filter(b => this.reg.blocksByName[b]).join(', '); if (isLog(name)) return 'trees'; if (this.recipes(name)[0]) return this.recipeText(name); return this.a.t('noWay', { x: this.nice(name) }) }
  oreItem(n) { const s = SMELT[n]?.find(x => this.id(x) != null); const x = s || n; return ORE[x] || OLDY[x] ? x : null }
  oreY(raw) { return this.deep() ? ORE[raw]?.[2] ?? 11 : OLDY[raw] ?? 11 }
  deep() { return (this.bot.game.minY ?? 0) < 0 }

  // ---- planner: get `total` of an item in the inventory, whatever that takes ----
  async obtain(name, total) {
    if (this.count(name) >= total) return
    if (++this.depth > 14) { this.depth = 0; throw this.F('noWay', { x: this.nice(name) }) }
    try {
      const miss = total - this.count(name); this.a.taskText = `${miss} ${this.nice(name)}`; this.a.emit('task', this.a.taskText)
      if (await this.fromChests(name, miss) && this.count(name) >= total) return
      if (isLog(name)) return await this.mineBlocks(b => b === name, b => b === name, total, name)
      if (ORE[name]) { const o = ORE[name][0]; return await this.mineBlocks(b => b === o + '_ore' || b === 'deepslate_' + o + '_ore' || b === 'lit_' + o + '_ore', b => b === name, total, name) }
      if (/_ore$/.test(name)) return await this.mineBlocks(b => b === name, b => b === name, total, name)
      if (SMELT[name] && !(name === 'stone' && this.id('raw_iron') == null && false)) return await this.smelt(name, miss)
      if (DROP[name]) return await this.mineBlocks(b => DROP[name].includes(b), b => b === name, total, name)
      const R = this.recipes(name)
      if (R.length && !(MOB[name] && name !== 'leather' && !/wool/.test(name))) return await this.craft(name, total, R)
      if (MOB[name]) return await this.huntFor(name, total)
      if (name === 'water_bucket' || name === 'lava_bucket') return await this.bucket(name, total)
      const same = this.reg.blocksByName[name]; if (same && same.diggable && same.hardness >= 0) return await this.mineBlocks(b => b === name, b => b === name, total, name)
      throw this.F('noWay', { x: this.nice(name) })
    } finally { this.depth = Math.max(0, this.depth - 1) }
  }
  wood() { // which wood to use: what I hold, else the closest tree
    const inv = {}; for (const i of this.bot.inventory.items()) { const m = i.name.match(/^(\w+?)_(planks|log|stem)$/); if (m) inv[m[1]] = (inv[m[1]] || 0) + i.count * (m[2] === 'planks' ? 1 : 4) }
    const b = Object.entries(inv).sort((x, y) => y[1] - x[1])[0]; if (b) return b[0]; const l = this.bot.findBlock({ matching: k => isLog(k.name), maxDistance: 96 }); return l ? l.name.replace(/_(log|stem)$/, '') : 'oak'
  }
  score(r, wood) { let s = 0; for (const k in r.need) { const have = Math.min(this.count(k), r.need[k]); const m = r.need[k] - have; if (!m) continue; const w = k.match(/^(\w+?)_(planks|log|stem|wood|hyphae|slab)$/); if (/^stripped/.test(k)) s += 80; s += m * (w ? (w[1] === wood ? (w[2] === 'planks' ? 1 : w[2] === 'log' || w[2] === 'stem' ? 2 : 50) : 60) : k === 'stick' ? 1 : k === 'cobblestone' || k === 'dirt' || k === 'planks' || k === 'log' ? 1.5 : /coal/.test(k) ? 3 : k === 'charcoal' ? 4 : /iron_ingot/.test(k) ? 8 : /_block$/.test(k) ? 90 : /nugget/.test(k) ? 40 : /blackstone|deepslate/.test(k) ? 12 : 10) } return s }
  async craft(name, total, R) {
    while (this.count(name) < total) {
      const wood = this.wood(); const r = R.slice().sort((x, y) => this.score(x, wood) - this.score(y, wood))[0]; const runs = Math.ceil((total - this.count(name)) / r.makes); const batch = Math.min(runs, 16)
      for (const k in r.need) if (this.count(k) < r.need[k] * batch) await this.obtain(k, r.need[k] * batch)
      if (Object.keys(r.need).some(k => this.count(k) < r.need[k])) continue // an ingredient was consumed by a tool on the way
      let table = null; if (r.table) table = await this.station('crafting_table'); for (const k in r.need) if (this.count(k) < r.need[k]) await this.obtain(k, r.need[k])
      const before = this.count(name)
      await this.a.act(async b => { const list = b.recipesFor(this.id(name), null, 1, table); if (!list.length) throw new Error('recipe ' + name); const pick = list.find(x => x.delta.filter(d => d.count < 0).every(d => r.need[this.reg.items[d.id]?.name])) || list[0]; let k = batch; for (const d of pick.delta) if (d.count < 0) k = Math.min(k, Math.floor(b.inventory.count(d.id, d.metadata) / -d.count)); await b.craft(pick, Math.max(1, k), table); await sleep(150) })
      if (this.count(name) <= before) { await sleep(500); if (this.count(name) <= before) throw new Error('craft ' + name) }
    }
  }
  /** Find or place a crafting table / furnace and stand next to it. */
  async station(name) {
    const a = this.a; const f = d => this.bot.findBlock({ matching: b => b.name === name || (name === 'furnace' && b.name === 'lit_furnace'), maxDistance: d }); let b = f(24)
    if (b) { try { await a.goto(new goals.GoalGetToBlock(b.position.x, b.position.y, b.position.z), 20000); return this.bot.blockAt(b.position) } catch (e) { a.check() } }
    if (!this.count(name)) await this.obtain(name, 1); b = f(4); if (b) return b
    await this.placeNear(name); b = f(6); if (!b) throw new Error('place ' + name); return b
  }
  async placeNear(name) {
    for (let t = 0; t < 4; t++) {
      const o = this.bot.entity.position.floored()
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1]]) for (const y of [0, 1, -1]) { const p = o.offset(x, y, z); const c = this.bot.blockAt(p); const g = this.bot.blockAt(p.offset(0, -1, 0)); if (c && /^(air|cave_air|short_grass|grass|tall_grass|tallgrass|snow)$/.test(c.name) && c.boundingBox === 'empty' && g?.boundingBox === 'block' && !/table|furnace|chest/.test(g.name)) { try { await this.place(p, name); return p } catch (e) { this.a.check() } } }
      const w = this.bot.blockAt(o.offset(1, 0, 0)); if (w && w.boundingBox === 'block') await this.dig(w).catch(() => this.a.check()); else await this.wander(6)
    }
    throw new Error('no space for ' + name)
  }
  /** Place `name` so that it ends up in block state `st` (facing, half, type, axis, delay, mode...). Checks the result and retries. */
  async placeState(p, name, st = {}, block = name) {
    const DIR = { down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }; const OPP = { down: 'up', up: 'down', north: 'south', south: 'north', west: 'east', east: 'west' }; const YAW = { north: 0, west: Math.PI / 2, south: Math.PI, east: -Math.PI / 2 }
    const f = st.facing; const byLook = /^(observer|.*stairs|.*door|.*fence_gate|.*bed)$/.test(block) && !/trapdoor/.test(block) ? f : f && !/hopper|torch|button|lever|ladder|sign/.test(block) ? OPP[f] : null; const keys = ['facing', 'type', 'half', 'axis', 'face'].filter(k => st[k] != null && !(k === 'type' && /chest/.test(block)))
    const right = () => { const c = this.bot.blockAt(p); if (c?.name !== block) return false; const q = c.getProperties(); return keys.every(k => String(q[k]) === String(st[k])) }; if (right()) return this.tune(p, block, st)
    for (let i = 0; i < 3; i++) {
      let prop = null
      await this.a.act(async b => {
        const c = b.blockAt(p); if (c?.name === block) { await this.dig(c); await this.collectDrops(p, 5).catch(() => this.a.check()) } else if (c && c.boundingBox === 'empty' && !/air|water|lava/.test(c.name)) await b.dig(c)
        const it = b.inventory.items().find(x => x.name === name); if (!it) throw new Error('missing ' + name); if (b.entity.position.distanceTo(p.offset(0.5, 0, 0.5)) > 3.8) await b.pathfinder.goto(new goals.GoalNear(p.x, p.y, p.z, 3)); const me = b.entity.position.floored(); if (me.equals(p) || me.offset(0, 1, 0).equals(p)) await b.pathfinder.goto(new goals.GoalInvert(new goals.GoalNear(p.x, p.y, p.z, 1)))
        let order = ['down', 'west', 'east', 'north', 'south', 'up']; if (/hopper/.test(block)) order = [f]; else if (/^(redstone_wire|repeater|comparator|lever|.*rail|.*carpet|.*pressure_plate|sugar_cane|bamboo)$/.test(block) && !(st.face && st.face !== 'floor')) order = ['down']; else if (/wall_torch|wall_sign|ladder|tripwire_hook/.test(block) || st.face === 'wall') order = [OPP[f]]; else if (st.half === 'top' || st.type === 'top') order = ['west', 'east', 'north', 'south', 'up']; else if (st.axis) order = { x: ['west', 'east'], y: ['down', 'up'], z: ['north', 'south'] }[st.axis]
        let d = order.find(k => { const n = b.blockAt(p.offset(...DIR[k])); return n && (n.boundingBox === 'block' || /hopper|chest/.test(n.name)) }); 
        if (!d) { // lean on a temporary block, removed afterwards
          for (const k of order) { const q = p.offset(...DIR[k]); const c = b.blockAt(q); if (k === 'up' || k === 'down' || !/air/.test(c?.name || '') || b.blockAt(q.offset(0, -1, 0))?.boundingBox !== 'block') continue; const m = b.inventory.items().find(x => /^(dirt|cobblestone|netherrack|stone)$/.test(x.name)); if (!m) break; await this.place(q, m.name); prop = q; d = k; break }
          if (!d) throw new Error('no support at ' + p); await b.equip(it, 'hand')
        }
        const n = b.blockAt(p.offset(...DIR[d])); const top = st.type === 'top' || st.half === 'top'; const v = DIR[d].map(x => -x)
        await b.equip(it, 'hand'); b.setControlState('sneak', true); try { await sleep(60); const at = n.position.offset(0.5 + v[0] / 2, 0.5 + v[1] / 2 + (v[1] ? 0 : top ? 0.3 : -0.3), 0.5 + v[2] / 2); if (/wall_torch|wall_sign|wall_banner/.test(block)) await b.look(YAW[OPP[f]], 0, true); else if (byLook) await b.look(YAW[byLook] ?? b.entity.yaw, byLook === 'down' ? -1.57 : byLook === 'up' ? 1.57 : 0, true); else await b.lookAt(at, true); await b.waitForTicks(3) // the server must know where the bot looks
          await b._genericPlace(n, new Vec3(...v), { forceLook: 'ignore', swingArm: 'right', delta: new Vec3(0.5 + v[0] / 2, v[1] ? (v[1] > 0 ? 1 : 0) : top ? 0.8 : 0.2, 0.5 + v[2] / 2) }); await sleep(150) } finally { b.setControlState('sneak', false) }
      }); for (let k = 0; k < 8 && !right(); k++) await sleep(80); if (prop) { const c = this.bot.blockAt(prop); if (c?.boundingBox === 'block') { await this.dig(c); await this.collectDrops(prop, 4).catch(() => this.a.check()) } } if (right()) return this.tune(p, block, st)
    }
    const c = this.bot.blockAt(p); throw new Error(`${block} at ${p} is not as planned: wanted ${JSON.stringify(st)}, found ${c?.name} ${JSON.stringify(c?.getProperties())}, me ${this.bot.entity.position}`)
  }
  async tune(p, block, st) { // settings changed by clicking
    const k = block === 'repeater' ? 'delay' : block === 'comparator' ? 'mode' : null; if (!k || st[k] == null) return; for (let i = 0; i < 4 && String(this.bot.blockAt(p)?.getProperties()[k]) !== String(st[k]); i++) { await this.a.act(b => b.activateBlock(b.blockAt(p))); await sleep(200) }
  }
  /** Place item `name` at p using any solid neighbour. */
  async place(p, name) {
    return this.a.act(async b => {
      const cur = b.blockAt(p); if (cur && cur.name === name) return; if (cur && cur.boundingBox === 'empty' && !/air|water|lava/.test(cur.name)) await b.dig(cur)
      const it = b.inventory.items().find(i => i.name === name); if (!it) throw new Error('missing ' + name)
      if (b.entity.position.distanceTo(p.offset(0.5, 0.5, 0.5)) > 4) await b.pathfinder.goto(new goals.GoalNear(p.x, p.y, p.z, 3)); const me = b.entity.position.floored(); if (me.equals(p) || me.offset(0, 1, 0).equals(p)) await b.pathfinder.goto(new goals.GoalInvert(new goals.GoalNear(p.x, p.y, p.z, 1)))
      for (const d of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) { const n = b.blockAt(p.offset(...d)); if (n?.boundingBox === 'block') { await b.equip(it, 'hand'); b.setControlState('sneak', true); try { await b.placeBlock(n, new Vec3(-d[0], -d[1], -d[2])) } finally { b.setControlState('sneak', false) } return } }
      throw new Error('no support at ' + p)
    })
  }

  // ---- mining ----
  tierOf(i) { const m = i.name.match(/^(\w+?)_(pickaxe|axe|shovel|hoe)$/); return m ? { wooden: 0, golden: 0, stone: 1, copper: 1, iron: 2, diamond: 3, netherite: 4 }[m[1]] ?? 0 : -1 }
  async toolFor(block) {
    const need = block.harvestTools; const ok = i => !need || need[i.type]; const left = i => i.maxDurability ? i.maxDurability - (i.durabilityUsed || 0) : 999
    const pickBest = () => { const L = this.bot.inventory.items().filter(i => /_(pickaxe|axe|shovel)$|shears/.test(i.name) && left(i) > 3 && ok(i)); return L.sort((x, y) => block.digTime(x.type, false, false, false, x.enchants || []) - block.digTime(y.type, false, false, false, y.enchants || []))[0] }
    let t = pickBest()
    if (!t && need && Object.keys(need).length) { const order = ['wooden_pickaxe', 'stone_pickaxe', 'iron_pickaxe', 'diamond_pickaxe', 'wooden_shovel', 'stone_shovel']; const c = order.find(n => this.id(n) != null && need[this.id(n)]); if (!c) throw this.F('noWay', { x: block.displayName }); if (c === 'stone_pickaxe' && this.count('wooden_pickaxe') + 0 === 0 && this.count('cobblestone') < 3) await this.obtain('wooden_pickaxe', 1); this.a.say(this.a.t('need', { x: this.nice(c) })); await this.obtain(c, this.count(c) + 1); t = pickBest() }
    if (t) await this.a.act(b => b.equip(t, 'hand')); return t
  }
  /** Never open a block that would let lava in, and never dig the floor away over a drop. */
  safe(b) { const p = b.position; const B = (x, y, z) => this.bot.blockAt(p.offset(x, y, z))?.name || ''; if (/^lava|flowing_lava/.test(b.name)) return false; for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) if (/lava/.test(B(...d))) return false; if (/water/.test(B(0, 1, 0))) return false; const me = this.bot.entity.position.floored(); if (me.x === p.x && me.z === p.z && p.y < me.y) { let air = 0; for (let k = 1; k <= 5; k++) { if (/air|lava/.test(B(0, -k, 0))) air++; else break } if (air > 3) return false } return true }
  async dig(block) { if (!this.safe(block)) throw new Error('unsafe'); await this.toolFor(block); await this.a.act(async b => { const c = b.blockAt(block.position); if (!c || c.type !== block.type) return; if (!b.canDigBlock(c)) await b.pathfinder.goto(new goals.GoalNear(c.position.x, c.position.y, c.position.z, 2)); await b.dig(c, true) }) }
  async collectDrops(p, r = 6) { const end = Date.now() + 6000; await sleep(250); while (Date.now() < end) { const e = this.a.survive.nearest(x => x.name === 'item' && x.position.distanceTo(p) < r); if (!e) return; try { await this.a.goto(new goals.GoalNear(e.position.x, e.position.y, e.position.z, 0), 5000) } catch { this.a.check(); return } await sleep(120) } }
  async mineBlocks(match, drop, total, name) {
    const ids = this.reg.blocksArray.filter(b => match(b.name)).map(b => b.id); if (!ids.length) throw this.F('noWay', { x: this.nice(name) }); const skip = new Set(); let dry = 0; const home = this.a.home; const t0 = Date.now()
    while (this.count(drop) < total) {
      this.a.check(); if (Date.now() - t0 > 60 * 60000) throw this.F('notFound', { x: this.nice(name) })
      if (this.bot.inventory.emptySlotCount() < 2) await this.makeRoom()
      const me = this.bot.entity.position; const list = this.bot.findBlocks({ matching: ids, maxDistance: 64, count: 64 }).filter(p => !skip.has(p.toString()) && !(home && /log|dirt|stone|sand/.test(name) && p.distanceTo(home) < 8)); let done = false
      list.sort((x, y) => (x.distanceTo(me) + Math.abs(x.y - me.y)) - (y.distanceTo(me) + Math.abs(y.y - me.y)))
      for (const p of list.slice(0, 12)) {
        const b = this.bot.blockAt(p); if (!b || !ids.includes(b.type)) continue; if (RIPE[b.name] && b.getProperties().age < RIPE[b.name]) continue; if (/sugar_cane|reeds|cactus|bamboo/.test(b.name) && this.bot.blockAt(p.offset(0, -1, 0))?.name !== b.name) continue
        if (!this.safe(b)) { skip.add(p.toString()); continue }
        await this.toolFor(b); const before = this.count(drop)
        try { await this.a.goto(b.boundingBox === 'empty' ? new goals.GoalNear(p.x, p.y, p.z, 2) : new goals.GoalLookAtBlock(p, this.bot.world, { reach: 4 }), 45000); const c = this.bot.blockAt(p); if (c && ids.includes(c.type)) await (b.hardness === 0 && /grass|fern|flower/.test(b.name) ? this.sweep(ids) : this.dig(c)); await this.collectDrops(p); dry = 0; done = true; if (this.count(drop) === before) skip.add(p.toString()); break } catch (e) { const { Cancelled, Failed } = require('./agent'); if (e instanceof Cancelled || e instanceof Failed) throw e; this.a.check(); skip.add(p.toString()) }
      }
      if (done) continue
      if (++dry > 14) throw this.F('notFound', { x: this.nice(name) })
      const raw = ORE[name] ? name : /_ore$/.test(name) ? name : null; if (raw) await this.branch(this.oreY(raw)); else if (/cobble|deepslate/.test(name)) await this.branch(Math.floor(me.y) - 4); else await this.wander(70)
    }
  }
  /** Clear every instantly breakable match in reach without walking between them. */
  async sweep(ids) { const e = this.bot.entity.position.offset(0, 1.6, 0); const L = this.bot.findBlocks({ matching: ids, maxDistance: 6, count: 40 }).filter(p => p.offset(0.5, 0.3, 0.5).distanceTo(e) < 4.4); for (const p of L) await this.a.act(async b => { const c = b.blockAt(p); if (c && ids.includes(c.type) && b.canDigBlock(c)) { await b.dig(c, true) } }, 1).catch(() => this.a.check()) }
  /** Staircase down/up to level y, then a 2-high tunnel. Blocks are checked before each step. */
  async branch(y) {
    if (!this.pick()) await this.obtain('wooden_pickaxe', 1); if (this.count(n => /torch/.test(n)) === 0 && this.count(n => /^(coal|charcoal)$/.test(n))) await this.obtain('torch', 8).catch(() => this.a.check())
    const D = [[1, 0], [0, 1], [-1, 0], [0, -1]]; let k = Math.floor(Math.random() * 4); let moved = 0; let fail = 0
    while (moved < 45 && fail < 8) {
      this.a.check(); const o = this.bot.entity.position.floored(); const dy = o.y > y + 1 ? -1 : o.y < y - 3 ? 1 : 0; const [dx, dz] = D[k % 4]; const to = o.offset(dx, dy, dz)
      const cells = dy < 0 ? [to.offset(0, 2, 0), to.offset(0, 1, 0), to] : dy > 0 ? [o.offset(0, 2, 0), to.offset(0, 1, 0), to] : [to.offset(0, 1, 0), to]; let ok = true
      const floor = this.bot.blockAt(to.offset(0, -1, 0)); if (!floor || floor.boundingBox !== 'block') ok = false
      for (const c of cells) { const b = this.bot.blockAt(c); if (!b || !this.safe(b) || /water|lava/.test(b.name) || (b.name !== 'air' && b.name !== 'cave_air' && !b.diggable)) ok = false }
      if (ok) { try { for (const c of cells) for (let g = 0; g < 6; g++) { const b = this.bot.blockAt(c); if (b.boundingBox !== 'block') break; await this.dig(b); await sleep(60) } await this.a.goto(new goals.GoalBlock(to.x, to.y, to.z), 6000); moved++; if (moved % 8 === 0) await this.torch() } catch (e) { const { Failed } = require('./agent'); if (e instanceof Failed) throw e; this.a.check(); ok = false } }
      if (!ok) { fail++; k++ }
      if (dy === 0 && moved % 6 === 0 && moved) return // rescan for ore
    }
    if (fail >= 8) await this.wander(25)
  }
  pick() { return this.bot.inventory.items().find(i => /_pickaxe$/.test(i.name)) }
  async torch() { if (!this.count('torch')) return; const p = this.bot.entity.position.floored(); if ((this.bot.blockAt(p)?.light ?? 15) < 7) { const b = this.bot.blockAt(p.offset(0, -1, 0)); await this.a.act(async x => { await x.equip(this.id('torch'), 'hand'); await x.placeBlock(b, new Vec3(0, 1, 0)) }, 1).catch(() => this.a.check()) } }
  async makeRoom() { const junk = /^(dirt|gravel|andesite|diorite|granite|tuff|rotten_flesh|cobbled_deepslate|netherrack|seeds|wheat_seeds|sand)$/; for (const i of this.bot.inventory.items()) if (junk.test(i.name) && this.count(i.name) > 64) { await this.a.act(b => b.tossStack(i)); return } const c = this.bot.findBlock({ matching: b => b.name === 'chest', maxDistance: 32 }); if (c) await this.deposit(true) }
  async wander(d) { const p = this.bot.entity.position; for (let i = 0; i < 4; i++) { this.dir = (this.dir ?? Math.random() * 6.28) + (Math.random() - 0.5) * (i ? 3 : 0.8); try { await this.a.goto(new goals.GoalNearXZ(p.x + Math.cos(this.dir) * d, p.z + Math.sin(this.dir) * d, 5), 45000); return } catch (e) { this.a.check(); if (this.bot.entity.position.distanceTo(p) > d / 3) return } } }

  // ---- furnace, buckets, chests ----
  async smelt(out, n) {
    const src = SMELT[out].map(s => s === '#log' ? this.wood() + '_log' : s).filter(s => this.id(s) != null); const raw = src.find(s => this.count(s) >= n) || src[0]; if (!raw) throw this.F('noWay', { x: this.nice(out) }); const goal = this.count(out) + n
    while (this.count(out) < goal) {
      const k = Math.min(64, goal - this.count(out)); if (this.count(raw) < k) await this.obtain(raw, k); const F = [['coal', 8], ['charcoal', 8]]; let fuel = F.find(([f, v]) => this.count(f) * v >= k); let logs = null
      if (!fuel) { logs = this.bot.inventory.items().find(i => (isLog(i.name) || /planks$/.test(i.name)) && i.name !== raw && i.count * 1.5 >= k); if (!logs) { const w = this.wood(); const l = this.id(w + '_log') != null ? w + '_log' : 'log'; await this.obtain(l, this.count(l) + Math.ceil(k / 1.5)); logs = { name: l } } fuel = [logs.name, 1.5] }
      const fb = await this.station('furnace'); const st = this.count(out)
      await this.a.act(async b => {
        const f = await b.openFurnace(fb); try { if (f.outputItem()) await f.takeOutput(); if (!f.inputItem()) { const have = this.countWin(f, raw); await f.putInput(this.id(raw), null, Math.min(k, have)) } if (!f.fuelItem()) await f.putFuel(this.id(fuel[0]), null, Math.min(this.countWin(f, fuel[0]), Math.ceil(k / fuel[1])))
          const t0 = Date.now(); while (Date.now() - t0 < 11000 * k + 5000) { await sleep(500); if (this.a.paused || this.a.emergency) throw new Error('interrupted'); this.a.check(); if (!f.inputItem() && f.outputItem()) break; if (!f.inputItem() && !f.outputItem() && Date.now() - t0 > 3000) break } if (f.outputItem()) await f.takeOutput() } finally { f.close() } await sleep(200)
      }); if (this.count(out) <= st) throw new Error('smelt ' + out)
    }
  }
  countWin(w, n) { return w.slots.slice(w.inventoryStart).filter(i => i?.name === n).reduce((s, i) => s + i.count, 0) }
  async bucket(name, total) { const liq = name.split('_')[0]; await this.obtain('bucket', Math.max(1, total - this.count(name))); while (this.count(name) < total) { const w = this.bot.findBlock({ matching: b => b.name === liq && (b.metadata === 0 || b.getProperties().level === 0), maxDistance: 64, useExtraInfo: b => /air/.test(this.bot.blockAt(b.position.offset(0, 1, 0))?.name || '') }); if (!w) { if (liq === 'lava') throw this.F('notFound', { x: name }); await this.wander(60); continue } await this.a.near(w.position, 2); await this.a.act(async b => { await b.equip(this.id('bucket'), 'hand'); await b.lookAt(w.position.offset(0.5, 0.9, 0.5), true); b.activateItem(); await sleep(400) }) } }
  chests() { return this.bot.findBlocks({ matching: b => /^(chest|barrel)$/.test(b.name), maxDistance: 24, count: 8 }) }
  /** Only chests within the home area count as ours. */
  async fromChests(name, n) { const h = this.a.home; if (!h || this.bot.entity.position.distanceTo(h) > 48) return false; const key = name + Math.floor(Date.now() / 120000); if (this.empty.has(key)) return false; for (const p of this.chests().filter(p => p.distanceTo(h) < 16)) { try { await this.a.near(p, 2); await this.a.act(async b => { const c = await b.openContainer(b.blockAt(p)); try { const it = c.containerItems().filter(i => i.name === name).reduce((s, i) => s + i.count, 0); if (it) await c.withdraw(this.id(name), null, Math.min(n, it)) } finally { c.close() } }, 1) } catch { this.a.check() } } this.empty.set(key, 1); return true }
  async deposit(quiet) { const ps = this.chests(); if (!ps.length) { if (quiet) return; await this.obtain('chest', 1); const p = await this.placeNear('chest'); ps.push(p) } const keep = /_(sword|pickaxe|axe|shovel|helmet|chestplate|leggings|boots|hoe)$|shield|^bow$|arrow|torch|bucket|totem|golden_apple|crafting_table/; for (const p of ps) { await this.a.near(p, 2); let full = false; await this.a.act(async b => { const c = await b.openContainer(b.blockAt(p)); try { for (const i of c.items()) { if (keep.test(i.name) || (this.reg.foodsByName[i.name] && !quiet && i.count <= 32)) continue; try { await c.deposit(i.type, i.metadata, i.count) } catch { full = true; break } } } finally { c.close() } }); if (!full) break } return quiet ? undefined : this.a.t('done', { x: 'chest' }) }

  // ---- creatures and players ----
  async huntFor(item, total) { const m = MOB[item]; let dry = 0; while (this.count(item) < total) { this.a.check(); await this.prepare(1); const e = this.a.survive.nearest(x => m.includes(x.name) && x.position.distanceTo(this.bot.entity.position) < 48 && !this.isBaby(x)); if (!e) { if (++dry > 10) throw this.F('notFound', { x: m[0] }); await this.wander(60); continue } dry = 0; await this.kill(e) } }
  isBaby(e) { return Object.values(e.metadata || {}).length && e.metadata[this.reg.isNewerOrEqualTo?.('1.17') ? 16 : 15] === true && /cow|pig|sheep|chicken|rabbit/.test(e.name) }
  async kill(e) { if (HOSTILE.test(e.name) || e.name === 'enderman' || e.type === 'player') { const r = await this.a.act(() => this.a.combat.fight(e)); if (r === 'retreat') { await this.a.survive.take('retreat', c => this.a.survive.retreat(c)) } const p = e.position.clone(); if (r === 'won') await this.collectDrops(p, 8).catch(() => this.a.check()); return r }
    const w = this.a.combat.weapon(); if (w) await this.a.act(b => b.equip(w, 'hand')); for (let i = 0; i < 25 && e.isValid; i++) { try { await this.a.goto(new goals.GoalNear(e.position.x, e.position.y, e.position.z, 2), 12000) } catch { this.a.check(); break } if (!e.isValid) break; await this.a.act(async b => { await b.lookAt(e.position.offset(0, 0.6, 0), true); b.attack(e) }); await sleep(620) } await this.collectDrops(e.position, 8).catch(() => this.a.check()); return 'won' }
  async hunt(text, n) { const id = lex.mob(this.reg, text); if (!id) throw this.F('noMob', { x: text }); let k = 0; let dry = 0; while (k < n) { await this.prepare(1); const e = this.a.survive.nearest(x => x.name === id && x.position.distanceTo(this.bot.entity.position) < 48); if (!e) { if (++dry > 8) throw this.F('notFound', { x: text }); await this.wander(50); continue } dry = 0; if (await this.kill(e) === 'won') k++ } return this.a.t('done', { x: `${k} ${text}` }) }
  async pvp(name) { const e = this.player(name); await this.a.act(() => this.a.combat.ready()); while (true) { const r = await this.a.act(() => this.a.combat.fight(e, { minHp: 5, ms: 600000 }), 1); if (r === 'retreat') { await this.a.survive.take('retreat', c => this.a.survive.retreat(c)); if (e.isValid && this.bot.health >= 14) continue; return this.a.t('retreat') } return this.a.t(r === 'won' ? 'won' : 'lost', { x: name }) } }
  async follow(name, guard) { this.player(name); while (true) { await this.a.clear(); const e = this.bot.players[Object.keys(this.bot.players).find(k => k.toLowerCase() === name.toLowerCase())]?.entity; if (e) { if (guard) { const t = this.a.survive.nearest(x => HOSTILE.test(x.name || '') && x.name !== 'creeper' && x.position.distanceTo(e.position) < 10); if (t && this.bot.health > 8) { await this.a.act(() => this.a.combat.fight(t, { ms: 20000 }), 1).catch(() => this.a.check()); continue } } if (!this.bot.pathfinder.goal && e.position.distanceTo(this.bot.entity.position) > 3) this.bot.pathfinder.setGoal(new goals.GoalFollow(e, 2), true) } await sleep(250) } }

  // ---- upkeep ----
  /** Do not start long work hungry, hurt or unarmed. */
  async prepare(size) { const b = this.bot; if (this.prep) return; this.prep = true; try { await this.a.act(() => this.a.combat.ready()); if (size > 8 && !this.a.combat.weapon()) await this.obtain('wooden_sword', 1); if (b.food < 10 && !this.a.survive.food()) await this.food(3); while (b.health < 10 && b.food >= 18) { await this.a.clear(); await sleep(500) } } finally { this.prep = false } }
  async food(n) { const a = this.a.survive.nearest(x => /^(cow|pig|sheep|chicken|rabbit)$/.test(x.name) && x.position.distanceTo(this.bot.entity.position) < 48); const raw = { cow: 'beef', pig: 'porkchop', sheep: 'mutton', chicken: 'chicken', rabbit: 'rabbit' }; if (a && this.id(raw[a.name]) != null) { const r = raw[a.name]; await this.huntFor(r, n); if (this.id('cooked_' + r)) await this.smelt('cooked_' + r, this.count(r)).catch(() => this.a.check()); return } if (this.bot.findBlock({ matching: b => b.name === 'wheat' && b.metadata === 7, maxDistance: 48 })) return this.obtain('bread', n); await this.wander(60); const c = this.a.survive.nearest(x => raw[x.name]); if (c) return this.food(n); throw this.F('noFood') }
  async gear() { for (const [i, n] of [['stone_sword', 1], ['stone_pickaxe', 1]]) await this.obtain(i, n); await this.food(5).catch(() => this.a.check()); const wear = i => this.bot.inventory.slots.slice(5, 9).some(s => s && s.name.endsWith(i.split('_')[1]) && /iron|diamond|netherite/.test(s.name)); for (const i of ['shield', 'iron_sword', 'iron_chestplate', 'iron_leggings', 'iron_helmet', 'iron_boots', 'iron_pickaxe']) { if (this.id(i) == null || wear(i) || (i === 'shield' && this.bot.inventory.slots[45]?.name === 'shield')) continue; await this.obtain(i, 1); await this.a.act(() => this.a.combat.ready()) } }
  async sleepNight() { const night = this.bot.time.timeOfDay >= 12542 && this.bot.time.timeOfDay <= 23459; if (!night && !this.bot.isRaining) throw this.F('notNight'); let b = this.bot.findBlock({ matching: k => this.bot.isABed(k), maxDistance: 48 }); if (!b) { const bed = this.bot.inventory.items().find(i => /bed$/.test(i.name)); if (!bed) throw this.F('noBed'); const p = await this.placeNear(bed.name); b = this.bot.blockAt(p) } await this.a.near(b.position, 2); await this.a.act(x => x.sleep(b)) }
  async harvest() { let k = 0; const crop = { wheat: 'wheat_seeds', carrots: 'carrot', potatoes: 'potato', beetroots: 'beetroot_seeds' }; while (true) { const b = this.bot.findBlock({ matching: x => !!crop[x.name], maxDistance: 48, useExtraInfo: x => (x.getProperties().age ?? x.metadata) >= RIPE[x.name] }); if (!b) break; await this.a.near(b.position, 2); await this.a.act(x => x.dig(b)); await this.collectDrops(b.position, 3); const s = this.bot.inventory.items().find(i => i.name === crop[b.name]); if (s) await this.a.act(async x => { await x.equip(s, 'hand'); await x.placeBlock(x.blockAt(b.position.offset(0, -1, 0)), new Vec3(0, 1, 0)) }, 1).catch(() => this.a.check()); k++ } return this.a.t('harvested', { x: k }) }
  async fish() { await this.obtain('fishing_rod', 1); const w = this.bot.findBlock({ matching: b => b.name === 'water', maxDistance: 48, useExtraInfo: b => /air/.test(this.bot.blockAt(b.position.offset(0, 1, 0))?.name || '') }); if (!w) throw this.F('noWater'); await this.a.near(w.position, 3); let k = 0; for (; k < 16; k++) await this.a.act(async b => { await b.equip(this.id('fishing_rod'), 'hand'); await b.lookAt(w.position.offset(0.5, 1, 0.5), true); await b.fish() }); return this.a.t('caught', { x: k }) }
  async recover() { const p = this.a.lastDeath; for (let i = 0; i < 50 && (!this.bot.health || this.bot.health <= 0); i++) await sleep(200); await sleep(1500); if (!p || this.bot.entity.position.distanceTo(p) > 400) return; await this.a.near(p, 2); await this.collectDrops(p, 12); await this.a.act(() => this.a.combat.ready()); return this.a.t('back') }
}
module.exports = { Skills, SMELT, MOB, DROP, ORE }
