'use strict'
const fs = require('fs')
function f16(h) { const s = h & 0x8000 ? -1 : 1; const e = (h >> 10) & 31; const f = h & 1023; if (e === 0) return s * f * 2 ** -24; if (e === 31) return f ? NaN : s * Infinity; return s * (1 + f / 1024) * 2 ** (e - 15) }
/** Reads the header + tensors written by the training scripts. */
exports.load = function (file, half) {
  const b = fs.readFileSync(file); const n = b.readUInt32LE(0); const h = JSON.parse(b.toString('utf8', 4, 4 + n)); const base = 4 + n; const t = {}
  for (const [name, shape, off] of h.tensors) {
    const len = shape.reduce((a, x) => a * x, 1); const o = new Float32Array(len)
    for (let i = 0; i < len; i++) o[i] = half ? f16(b.readUInt16LE(base + off + i * 2)) : b.readFloatLE(base + off + i * 4)
    t[name] = o
  }
  return { h, t }
}
/** out = W x, W stored row-major as (out, in) */
exports.matvec = function (W, x, out) {
  const n = x.length; const n4 = n - (n % 4)
  for (let r = 0, p = 0; r < out.length; r++, p += n) {
    let a = 0; let b = 0; let c = 0; let d = 0; let i = 0
    for (; i < n4; i += 4) { a += W[p + i] * x[i]; b += W[p + i + 1] * x[i + 1]; c += W[p + i + 2] * x[i + 2]; d += W[p + i + 3] * x[i + 3] }
    for (; i < n; i++) a += W[p + i] * x[i]
    out[r] = a + b + c + d
  }
  return out
}
