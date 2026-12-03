'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const themeArg = process.argv.find((arg) => arg.startsWith('--mdboard-theme='));

const api = {
  theme: themeArg ? themeArg.split('=')[1] : 'dark',

  getState: () => ipcRenderer.invoke('app:state'),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  setFolder: (rootPath) => ipcRenderer.invoke('folder:set', rootPath),
  scan: () => ipcRenderer.invoke('docs:scan'),
  readFile: (relPath) => ipcRenderer.invoke('docs:read', relPath),
  revealInFolder: (relPath) => ipcRenderer.invoke('docs:reveal', relPath),
  openInEditor: (relPath) => ipcRenderer.invoke('docs:openExternal', relPath),
  openUrl: (url) => ipcRenderer.invoke('docs:openUrl', url),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  markSeen: (relPath, mtimeMs) => ipcRenderer.invoke('seen:mark', { relPath, mtimeMs }),
  markAllSeen: (entries) => ipcRenderer.invoke('seen:markAll', entries),
  resetSeen: () => ipcRenderer.invoke('seen:reset'),
  quit: () => ipcRenderer.invoke('app:quit'),

  onDocsChanged: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('docs:changed', handler);
    return () => ipcRenderer.removeListener('docs:changed', handler);
  },
  onWatchStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('watch:status', handler);
    return () => ipcRenderer.removeListener('watch:status', handler);
  },
};

contextBridge.exposeInMainWorld('mdboard', api);
