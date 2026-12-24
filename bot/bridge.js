'use strict'
// Lets the bot (which speaks up to 26.1) join newer servers through ViaProxy, an open-source (GPL-3.0) protocol
// translator that is downloaded from its official release the first time it is needed and run as a separate local process.
const fs = require('fs'); const path = require('path'); const http = require('http'); const net = require('net'); const crypto = require('crypto'); const { spawn, execFile } = require('child_process')
const JAR = { v: '3.5.1', url: 'https://github.com/ViaVersion/ViaProxy/releases/download/v3.5.1/ViaProxy-3.5.1.jar', sha: 'd2e5a69bea90e3b5d9e1c8be182070f9af22b008d1ba2ddae998bd3961be660c' }
const NATIVE = '26.1'; const NEWER = ['26.4.1', '26.4', '26.3', '26.2']
const mcDir = () => process.platform === 'win32' ? path.join(process.env.APPDATA || '', '.minecraft') : process.platform === 'darwin' ? path.join(require('os').homedir(), 'Library/Application Support/minecraft') : path.join(require('os').homedir(), '.minecraft')
const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) }) })

async function jar(dir, say) {
  const f = path.join(dir, `ViaProxy-${JAR.v}.jar`); const good = () => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') === JAR.sha } catch { return false } }
  if (good()) return f; say('download'); fs.mkdirSync(dir, { recursive: true }); const part = f + '.part'; let last = Date.now()
  for (let i = 0, err; ; i++) { // resumes where it stopped, gives up on a connection that is silent for 20 seconds
    if (i > 8) throw err || new Error('ViaProxy: download failed'); const have = fs.existsSync(part) ? fs.statSync(part).size : 0; const c = new AbortController(); let idle = setTimeout(() => c.abort(), 20000)
    try {
      const r = await fetch(JAR.url, { signal: c.signal, headers: have ? { range: `bytes=${have}-` } : {} }); if (r.status === 416) { fs.rmSync(part); continue } if (!r.ok) throw new Error('ViaProxy: HTTP ' + r.status); const add = r.status === 206; let n = add ? have : 0; const all = n + +(r.headers.get('content-length') || 0); const fd = fs.openSync(part, add ? 'a' : 'w')
      try { for await (const b of r.body) { clearTimeout(idle); idle = setTimeout(() => c.abort(), 20000); fs.writeSync(fd, b); n += b.length; if (Date.now() - last > 15000 && all) { last = Date.now(); say('progress', { x: Math.floor(n / all * 100) }) } } } finally { fs.closeSync(fd) }
      if (all && n < all) continue; break
    } catch (e) { err = e; await new Promise(r => setTimeout(r, 1500)) } finally { clearTimeout(idle) }
  }
  if (crypto.createHash('sha256').update(fs.readFileSync(part)).digest('hex') !== JAR.sha) { fs.rmSync(part); throw new Error('ViaProxy: wrong checksum') } fs.renameSync(part, f); return f
}
/** Java 17 or newer: the ones Minecraft installs for itself, then the system's. */
async function java() {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java'; const c = []; const rt = path.join(mcDir(), 'runtime')
  for (const n of ['java-runtime-epsilon', 'java-runtime-delta', 'java-runtime-gamma', 'java-runtime-beta']) try { for (const o of fs.readdirSync(path.join(rt, n)).sort().reverse()) c.push(path.join(rt, n, o, n, 'bin', exe), path.join(rt, n, o, n, 'jre.bundle/Contents/Home/bin', exe)) } catch {}
  if (process.env.JAVA_HOME) c.push(path.join(process.env.JAVA_HOME, 'bin', exe)); c.push(exe)
  for (const f of c) { if (f !== exe && !fs.existsSync(f)) continue; const v = await new Promise(r => execFile(f, ['-version'], { windowsHide: true }, (e, o, x) => r(e ? 0 : +(String(x).match(/version "(\d+)/)?.[1] || 0)))); if (v >= 17) return f }
  return null
}
class Bridge {
  constructor(dir, log, say) { this.dir = dir; this.log = log; this.say = say }
  /** Starts the proxy towards host:port. `who` = { profile, token } for a Microsoft account, or null when offline. Returns the local port. */
  async start(host, port, version, who) {
    this.stop(); const life = this.life = {}; const j = await java(); if (!j) throw Object.assign(new Error('java'), { code: 'NOJAVA' }); const f = await jar(this.dir, this.say); const secret = crypto.randomBytes(24).toString('hex')
    fs.mkdirSync(path.join(this.dir, 'plugins'), { recursive: true }); fs.writeFileSync(path.join(this.dir, 'plugins', 'ZollaBridge.jar'), fs.readFileSync(path.join(__dirname, '..', 'bridge', 'ZollaBridge.jar')))
    const srv = this.srv = http.createServer((q, r) => this.auth(q, r, who, secret)); await new Promise((ok, no) => { srv.on('error', no); srv.listen(0, '127.0.0.1', ok) }); const local = await freePort(); if (life !== this.life) throw new Error('cancelled')
    // The version is quoted because ViaProxy would read 26.4 as a decimal number.
    const p = this.p = spawn(j, ['-Xmx512M', '-jar', f, 'cli', '--bind-address', `127.0.0.1:${local}`, '--backend-address', port ? `${host}:${port}` : host, ...(version ? ['--backend-version', `"${version}"`] : []), '--log-ips', 'false'], { cwd: this.dir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ZOLLA_AUTH_URL: `http://127.0.0.1:${srv.address().port}`, ZOLLA_AUTH_SECRET: secret } })
    await new Promise((ok, no) => { let buf = ''; const t = setTimeout(() => no(new Error('ViaProxy timeout')), 90000); const see = d => { const s = String(d).replace(/\x1b\[[0-9;]*m/g, ''); buf = (buf + s).slice(-4000); for (const l of s.split(/\r?\n/)) if (/ERROR|Exception|auth/.test(l)) this.log('viaproxy: ' + l.slice(0, 300)); if (/Binding proxy server|bound to|Finished|Done/i.test(buf)) { clearTimeout(t); ok() } }; p.stdout.on('data', see); p.stderr.on('data', see); p.on('error', e => { clearTimeout(t); no(e) }); p.on('exit', c => { clearTimeout(t); no(new Error('ViaProxy exit ' + c)) }) })
    for (let i = 0; i < 60; i++) { if (life !== this.life) throw new Error('cancelled'); const up = await new Promise(r => { const s = net.connect(local, '127.0.0.1', () => { s.destroy(); r(true) }); s.on('error', () => r(false)) }); if (up) return local; await new Promise(r => setTimeout(r, 250)) } throw new Error('ViaProxy: port closed')
  }
  async auth(q, r, who, secret) {
    const end = (c, b = '') => { r.writeHead(c); r.end(b) }; try {
      if (q.headers['x-zolla'] !== secret) return end(403); const u = new URL(q.url, 'http://x'); if (u.pathname === '/alive') return end(200); if (!who) return end(u.pathname === '/profile' ? 200 : 401); const id = who.profile.id.replace(/-/g, '')
      if (u.pathname === '/profile') return end(200, id.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5') + '\n' + who.profile.name)
      if (u.pathname !== '/join') return end(404); const x = await fetch('https://sessionserver.mojang.com/session/minecraft/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accessToken: who.token, selectedProfile: id, serverId: u.searchParams.get('hash') }) }); if (!x.ok) this.log('session join: HTTP ' + x.status); end(x.ok ? 200 : 502, x.ok ? 'ok' : '')
    } catch (e) { this.log('bridge auth: ' + e.message); end(500) }
  }
  stop() { this.life = null; try { this.srv?.close() } catch {} this.srv = null; const p = this.p; this.p = null; if (p) { p.removeAllListeners('exit'); p.kill() } }
}
module.exports = { Bridge, NEWER, NATIVE, jar }
