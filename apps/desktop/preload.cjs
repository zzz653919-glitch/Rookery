// Runs before the Mateo page, isolated from it. The page only learns that it is inside the desktop app (so it can
// register this device and use native notifications); it gets no access to Node.js, files or the system.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mateoApp', Object.freeze({
  shell: 'desktop',
  platform: process.platform, // 'win32' | 'darwin' | 'linux'
  retry: (to) => ipcRenderer.invoke('mateo:retry', String(to || '')),
}));
