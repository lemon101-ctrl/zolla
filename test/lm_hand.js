// Scores the shipped model on phrases written by hand, none of which come from the training templates.
const { LM } = require('../bot/lm'); const path = require('path'); const m = new LM(path.join(__dirname, '../model/lm.bin')); const H = require('../training/handtest.json')
let ok = 0; const per = {}; const t = Date.now(); for (const [l, u, w] of H) { const r = m.run(u); const g = r.actions.map(a => a.name).join(';'); per[l] ??= [0, 0]; per[l][1]++; if (g === w) { ok++; per[l][0]++ } else console.log('MISS', u, '=>', r.raw, '|', r.reply, r.conf.toFixed(2)) }
console.log(ok + '/' + H.length, per, Math.round((Date.now() - t) / H.length) + ' ms each')
