'use strict'
// Online lookups on the community wiki. Requests carry only the search words.
const UA = { 'User-Agent': 'Zolla/0.1 (local game companion)' }
const HOST = { it: 'it.minecraft.wiki', en: 'minecraft.wiki', es: 'es.minecraft.wiki', fr: 'fr.minecraft.wiki', de: 'de.minecraft.wiki' }
async function api(host, q) { const c = AbortSignal.timeout(12000); const r = await fetch(`https://${host}/api.php?format=json&${new URLSearchParams(q)}`, { headers: UA, signal: c }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() }
async function find(q, lang = 'en') { for (const h of [...new Set([HOST[lang] || HOST.en, HOST.en])]) { const s = await api(h, { action: 'query', list: 'search', srsearch: q, srlimit: 3 }); const t = s.query?.search?.[0]?.title; if (t) return { host: h, title: t, url: `https://${h}/w/${encodeURIComponent(t.replace(/ /g, '_'))}` } } return null }
async function summary(q, lang) { const f = await find(q, lang); if (!f) throw new Error('0 results'); const d = await api(f.host, { action: 'query', prop: 'extracts', explaintext: 1, exintro: 1, titles: f.title }); const x = Object.values(d.query?.pages || {})[0]?.extract || ''; const s = x.replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) /).slice(0, 2).join(' ').slice(0, 320); return `${f.title}. ${s}\n${f.url}` }
/** The wiki keeps farm designs in its Tutorial namespace (10010). */
async function tutorial(q) {
  const s = await api(HOST.en, { action: 'query', list: 'search', srsearch: q, srnamespace: 10010, srlimit: 3 }); const L = s.query?.search || []; if (!L.length) return summary(q, 'en')
  const d = await api(HOST.en, { action: 'query', prop: 'extracts', explaintext: 1, exchars: 700, titles: L[0].title }); const x = (Object.values(d.query?.pages || {})[0]?.extract || '').replace(/=+[^=]*=+/g, ' ').replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) /).slice(0, 2).join(' ').slice(0, 320)
  return `${L[0].title}. ${x}\n` + L.map(t => `https://${HOST.en}/w/${encodeURIComponent(t.title.replace(/ /g, '_')).replace(/%3A/g, ':').replace(/%2F/g, '/')}`).join('\n')
}
module.exports = { find, summary, tutorial }
