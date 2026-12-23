'use strict'
const path = require('path')
const LEX = require(path.join(__dirname, '..', 'model', 'lexicon.json'))
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim()
const strip = s => s.replace(/^(tutt[ie] gli|tutt[ie] i|tutte le|all the|the|a|an|il|lo|la|i|gli|le|un|una|uno|dei|delle|del|della|di|el|los|las|les|des|du|de|der|die|das|den|ein|eine|einen) /, '').replace(/^(l'|d'|un'|dell')/, '')
function lev(a, b) { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t } } return d[b.length] }
const flat = {}; for (const sec in LEX) { flat[sec] = []; for (const id in LEX[sec]) for (const l in LEX[sec][id]) for (const w of LEX[sec][id][l]) flat[sec].push([norm(w), id]) }
function best(q, list) {
  q = strip(norm(q)); if (!q) return null; let r = null; let bd = 1e9
  for (const [w, id] of list) { if (w === q) return id; const d = lev(q, w); if (d < bd) { bd = d; r = id } }
  return bd <= Math.max(1, Math.floor(q.length * 0.25)) && q.length > 2 ? r : null
}
// Names changed in 1.13; map modern ids to what an older registry knows.
const OLD = { oak_log: ['log'], oak_planks: ['planks'], white_wool: ['wool'], oak_door: ['wooden_door'], oak_boat: ['boat'], sugar_cane: ['reeds'], smooth_stone: ['stone'], stone_bricks: ['stonebrick'], cooked_beef: ['cooked_beef'], golden_apple: ['golden_apple'], lapis_lazuli: ['dye'] }
function item(reg, text) {
  const id = best(text, flat.items); const pick = n => reg.itemsByName[n] ? n : (OLD[n] || []).find(o => reg.itemsByName[o])
  if (id && pick(id) && lev(strip(norm(text)), id.replace(/_/g, ' ')) >= 0) { const exact = flat.items.some(([w]) => w === strip(norm(text))); if (exact) return pick(id) }
  const raw = norm(text).replace(/ /g, '_'); if (reg.itemsByName[raw]) return raw
  const r = best(text, reg.itemsArray.map(i => [norm(i.displayName), i.name])); return r || (id && pick(id)) || null
}
function mob(reg, text) { const id = best(text, flat.mobs); if (id) return id; const r = best(text, reg.entitiesArray.map(e => [norm(e.displayName || e.name), e.name.toLowerCase()])); return r }
const farm = text => best(text, flat.farms)
const NUM = { un: 1, uno: 1, una: 1, one: 1, a: 1, ein: 1, einen: 1, eine: 1, une: 1, due: 2, two: 2, dos: 2, deux: 2, zwei: 2, tre: 3, three: 3, tres: 3, trois: 3, drei: 3, quattro: 4, four: 4, cinque: 5, five: 5, cinco: 5, cinq: 5, funf: 5, dieci: 10, ten: 10, diez: 10, dix: 10, zehn: 10, venti: 20, twenty: 20, veinte: 20, vingt: 20, zwanzig: 20, mezzo: 0.5, half: 0.5, medio: 0.5, ventina: 20, decina: 10, trentina: 30, cinquanta: 50, cento: 100 }
function count(text, dflt = 1) {
  if (text == null || text === '') return dflt; const t = norm(text); const d = t.match(/\d+/); let n = d ? +d[0] : null
  if (n == null) for (const w of t.split(' ')) if (w in NUM && (n === null || NUM[w] !== 1)) n = NUM[w]
  if (n == null) n = dflt; if (/stack/.test(t)) n *= 64
  return Math.max(1, Math.min(2304, Math.round(n)))
}
const styleMap = [[/crist|crystal|kristal/, 'crystal'], [/ascia|axe|hacha|hache|axt/, 'axe'], [/arco|bow|arc|bogen/, 'bow'], [/sumo/, 'sumo'], [/1\.?\s?8|combo/, '1.8'], [/uhc/, 'uhc'], [/nodebuff|poz/, 'nodebuff'], [/spad|sword|espada|epee|schwert/, 'sword']]
const style = t => (styleMap.find(([r]) => r.test(norm(t))) || [0, 'auto'])[1]
module.exports = { item, mob, farm, count, style, norm, LEX }
