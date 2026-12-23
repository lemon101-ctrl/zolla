'use strict'
const { app, BrowserWindow, ipcMain, utilityProcess, safeStorage, shell, dialog } = require('electron'); const path = require('path'); const fs = require('fs'); const crypto = require('crypto')
let win; let bot; const U = () => app.getPath('userData'); const CFG = () => path.join(U(), 'settings.json')
const load = () => { try { return JSON.parse(fs.readFileSync(CFG(), 'utf8')) } catch { return {} } }; const save = v => fs.writeFileSync(CFG(), JSON.stringify({ ...load(), ...v }, null, 1))
function tokenKey() { const f = path.join(U(), 'key.bin'); if (!safeStorage.isEncryptionAvailable()) return crypto.randomBytes(32).toString('hex'); try { return safeStorage.decryptString(fs.readFileSync(f)) } catch { const k = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(f, safeStorage.encryptString(k)); return k } }
function startBot() {
  bot = utilityProcess.fork(path.join(__dirname, 'botproc.js'), [], { serviceName: 'Zolla bot' }); const me = bot; const c = load(); bot.postMessage({ t: 'boot', key: tokenKey(), authDir: path.join(U(), 'auth'), lang: c.lang || 'it', owner: c.owner })
  bot.on('message', m => { if (m.e === 'home') save({ home: m.v }); if (m.e === 'owner') save({ owner: m.v }); if (win && !win.isDestroyed()) win.webContents.send('bot', m) }); bot.on('exit', () => { if (bot === me && !app.quitting) { win?.webContents.send('bot', { t: 'ev', e: 'status', v: { state: 'off', why: 'bot process restarted' } }); startBot() } })
}
const OK = new Set(['connect', 'disconnect', 'lang', 'owner', 'command', 'pause', 'resume', 'manual', 'stop', 'watch'])
if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(() => {
  win = new BrowserWindow({ width: 1280, height: 800, minWidth: 860, minHeight: 560, backgroundColor: '#1c1916', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } })
  win.removeMenu(); win.loadFile(path.join(__dirname, 'index.html')); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault()); win.on('closed', () => { win = null; app.quit() }); startBot()
  ipcMain.on('bot', (e, m) => { if (OK.has(m?.t)) { if (m.t === 'connect') m.home = load().home; bot.postMessage(m) } }); ipcMain.handle('cfg', (e, v) => { if (v) save(v); const { key, ...c } = load(); return c })
  ipcMain.handle('open', (e, u) => { try { const h = new URL(u); if (h.protocol === 'https:' && /(^|\.)(microsoft\.com|live\.com|minecraft\.wiki)$/.test(h.hostname)) shell.openExternal(h.href) } catch {} })
  ipcMain.handle('logout', () => { bot.postMessage({ t: 'disconnect' }); fs.rmSync(path.join(U(), 'auth'), { recursive: true, force: true }) })
  ipcMain.handle('schematic', async () => { const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Schematic', extensions: ['schem', 'schematic'] }], properties: ['openFile'] }); if (r.canceled) return null; bot.postMessage({ t: 'schematic', v: r.filePaths[0] }); return path.basename(r.filePaths[0]) })
})
app.on('before-quit', () => { app.quitting = true; bot?.kill() })
