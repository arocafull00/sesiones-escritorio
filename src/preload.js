const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('panel', {
  onSessions: listener =>
    ipcRenderer.on('sessions', (_, rows) => listener(rows)),
  onMode: listener => ipcRenderer.on('mode', (_, mode) => listener(mode)),
  ready: () => ipcRenderer.send('ready'),
  open: id => ipcRenderer.send('open', id),
  resize: height => ipcRenderer.send('resize', height),
  hover: isInside => ipcRenderer.send('hover', isInside),
  toggle: () => ipcRenderer.send('toggle'),
  minimize: () => ipcRenderer.send('minimize'),
})
