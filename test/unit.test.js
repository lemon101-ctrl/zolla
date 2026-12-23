const { test } = require('node:test'); const assert = require('node:assert'); const path = require('path'); const lex = require('../bot/lexicon'); const { LM } = require('../bot/lm'); const { Policy } = require('../bot/policy'); const reg = require('prismarine-registry'); const M = f => path.join(__dirname, '../model', f)
test('names resolve in several languages and versions', () => { for (const v of ['1.8.8', '1.16.5', '1.21.4', '26.1']) { const r = reg(v); assert.equal(lex.item(r, 'piccone di diamante'), 'diamond_pickaxe'); assert.equal(lex.item(r, 'iron'), 'iron_ingot'); assert.equal(lex.item(r, 'diamanten'), 'diamond'); assert.equal(lex.item(r, 'qwertyzz'), null) } assert.equal(lex.mob(reg('1.20.4'), 'scheletri'), 'skeleton'); assert.equal(lex.farm('canna da zucchero'), 'sugar_cane') })
test('amounts', () => { assert.equal(lex.count('due stack di'), 128); assert.equal(lex.count('half a stack of'), 32); assert.equal(lex.count('', 7), 7); assert.equal(lex.count('una ventina di'), 20); assert.equal(lex.count('64'), 64) })
test('language model understands core requests', () => { const m = new LM(M('lm.bin')); for (const [u, a] of [['prendi 32 ferro', 'gather'], ['follow me', 'follow'], ['fammi una spada di diamante', 'craft'], ['fermati', 'stop'], ['build an enderman farm', 'farm'], ['ciao', 'chat']]) assert.equal(m.run(u).actions[0].name, a, u); const g = m.run('vai a 100 64 -200').actions[0]; assert.deepEqual(g.args, { x: '100', y: '64', z: '-200' }) })
test('policy output is valid', () => { const p = new Policy(M('pvp.bin')); const a = p.act(new Float32Array(38)); assert.ok([-1, 0, 1].includes(a.forward)); assert.ok(['none', 'shield', 'bow', 'eat'].includes(a.use)) })
test('every craftable tool has a resolvable recipe', () => { const { Skills } = require('../bot/skills'); const S = Object.create(Skills.prototype); S.reg = reg('1.20.4'); for (const n of ['iron_pickaxe', 'shield', 'chest', 'torch', 'bucket', 'golden_apple']) assert.ok(S.recipes(n).length, n) })

test('learns the owner name without mistaking commands for names', async () => {
  const { Agent } = require('../bot/agent')
  const tryName = async (text, asked) => { const a = new Agent({ lang: 'it' }); a.askedName = asked; a.owner = ''; a.say = () => {}; a.think = async () => ({ actions: [], conf: 0, raw: '', reply: '' }); await a.command(text); return a.owner }
  assert.equal(await tryName('Player_123', true), 'Player_123')
  assert.equal(await tryName('mi chiamo Marco', false), 'Marco')
  assert.equal(await tryName('Seguimi', true), '')
  assert.equal(await tryName('sono stanco', false), '')
  assert.equal(await tryName('Player_123', false), '')
})
