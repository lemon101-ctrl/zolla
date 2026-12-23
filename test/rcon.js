// node test/rcon.js port password "cmd1 || cmd2"
const net = require('net'); const [, , port, pw, ...c] = process.argv; const cmds = c.join(' ').split('||').map(x => x.trim()); const s = net.connect(+port, '127.0.0.1'); let id = 0; const pk = (t, b) => { const B = Buffer.alloc(14 + Buffer.byteLength(b)); B.writeInt32LE(B.length - 4, 0); B.writeInt32LE(++id, 4); B.writeInt32LE(t, 8); B.write(b, 12); s.write(B) }
pk(3, pw); s.on('data', d => { for (let p = 0; p + 14 <= d.length; p += 4 + d.readInt32LE(p)) { const m = d.toString('utf8', p + 12, p + 2 + d.readInt32LE(p)); if (m) console.log(m) } })
let i = 0; const t = setInterval(() => { if (i >= cmds.length) { clearInterval(t); setTimeout(() => s.end(), 150); return } pk(2, cmds[i++]) }, 60)
