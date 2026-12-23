'use strict'
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('zolla', { send: (t, v) => ipcRenderer.send('bot', { t, ...(v && typeof v === 'object' && t === 'connect' ? v : { v }) }), on: f => ipcRenderer.on('bot', (e, m) => f(m)), cfg: v => ipcRenderer.invoke('cfg', v), open: u => ipcRenderer.invoke('open', u), accounts: () => ipcRenderer.invoke('accounts'), logout: () => ipcRenderer.invoke('logout'), schematic: () => ipcRenderer.invoke('schematic') })
