// Drives the full agent against a server and prints what happens. node test/drive.js host port version user "command" [seconds]
const { Agent } = require('../bot/agent'); const [, , host, port, version, username, cmds, secs = 60] = process.argv
const a = new Agent({ lang: 'it', owner: 'Tester' }); const t0 = Date.now(); const L = (...x) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...x)
for (const e of ['say', 'log', 'status', 'task', 'reflex']) a.on(e, v => v !== '' && L(e, typeof v === 'string' ? v.slice(0, 600) : v))
a.connect({ host, port: +port, username, auth: 'offline', version: version === 'auto' ? undefined : version })
a.on('ready', async () => { const { View } = require('../bot/view'); let n = 0; const v = new View(a.bot, m => { if (m.t === 'sec') n++ }); await new Promise(r => setTimeout(r, 5000)); L('sections', n, 'view error', v.err?.stack)
  if (process.env.AT) { require('child_process').execSync(process.env.AT === 'flat' ? 'bash test/flat.sh' : 'bash test/clean.sh ' + process.env.AT); if (process.env.GIVE) require('child_process').execFileSync('node', [__dirname + '/rcon.js', process.env.RCON || '25601', 'localtest', process.env.GIVE]); await new Promise(r => setTimeout(r, 9000)) }
  for (const c of cmds.split('||')) { if (c.startsWith('{')) a.enqueue([JSON.parse(c)]); else await a.command(c, 'Tester'); await new Promise(r => setTimeout(r, 300)); while (a.running) await Promise.race([a.running, new Promise(r => setTimeout(r, 500))]) }
  L('END hp', a.bot.health, 'food', a.bot.food, 'pos', a.bot.entity.position.toString(), a.bot.inventory.items().map(i => i.count + ' ' + i.name).join(', ')); process.exit(0) })
setTimeout(() => { L('TIMEOUT', a.taskText, a.bot?.health, a.bot?.entity?.position?.toString(), a.bot?.inventory?.items().map(i => i.count + ' ' + i.name).join(', ')); process.exit(1) }, secs * 1000)
