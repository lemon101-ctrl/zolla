'use strict'
// Pure JavaScript inference for the character-level transformer (training/train_lm.py), with a KV cache.
const { load, matvec } = require('./weights')
class LM {
  constructor(file) {
    const { h, t } = load(file, true); this.h = h; this.t = t; this.D = h.d; this.L = h.l; this.H = h.h; this.hd = h.d / h.h
    this.id = new Map([...h.chars].map((c, i) => [c, i])); this.chars = [...h.chars]; const q = this.hd / 2
    this.freq = Array.from({ length: q }, (_, i) => 10000 ** (-i / q))
    this.K = Array.from({ length: h.l }, () => new Float32Array(h.max * h.d)); this.V = Array.from({ length: h.l }, () => new Float32Array(h.max * h.d))
    this.b = { qkv: new Float32Array(3 * h.d), o: new Float32Array(h.d), y: new Float32Array(h.d), m: new Float32Array(4 * h.d), n: new Float32Array(h.d) }
  }
  norm(x, w) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; const k = 1 / Math.sqrt(s / x.length + 1e-5); const o = this.b.n; for (let i = 0; i < x.length; i++) o[i] = x[i] * k * w[i]; return o }
  step(tok, pos, want) {
    const { D, H, hd, t, b } = this; const x = t['e.weight'].slice(tok * D, tok * D + D); const q2 = hd / 2
    const c = this.freq.map(f => Math.cos(f * pos)); const s = this.freq.map(f => Math.sin(f * pos)); const rt = Math.sqrt(hd)
    for (let l = 0; l < this.L; l++) {
      const p = `bl.${l}.`; const qkv = matvec(t[p + 'qkv.weight'], this.norm(x, t[p + 'n1.weight']), b.qkv); const K = this.K[l]; const V = this.V[l]; const off = pos * D; b.y.fill(0)
      for (let h = 0; h < H; h++) {
        for (const o of [h * hd, D + h * hd]) for (let i = 0; i < q2; i++) { const u = qkv[o + i]; const w = qkv[o + i + q2]; qkv[o + i] = u * c[i] - w * s[i]; qkv[o + i + q2] = u * s[i] + w * c[i] }
        const h0 = h * hd
        for (let i = 0; i < hd; i++) { K[off + h0 + i] = qkv[D + h0 + i]; V[off + h0 + i] = qkv[2 * D + h0 + i] }
        const sc = new Float32Array(pos + 1); let mx = -1e9
        for (let j = 0; j <= pos; j++) { let d = 0; const k = j * D + h0; for (let i = 0; i < hd; i++) d += qkv[h0 + i] * K[k + i]; d /= rt; sc[j] = d; if (d > mx) mx = d }
        let z = 0; for (let j = 0; j <= pos; j++) z += (sc[j] = Math.exp(sc[j] - mx))
        for (let j = 0; j <= pos; j++) { const a = sc[j] / z; if (a < 1e-6) continue; const k = j * D + h0; for (let i = 0; i < hd; i++) b.y[h0 + i] += a * V[k + i] }
      }
      matvec(t[p + 'o.weight'], b.y, b.o); for (let i = 0; i < D; i++) x[i] += b.o[i]
      const m = matvec(t[p + 'a.weight'], this.norm(x, t[p + 'n2.weight']), b.m); for (let i = 0; i < m.length; i++) if (m[i] < 0) m[i] = 0
      matvec(t[p + 'b.weight'], m, b.o); for (let i = 0; i < D; i++) x[i] += b.o[i]
    }
    return want ? matvec(t['e.weight'], this.norm(x, t['n.weight']), new Float32Array(this.chars.length)) : null
  }
  /** @returns {{actions:{name:string,args:object}[], reply:string, conf:number}} conf = lowest token probability in the action part */
  run(text) {
    const unk = this.id.get('?'); const toks = [2, ...[], 3]; toks.length = 0
    toks.push(this.id.get('\x02'), ...[...text.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 200)].map(c => this.id.get(c) ?? unk), this.id.get('\x03'))
    let pos = 0; let lg; for (const t of toks) lg = this.step(t, pos++, pos === toks.length)
    let out = ''; let act = true; let conf = 1
    while (pos < this.h.max) {
      let b = 0; for (let i = 1; i < lg.length; i++) if (lg[i] > lg[b]) b = i
      const ch = this.chars[b]; if (ch === '\x05') break
      if (act) { let z = 0; for (const v of lg) z += Math.exp(v - lg[b]); conf = Math.min(conf, 1 / z) }
      if (ch === '\x04') act = false
      out += ch; lg = this.step(b, pos++, true)
    }
    const [a, reply = ''] = out.split('\x04')
    const actions = a.split(';').filter(Boolean).map(s => { const [name, ...r] = s.split('|'); return { name, args: Object.fromEntries(r.map(x => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)] })) } })
    return { actions, reply, conf, raw: a }
  }
}
module.exports = { LM }
if (!require('worker_threads').isMainThread) {
  const { parentPort, workerData } = require('worker_threads'); const lm = new LM(workerData.file)
  parentPort.on('message', ({ id, text }) => { try { parentPort.postMessage({ id, res: lm.run(text) }) } catch (e) { parentPort.postMessage({ id, err: e.message }) } })
}
