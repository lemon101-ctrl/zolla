'use strict'
// PvP policy network (training/train_pvp.py) running in plain JavaScript.
const { load, matvec } = require('./weights')
class Policy {
  constructor(file) { const { h, t } = load(file, false); this.h = h; this.t = t; this.x1 = new Float32Array(t['a.bias'].length); this.x2 = new Float32Array(t['b.bias'].length); this.o = new Float32Array(t['o.bias'].length) }
  logits(obs) {
    const L = (k, x, out, act) => { matvec(this.t[k + '.weight'], x, out); const b = this.t[k + '.bias']; for (let i = 0; i < out.length; i++) out[i] = act ? Math.tanh(out[i] + b[i]) : out[i] + b[i]; return out }
    return L('o', L('b', L('a', obs, this.x1, true), this.x2, true), this.o, false)
  }
  act(obs) {
    const l = this.logits(Float32Array.from(obs)); const r = []; let p = 0
    for (const n of this.h.heads) { let m = -Infinity; for (let i = 0; i < n; i++) m = Math.max(m, l[p + i]); const w = []; let z = 0; for (let i = 0; i < n; i++) z += (w[i] = Math.exp(l[p + i] - m)); let u = Math.random() * z; let k = 0; while (k < n - 1 && (u -= w[k]) > 0) k++; r.push(k); p += n }
    const [f, s, j, sp, at, use] = r; return { forward: f - 1, strafe: s - 1, jump: !!j, sprint: !!sp, attack: !!at, use: ['none', 'shield', 'bow', 'eat'][use] }
  }
}
module.exports = { Policy }
