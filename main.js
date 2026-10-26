'use strict';

const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const Store = require('./src/store');
const seed = require('./src/seed');

let win = null;
let store = null;

// Interface en français (format des dates jj/mm/aaaa dans les champs date).
app.commandLine.appendSwitch('lang', 'fr');

// Renvoie { ok, data } ou { ok: false, error } pour que l'interface affiche des messages clairs.
const handle = (channel, fn) =>
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

function registerIpc() {
  handle('db', (method, payload) => {
    if (!Store.API.includes(method)) throw new Error(`Opération inconnue : ${method}`);
    return store[method](payload);
  });

  handle('app:info', () => ({ version: app.getVersion(), dataFile: store.file }));

  handle('file:save', async ({ defaultName, content, ext, label }) => {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: label, extensions: [ext] }],
    });
    if (canceled || !filePath) return null;
    // BOM UTF-8 pour qu'Excel affiche correctement les accents des CSV.
    fs.writeFileSync(filePath, (ext === 'csv' ? '﻿' : '') + content, 'utf8');
    return filePath;
  });

  handle('backup:import', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      filters: [{ name: 'Sauvegarde AggloStock', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length) return false;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    } catch {
      throw new Error("Ce fichier n'est pas une sauvegarde valide.");
    }
    store.restore(data);
    return true;
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1040,
    minHeight: 640,
    title: 'AggloStock — Gestion de stock',
    backgroundColor: '#f3f4f6',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
    if (input.type === 'keyDown' && input.key === 'F5') win.webContents.reload();
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    store = new Store(path.join(app.getPath('userData'), 'donnees-stock.json'), seed);
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
