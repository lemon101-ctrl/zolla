'use strict'
const { EventEmitter } = require('events'); const path = require('path'); const { Worker } = require('worker_threads')
const mineflayer = require('mineflayer'); const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')
const { Bridge, NEWER, NATIVE } = require('./bridge'); const lex = require('./lexicon'); const { Policy } = require('./policy'); const { T } = require('./text')
const MODEL = path.join(__dirname, '..', 'model')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
class Cancelled extends Error { constructor() { super('cancelled') } }
class Failed extends Error {} // user-facing message, not retried

/**
 * Priority order, highest first: user control > survival reflexes > current task.
 * Every world action a task performs goes through `act`, which waits while something above it is active
 * and retries when it was interrupted.
 */
class Agent extends EventEmitter {
  constructor(opts = {}) {
    super(); this.lang = opts.lang || 'it'; this.data = opts.dataDir || null; this.paused = false; this.emergency = null; this.epoch = 0; this.task = null; this.queue = []; this.home = null; this.style = 'auto'; this.guard = null; this.owner = opts.owner || null; this.taskText = ''
    this.policy = new Policy(path.join(MODEL, 'pvp.bin')); this.pending = new Map(); this.seq = 0
    this.worker = new Worker(path.join(__dirname, 'lm.js'), { workerData: { file: path.join(MODEL, 'lm.bin') } })
    this.worker.on('message', m => { const p = this.pending.get(m.id); this.pending.delete(m.id); m.err ? p.no(new Error(m.err)) : p.ok(m.res) }); this.worker.on('error', e => this.log('model: ' + e.message)); this.worker.unref()
  }
  think(text) { return new Promise((ok, no) => { const id = ++this.seq; this.pending.set(id, { ok, no }); this.worker.postMessage({ id, text }) }) }
  t(k, v) { return T(this.lang, k, v) }
  log(m) { this.emit('log', String(m)) }
  say(m) { if (m) { this.emit('say', String(m)); this.relay?.say(String(m)) } }

  /** Open the door for the original client. The bot rejoins when the client arrives, so it sees the session from the start. */
  watch() { const b = this.bot; if (!b?.entity) throw new Error(this.t('offline')); this.relay ||= new (require('./relay').Relay)(this); const o = this.opts; const port = this.relay.start(b.version, { uuid: b.player?.uuid || b._client.uuid, username: b.username }, () => { const keep = this.queue.slice(); const cur = this.task && { name: this.task.name, args: this.task.args }; const nb = this.join({ ...o, version: b.version }); nb.once('spawn', () => { if (cur) setTimeout(() => this.enqueue([cur, ...keep]), 3000) }); return nb }); this.emit('relay', 'waiting'); return { port, version: b.version } }

  /** Finds out where to go and in which version, starts the translator for servers newer than the bot's library, then joins. */
  async connect(o) {
    this.disconnect(); this.bridge?.stop(); const me = this.joining = {}; this.emit('status', { state: 'connecting' })
    try { const r = await this.route(o); if (me === this.joining) return this.join(r) } catch (e) { if (me !== this.joining) return; this.bridge?.stop(); const why = e.code === 'NOJAVA' ? this.t('noJava') : e.message; this.log('connect: ' + (e.stack || e)); this.emit('status', { state: 'off', why }) }
  }
  async route(o) {
    const off = (o.auth || (process.env.ZOLLA_TEST_OFFLINE ? 'offline' : 'microsoft')) === 'offline'; const { Authflow, Titles } = require('prismarine-auth'); const mc = require('minecraft-protocol')
    const flow = () => (this.flow = new Authflow(o.username, o.profilesFolder, { authTitle: Titles.MinecraftNintendoSwitch, deviceType: 'Nintendo', flow: 'live' }, d => this.emit('msa', { code: d.user_code, url: d.verification_uri })))
    let { host = 'localhost', port, version } = o; let f
    if (o.realm) {
      f = flow(); const rs = await require('prismarine-realms').RealmAPI.from(f, 'java').getRealms(); this.emit('realms', rs.map(r => r.name)); const q = lex.norm(o.realm); const r = rs.find(r => lex.norm(r.name) === q) || rs.find(r => lex.norm(r.name).includes(q)); if (!r) throw new Error(this.t('noRealm', { list: rs.map(r => r.name).join(', ') }))
      ;({ host, port } = await r.getAddress())
    }
    let newer = NEWER.includes(version)
    if (!version) { const limit = require('minecraft-data')(NATIVE).version.version; const p = await mc.ping({ host, port, version: NATIVE, closeTimeout: 10000 }).catch(e => { this.log('ping: ' + e.message); return null }); const n = p?.version?.protocol; this.log(`server version: ${p?.version?.name} (${n})`); newer = n ? n > limit && n < 1 << 30 : !!o.realm } // Realms always run the latest release
    if (!newer) return { ...o, realm: undefined, host, port, version }
    this.say(this.t('bridge')); let who = null; if (!off) { const t = await (f || flow()).getMinecraftJavaToken({ fetchProfile: true }); if (!t.profile?.id) throw new Error(this.t('noProfile')); who = { profile: t.profile, token: t.token } }
    this.bridge ||= new Bridge(this.data || path.join(require('os').tmpdir(), 'zolla-viaproxy'), m => this.log(m), (k, v) => this.say(this.t('bridge_' + k, v)))
    const lp = await this.bridge.start(host, port, version, who); return { ...o, realm: undefined, host: '127.0.0.1', port: lp, version: NATIVE, auth: 'offline', username: who ? who.profile.name : o.username }
  }
  join(o) {
    this.opts = o; this.disconnect()
    const opt = { host: o.host || 'localhost', port: o.port || undefined, username: o.username, auth: o.auth || (process.env.ZOLLA_TEST_OFFLINE ? 'offline' : 'microsoft'), version: o.version || false, profilesFolder: o.profilesFolder, onMsaCode: d => this.emit('msa', { code: d.user_code, url: d.verification_uri }), checkTimeoutInterval: 60000, hideErrors: true }
    const bot = this.bot = mineflayer.createBot(opt); bot.loadPlugin(pathfinder); bot.setMaxListeners(100)
    const mine = f => (...a) => { if (this.bot === bot) f(...a) }
    bot.once('spawn', mine(() => this.onReady())); bot.on('kicked', mine(r => this.emit('status', { state: 'off', why: textOf(r) }))); bot.on('error', mine(e => this.emit('status', { state: 'off', why: e.message }))); bot.on('end', mine(r => { this.stopAll(); clearInterval(this.reflexTimer); this.emit('status', { state: 'off', why: r }) }))
    return bot
  }
  disconnect() { if (this.bot) { const b = this.bot; this.stopAll(); clearInterval(this.reflexTimer); this.bot = null; try { b.quit() } catch {} } }
  onReady() {
    const bot = this.bot; const m = this.moves = new Movements(bot)
    m.allow1by1towers = true; m.maxDropDown = 3; m.dontCreateFlow = true; m.dontMineUnderFallingBlock = true; m.allowParkour = true; m.canDig = true; m.digCost = 2; m.placeCost = 2
    // Travelling never breaks what a player probably built.
    for (const b of bot.registry.blocksArray) if (/planks|bricks?$|glass|chest|barrel|door|bed$|furnace|table|fence|wool|concrete|terracotta|shulker|sign|lantern|torch|rail|hopper|piston|anvil|bookshelf|beacon|farmland|wheat|carrots|potatoes|spawner/.test(b.name)) m.blocksCantBreak.add(b.id)
    for (const b of bot.registry.blocksArray) if (/^(lava|fire|soul_fire|cactus|magma_block|sweet_berry_bush|wither_rose|powder_snow|campfire|soul_campfire|cobweb|web)$/.test(b.name)) m.blocksToAvoid.add(b.id)
    m.scafoldingBlocks = ['dirt', 'cobblestone', 'cobbled_deepslate', 'netherrack', 'stone', 'andesite', 'diorite', 'granite'].map(n => bot.registry.itemsByName[n]?.id).filter(x => x != null)
    bot.pathfinder.setMovements(m); bot.pathfinder.thinkTimeout = 8000; bot.pathfinder.tickTimeout = 20
    this.combat = new (require('./combat').Combat)(this); this.survive = new (require('./survive').Survive)(this); this.skills = new (require('./skills').Skills)(this); this.farms = new (require('./farms').Farms)(this)
    bot.on('chat', (u, msg) => { if (u === bot.username) return; this.emit('chat', { from: u, msg }); const me = bot.username.toLowerCase(); const low = msg.toLowerCase(); if (this.owner && u.toLowerCase() === this.owner.toLowerCase() && (low.startsWith('zolla') || low.startsWith(me) || low.startsWith('!'))) this.command(msg.replace(/^!/, '').replace(new RegExp('^' + me.replace(/[^a-z0-9_]/g, '') + '[ ,:]*', 'i'), ''), u) })
    bot.on('death', () => { this.lastDeath = bot.entity.position.clone(); this.epoch++; this.combat.stop(); this.say(this.t('died', { pos: fmt(this.lastDeath) })); this.stopAll(); this.enqueue([{ name: 'recover', args: {} }]) })
    this.reflexTimer = setInterval(() => { if (this.bot === bot && bot.entity) this.survive.tick().catch(e => this.log('reflex: ' + e.message)) }, 250)
    this.emit('status', { state: 'on', name: bot.username, version: bot.version }); this.say(this.t('ready', { name: bot.username, version: bot.version })); this.emit('ready')
  }

  // ---- user priority ----
  pause(why) { if (this.paused || !this.bot) return; this.paused = true; this.halt(); this.emit('paused', why || 'user') }
  resume() { if (!this.paused) return; this.paused = false; this.epoch++; this.relay?.resumed(); this.bot?.clearControlStates(); this.relay?.say(this.t('relayBack')); this.emit('resumed') }
  manual(c) { // only honoured while the user holds control
    const b = this.bot; if (!b?.entity || !this.paused) return
    if (c.key) b.setControlState(c.key, !!c.down); if (c.dyaw != null) b.look(b.entity.yaw + c.dyaw, Math.max(-1.55, Math.min(1.55, b.entity.pitch + c.dpitch)), true)
    if (c.click) { const e = b.entityAtCursor?.(3.5); if (c.click === 'left') { if (e) b.attack(e); else { const bl = b.blockAtCursor(4.5); if (bl && b.canDigBlock(bl)) b.dig(bl).catch(() => {}) } } else { const bl = b.blockAtCursor(4.5); bl ? b.activateBlock(bl).catch(() => {}) : b.activateItem() } }
    if (c.slot != null) b.setQuickBarSlot(c.slot)
  }
  halt() { const b = this.bot; if (!b) return; this.epoch++; this.combat?.stop(); try { b.pathfinder?.setGoal(null) } catch {} try { b.stopDigging() } catch {} b.clearControlStates?.(); try { if (b.usingHeldItem) b.deactivateItem() } catch {} }
  stopAll() { this.queue.length = 0; if (this.task) this.task.cancelled = true; this.guard = null; this.halt(); this.taskText = '' }

  // ---- task execution ----
  check() { if (!this.task || this.task.cancelled) throw new Cancelled() }
  async clear() { this.check(); while (this.paused || this.emergency) { await sleep(100); this.check() } }
  /** Run one interruptible world action. */
  async act(fn, tries = 3) {
    for (let bad = 0, cut = 0; ;) {
      await this.clear(); const e = this.epoch
      try { const r = await fn(this.bot); this.check(); return r } catch (err) {
        this.check(); if (err instanceof Cancelled || err instanceof Failed) throw err
        if (e !== this.epoch || this.paused || this.emergency) { if (++cut > 200) throw err; continue }
        if (++bad >= tries) throw err; await sleep(200)
      }
    }
  }
  async goto(goal, ms = 60000) { return this.act(async b => { let to; try { await Promise.race([b.pathfinder.goto(goal), new Promise((resolve, reject) => { to = setTimeout(() => { b.pathfinder.setGoal(null); reject(new Error('path timeout')) }, ms) })]) } finally { clearTimeout(to) } }, 2) }
  near(p, r = 2) { return this.goto(new goals.GoalNear(p.x, p.y, p.z, r)) }
  enqueue(list) { this.queue.push(...list); if (!this.running) this.running = this.drain().finally(() => { this.running = null }) ; return this.running }
  async drain() {
    while (this.queue.length) {
      const j = this.queue.shift(); const me = this.task = { ...j, cancelled: false }; this.taskText = describe(j); this.emit('task', this.taskText)
      try { const r = await this.skills.run(j); if (!me.cancelled && typeof r === 'string') this.say(r) } catch (e) {
        if (!(e instanceof Cancelled) && !me.cancelled) { this.say(e instanceof Failed ? e.message : this.t('failed', { task: this.taskText, why: e.message })); this.log(e.stack); this.queue.length = 0 }
      }
      if (this.task === me) { this.task = null; this.taskText = ''; this.emit('task', '') }
    }
  }

  // ---- language ----
  fill(r) {
    const b = this.bot; if (!r.includes('{')) return r; const inv = {}; for (const i of b?.inventory?.items() || []) inv[i.displayName] = (inv[i.displayName] || 0) + i.count
    const s = Object.entries(inv).map(([k, n]) => `${n} ${k}`).join(', ') || this.t('nothing')
    return r.replace('{hp}', b ? Math.round(b.health ?? 0) : '?').replace('{food}', b ? Math.round(b.food ?? 0) : '?').replace('{pos}', b?.entity ? fmt(b.entity.position) : '?').replace('{inv}', s).replace('{task}', this.taskText ? this.t('doing', { task: this.taskText }) : this.t('idle'))
  }
  async command(text, from) {
    const nm = text.trim().match(/^(?:(?:mi chiamo|sono|io sono|il mio nome è|my name is|i am|i'm|me llamo|je m'appelle|ich heiße) )?([A-Za-z0-9_]{3,16})$/i); const intro = nm && nm[0] !== nm[1]
    const here = nm && Object.keys(this.bot?.players || {}).some(p => p.toLowerCase() === nm[1].toLowerCase())
    if (nm && (here ? intro || this.askedName : intro ? /[A-Z0-9_]/.test(nm[1]) : this.askedName && /[0-9_]/.test(nm[1]))) { this.askedName = false; this.owner = nm[1]; this.emit('owner', nm[1]); this.say(this.t('hiOwner', { x: nm[1] })); return }
    if (this.bot?.entity && /\b(?:che|quale|in che|su che|su quale|what|which)\s+server\b|\bserver\s+(?:siamo|è|is this|are we)\b/i.test(text) && text.length < 60) { this.say(this.t('server', { x: this.serverName || [this.opts?.host, this.opts?.port].filter(Boolean).join(':'), v: this.serverVersion || this.bot.version, n: Object.keys(this.bot.players).length })); return { actions: [], conf: 1, raw: 'server' } }
    const gm = text.match(/(?:^|\b)(?:(?:mett?it?t?i?|passa|vai|imposta|switch|go|set|put)\s+(?:\S+\s+){0,3}?)?(?:gamemode\s+)?(creativa?|creative|spettatore|spectator)(?:\s+mode)?\b/i)
    if (gm) { this.say(this.t('gamemode', { x: /^cr/i.test(gm[1]) ? 'creative' : 'spectator' })); text = text.replace(gm[0], ' ').replace(/^\s*(?:e|poi|and|then|,)+\s+/i, '').trim(); if (text.length < 4) return { actions: [], conf: 1, raw: 'gamemode' } }
    this.lastText = text; const r = await this.think(text); this.log(`"${text}" -> ${r.raw} (${r.conf.toFixed(2)})`); const A = r.actions
    if (!A.length || r.conf < 0.35) { this.say(this.t('unclear')); return r }
    for (const a of A) if (a.args.player === 'me') a.args.player = from || this.owner || ''
    // Sanity net for the language model: names decide between similar intents, and unknown names are questioned.
    if (this.bot?.registry) for (const a of A) { if (/^(gather|craft|give)$/.test(a.name) && !lex.item(this.bot.registry, a.args.item || '')) { const m = lex.mob(this.bot.registry, a.args.item || ''); if (m && a.name === 'gather') { a.name = 'attack'; a.args = { mob: a.args.item, n: a.args.n }; r.reply = this.t('doing', { task: 'attack ' + a.args.mob }) } else { this.say(this.t('noItem', { x: a.args.item })); return r } } if (a.name === 'attack' && !lex.mob(this.bot.registry, a.args.mob || '') && Object.keys(this.bot.players).some(p => p.toLowerCase() === (a.args.mob || '').toLowerCase())) { a.name = 'pvp'; a.args = { player: a.args.mob } } }
    if (this.bot?.registry && r.conf < 0.85 && A.every(a => /^(gather|craft|give)$/.test(a.name) && !lex.item(this.bot.registry, a.args.item || ''))) { this.say(this.t('unclear')); return r }
    const now = { stop: 1, resume: 1, status: 1, inventory: 1, position: 1, chat: 1, unknown: 1, recipe: 1, where: 1, search: 1, style: 1, sethome: 1, say: 1, defendself: 1 }
    const world = A.some(a => !['chat', 'unknown', 'search', 'style'].includes(a.name)); if (world && !this.bot?.entity) { this.say(this.t('offline')); return r }
    let reply = this.fill(r.reply)
    if (A[0].name === 'recipe' || A[0].name === 'where') { const it = lex.item(this.bot.registry, A[0].args.item); reply = it ? reply.replace('{recipe}', this.skills.recipeText(it)).replace('{where}', this.skills.whereText(it)) : this.t('noItem', { x: A[0].args.item }) }
    this.say(reply)
    if (A.some(a => a.name === 'stop')) { this.stopAll(); if (A.length === 1) return r }
    if (A[0].name === 'resume' && this.paused) this.emit('askResume')
    if (this.paused && A.some(a => !now[a.name])) this.emit('askResume')
    for (const a of A.filter(a => now[a.name])) await this.instant(a)
    const jobs = A.filter(a => !now[a.name]); if (jobs.length) { this.stopAll(); while (this.running) await sleep(50); this.enqueue(jobs) }
    return r
  }
  async instant(a) {
    if (a.name === 'style') this.style = lex.style(a.args.name)
    if (a.name === 'sethome') { this.home = this.bot.entity.position.floored(); this.emit('home', this.home) }
    if (a.name === 'say') this.bot.chat(a.args.text.replace(/^\/+/, '').slice(0, 200)) // text only, never server commands
    if (a.name === 'search') { try { this.say(await require('./web').summary(a.args.query, this.lang)) } catch (e) { this.say(this.t('noWeb', { why: e.message })) } }
  }
}
function fmt(p) { return `${Math.floor(p.x)} ${Math.floor(p.y)} ${Math.floor(p.z)}` }
function describe(j) { return [j.name, ...Object.values(j.args || {})].filter(Boolean).join(' ') }
function textOf(r) { try { const o = typeof r === 'string' ? JSON.parse(r) : r; const f = x => typeof x === 'string' ? x : Array.isArray(x) ? x.map(f).join('') : x && typeof x === 'object' ? ('value' in x ? f(x.value) : (f(x.text || '') + f(x.translate || '') + f(x.extra || ''))) : ''; return f(o) || JSON.stringify(o) } catch { return String(r) } }
module.exports = { Agent, Cancelled, Failed, sleep, fmt }
