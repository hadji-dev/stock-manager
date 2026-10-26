'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  db: (method, payload) => ipcRenderer.invoke('db', method, payload),
  info: () => ipcRenderer.invoke('app:info'),
  saveFile: opts => ipcRenderer.invoke('file:save', opts),
  importBackup: () => ipcRenderer.invoke('backup:import'),
});
