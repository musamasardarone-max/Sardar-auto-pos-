const { app, BrowserWindow, dialog, shell, ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const crypto = require('crypto');
const Database = require('better-sqlite3');

let appDatabase = null;
let mainWindow = null;
function initializeDatabase() {
  const dbPath = path.join(app.getPath('userData'), 'sardar-autos.sqlite3');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  appDatabase = new Database(dbPath);
  appDatabase.pragma('journal_mode = WAL');
  appDatabase.pragma('synchronous = FULL');
  appDatabase.pragma('foreign_keys = ON');
  appDatabase.pragma('busy_timeout = 5000');
  appDatabase.exec(`
    CREATE TABLE IF NOT EXISTS app_data (
      data_key TEXT PRIMARY KEY,
      json_value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_meta (
      meta_key TEXT PRIMARY KEY,
      meta_value TEXT NOT NULL
    );
  `);
  const integrity = appDatabase.pragma('quick_check', { simple: true });
  if (integrity !== 'ok') throw new Error(`SQLite integrity check failed: ${integrity}`);
  appDatabase.prepare(`INSERT INTO app_meta(meta_key,meta_value) VALUES('schema_version','2')
    ON CONFLICT(meta_key) DO UPDATE SET meta_value=excluded.meta_value`).run();
}

const DATA_KEYS = new Set(['vehiclesDB', 'salesDB', 'itemPricesDB', 'auditLog', 'recycleBin']);
function encryptStoredValue(value) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable; encrypted database write refused.');
  return 'enc:v1:' + safeStorage.encryptString(value).toString('base64');
}
function decryptStoredValue(value) {
  if (String(value).startsWith('enc:v1:')) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable; encrypted database cannot be opened.');
    return safeStorage.decryptString(Buffer.from(String(value).slice(7), 'base64'));
  }
  // One-time compatibility path for a plaintext SQLite file created by an early test build.
  return String(value);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) { app.quit(); }


const BACKUP_ROOT = () => path.join(app.getPath('documents'), 'Sardar Autos Backups');
const CONFIG_FILE = () => path.join(app.getPath('userData'), 'desktop-config.json');
const PIN_FILE = () => path.join(app.getPath('userData'), 'lock-pin.dat');

function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8')); } catch (_) { return {}; }
}
function writeConfig(config) {
  fs.mkdirSync(path.dirname(CONFIG_FILE()), { recursive: true });
  fs.writeFileSync(CONFIG_FILE(), JSON.stringify(config, null, 2), { mode: 0o600 });
}
function backupDirectory() {
  const configured = readConfig().backupDirectory;
  return configured && path.isAbsolute(configured) ? configured : BACKUP_ROOT();
}
function logError(label, error) {
  try {
    const dir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'sardar-autos.log'), `[${new Date().toISOString()}] ${label}: ${error?.stack || error?.message || String(error)}\n`, { mode: 0o600 });
  } catch (_) {}
}

function safeDateParts(date = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const o = Object.fromEntries(p.map(x => [x.type, x.value]));
  return { day: `${o.year}-${o.month}-${o.day}`, month: `${o.year}-${o.month}` };
}

ipcMain.handle('database-load', async () => {
  try {
    if (!appDatabase) throw new Error('Database is not initialized.');
    const rows = appDatabase.prepare('SELECT data_key, json_value FROM app_data').all();
    const result = {};
    for (const row of rows) {
      const decoded = decryptStoredValue(row.json_value);
      result[row.data_key] = JSON.parse(decoded);
      if (!String(row.json_value).startsWith('enc:v1:')) {
        appDatabase.prepare('UPDATE app_data SET json_value=?, updated_at=? WHERE data_key=?').run(encryptStoredValue(decoded), new Date().toISOString(), row.data_key);
      }
    }
    return { ok: true, data: result };
  } catch (error) { logError('SQLite load', error); return { ok: false, error: String(error.message || error) }; }
});

ipcMain.handle('database-save', async (_event, key, value) => {
  try {
    if (!appDatabase) throw new Error('Database is not initialized.');
    if (!DATA_KEYS.has(key)) throw new Error('Unsupported database key.');
    const json = JSON.stringify(value);
    if (typeof json !== 'string') throw new Error('Invalid database value.');
    const encryptedJson = encryptStoredValue(json);
    appDatabase.prepare(`INSERT INTO app_data(data_key,json_value,updated_at) VALUES(?,?,?)
      ON CONFLICT(data_key) DO UPDATE SET json_value=excluded.json_value, updated_at=excluded.updated_at`)
      .run(key, encryptedJson, new Date().toISOString());
    return { ok: true };
  } catch (error) { logError('SQLite save', error); return { ok: false, error: String(error.message || error) }; }
});

ipcMain.handle('database-save-batch', async (_event, entries) => {
  try {
    if (!appDatabase) throw new Error('Database is not initialized.');
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > DATA_KEYS.size) throw new Error('Invalid database batch.');
    const prepared = entries.map(entry => {
      if (!entry || !DATA_KEYS.has(entry.key)) throw new Error('Unsupported database key in batch.');
      const json = JSON.stringify(entry.value);
      if (typeof json !== 'string') throw new Error(`Invalid value for ${entry.key}.`);
      return { key: entry.key, value: encryptStoredValue(json) };
    });
    const upsert = appDatabase.prepare(`INSERT INTO app_data(data_key,json_value,updated_at) VALUES(?,?,?)
      ON CONFLICT(data_key) DO UPDATE SET json_value=excluded.json_value, updated_at=excluded.updated_at`);
    const now = new Date().toISOString();
    appDatabase.transaction(rows => { for (const row of rows) upsert.run(row.key, row.value, now); })(prepared);
    return { ok: true, saved: prepared.length, atomic: true };
  } catch (error) { logError('SQLite batch save', error); return { ok: false, error: String(error.message || error) }; }
});

ipcMain.handle('database-import-legacy', async (_event, payload) => {
  try {
    if (!appDatabase || !payload || typeof payload !== 'object') throw new Error('Invalid legacy data.');
    const insert = appDatabase.prepare('INSERT OR IGNORE INTO app_data(data_key,json_value,updated_at) VALUES(?,?,?)');
    const tx = appDatabase.transaction(data => {
      for (const [key, value] of Object.entries(data)) {
        if (!DATA_KEYS.has(key) || value === undefined) continue;
        insert.run(key, encryptStoredValue(JSON.stringify(value)), new Date().toISOString());
      }
      appDatabase.prepare(`INSERT INTO app_meta(meta_key,meta_value) VALUES('legacy_import_v1','done') ON CONFLICT(meta_key) DO NOTHING`).run();
    });
    tx(payload);
    return { ok: true };
  } catch (error) { logError('SQLite legacy import', error); return { ok: false, error: String(error.message || error) }; }
});

ipcMain.handle('select-backup-folder', async () => {
  const result = await dialog.showOpenDialog({ title: 'Select Sardar Autos Backup Folder', properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
  const folder = result.filePaths[0];
  fs.mkdirSync(folder, { recursive: true });
  writeConfig({ ...readConfig(), backupDirectory: folder });
  await shell.openPath(folder);
  return { ok: true, folderPath: folder };
});

ipcMain.handle('open-backup-folder', async () => {
  const folder = backupDirectory();
  fs.mkdirSync(folder, { recursive: true });
  const error = await shell.openPath(folder);
  return error ? { ok: false, error } : { ok: true, folderPath: folder };
});

function pruneOldBackups(folder, keepCount) {
  if (!keepCount) return;
  try {
    const files = fs.readdirSync(folder)
      .filter(name => name.toLowerCase().endsWith('.json'))
      .map(name => ({ name, full: path.join(folder, name), mtime: fs.statSync(path.join(folder, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const item of files.slice(keepCount)) fs.rmSync(item.full, { force: true });
  } catch (error) { logError('Backup retention cleanup', error); }
}

ipcMain.handle('save-backup', async (_event, payload) => {
  try {
    if (!payload || !Array.isArray(payload.vehiclesDB) || !Array.isArray(payload.salesDB) || !payload.itemPricesDB || typeof payload.itemPricesDB !== 'object') {
      return { ok: false, error: 'Backup data is incomplete.' };
    }
    const now = new Date();
    const { day, month } = safeDateParts(now);
    const type = ['daily', 'monthly', 'manual', 'emergency'].includes(payload.type) ? payload.type : 'manual';
    const folder = path.join(backupDirectory(), type === 'monthly' ? 'Monthly' : type === 'daily' ? 'Daily' : 'Manual');
    fs.mkdirSync(folder, { recursive: true });
    const stamp = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(now).replace(/[ :]/g, '-');
    const base = type === 'daily' ? `SardarAutos_Daily_${day}` : type === 'monthly' ? `SardarAutos_Monthly_${month}` : `SardarAutos_${type}_${stamp}`;
    const filePath = path.join(folder, `${base}.json`);
    const backupPayload = { ...payload };
    delete backupPayload.type;
    let envelope;
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure storage is unavailable. Backup was not written in plaintext.');
    }
    envelope = { app: 'Sardar Autos & Oil Store Pro Suite', format: 2, encrypted: true, encryption: 'Electron safeStorage (Windows-user/device scoped)', createdAt: now.toISOString(), data: safeStorage.encryptString(JSON.stringify(backupPayload)).toString('base64') };
    const tempPath = `${filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(envelope, null, 2), { mode: 0o600 });
    fs.renameSync(tempPath, filePath);
    pruneOldBackups(folder, type === 'daily' ? 90 : type === 'monthly' ? 36 : 0);
    return { ok: true, filePath, encrypted: envelope.encrypted };
  } catch (error) { return { ok: false, error: String(error.message || error) }; }
});

ipcMain.handle('restore-backup', async () => {
  const picked = await dialog.showOpenDialog({ title: 'Choose Sardar Autos Backup', defaultPath: backupDirectory(), properties: ['openFile'], filters: [{ name: 'JSON Backup', extensions: ['json'] }] });
  if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
  try {
    const raw = JSON.parse(fs.readFileSync(picked.filePaths[0], 'utf8'));
    let data = raw;
    if (raw && raw.format === 2 && raw.encrypted === true) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable on this computer.');
      data = JSON.parse(safeStorage.decryptString(Buffer.from(raw.data, 'base64')));
    } else if (raw && raw.format === 2 && raw.data) data = raw.data;
    if (!data || (!Array.isArray(data) && !Array.isArray(data.vehiclesDB))) throw new Error('This file is not a valid Sardar Autos backup.');
    return { ok: true, data };
  } catch (error) { return { ok: false, error: String(error.message || error) }; }
});

ipcMain.handle('verify-pin', async (_event, pin) => {
  try {
    const file = PIN_FILE();
    const migrationMarker = path.join(app.getPath('userData'), 'pin-default-4132-v2.done');
    if (!fs.existsSync(migrationMarker)) {
      if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Windows secure storage unavailable.' };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.tmp`;
      fs.writeFileSync(temp, safeStorage.encryptString('4132'), { mode: 0o600 });
      fs.renameSync(temp, file);
      fs.writeFileSync(migrationMarker, new Date().toISOString(), { mode: 0o600 });
    }
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Secure storage unavailable.' };
    const saved = safeStorage.decryptString(fs.readFileSync(file));
    return { ok: saved === String(pin), isDefault: saved === '4132' };
  } catch (error) { logError('PIN verification', error); return { ok: false, error: 'PIN verification failed.' }; }
});
ipcMain.handle('change-pin', async (_event, pin) => {
  try {
    if (!/^\d{4}$/.test(String(pin))) return { ok: false, error: 'PIN must be four digits.' };
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Windows secure storage unavailable.' };
    fs.mkdirSync(path.dirname(PIN_FILE()), { recursive: true });
    fs.writeFileSync(PIN_FILE(), safeStorage.encryptString(String(pin)), { mode: 0o600 });
    return { ok: true };
  } catch (error) { return { ok: false, error: String(error.message || error) }; }
});

ipcMain.handle('open-whatsapp', async (_event, url) => {
  try {
    const parsed = new URL(String(url || '').trim());
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'web.whatsapp.com') return { ok: false, error: 'WhatsApp Web URL not allowed.' };
    if (process.platform === 'win32') {
      const candidates = [path.join(process.env.PROGRAMFILES || '', 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(process.env['PROGRAMFILES(X86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')];
      const chrome = candidates.find(p => fs.existsSync(p));
      if (chrome) { await new Promise((resolve, reject) => execFile(chrome, [parsed.toString()], { windowsHide: true }, e => e ? reject(e) : resolve())); return { ok: true, browser: 'chrome' }; }
    }
    await shell.openExternal(parsed.toString()); return { ok: true, browser: 'default' };
  } catch (error) { return { ok: false, error: String(error.message || error) }; }
});
ipcMain.handle('open-external', async (_event, url) => {
  try {
    const parsed = new URL(String(url || '').trim());
    const allowed = parsed.protocol === 'https:' && ['wa.me', 'web.whatsapp.com', 'www.whatsapp.com', 'whatsapp.com'].includes(parsed.hostname);
    if (!allowed) return { ok: false, error: 'External link not allowed.' };
    await shell.openExternal(parsed.toString()); return { ok: true };
  } catch (error) { return { ok: false, error: String(error.message || error) }; }
});
ipcMain.handle('silent-print', async event => new Promise(resolve => {
  try { event.sender.print({ silent: true, printBackground: true, pageSize: { width: 148000, height: 210000 } }, (success, failureReason) => resolve({ ok: !!success, error: failureReason || null })); }
  catch (error) { resolve({ ok: false, error: String(error.message || error) }); }
}));

async function createShutdownBackup() {
  try {
    if (!appDatabase) return { ok: false, error: 'Database is not initialized.' };
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Windows secure storage unavailable; encrypted shutdown backup was not created.' };
    const rows = appDatabase.prepare('SELECT data_key, json_value FROM app_data').all();
    const data = {};
    for (const row of rows) data[row.data_key] = JSON.parse(decryptStoredValue(row.json_value));
    if (!Array.isArray(data.vehiclesDB) || !Array.isArray(data.salesDB) || !data.itemPricesDB || typeof data.itemPricesDB !== 'object') {
      return { ok: false, error: 'Database does not yet contain a complete backup snapshot.' };
    }
    const now = new Date();
    const { day } = safeDateParts(now);
    const folder = path.join(backupDirectory(), 'Manual');
    fs.mkdirSync(folder, { recursive: true });
    const stamp = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(now).replace(/[ :]/g, '-');
    const filePath = path.join(folder, `SardarAutos_Shutdown_${stamp}.json`);
    const envelope = { app: 'Sardar Autos & Oil Store Pro Suite', format: 2, encrypted: true, encryption: 'Electron safeStorage (Windows-user/device scoped)', createdAt: now.toISOString(), data: safeStorage.encryptString(JSON.stringify({ ...data, exportedAt: now.toISOString(), backupType: 'shutdown', backupDay: day })).toString('base64') };
    const tempPath = `${filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(envelope, null, 2), { mode: 0o600 });
    fs.renameSync(tempPath, filePath);
    const shutdownFiles = fs.readdirSync(folder).filter(name => name.startsWith('SardarAutos_Shutdown_') && name.endsWith('.json'))
      .map(name => ({ name, mtime: fs.statSync(path.join(folder, name)).mtimeMs })).sort((a,b) => b.mtime-a.mtime);
    for (const old of shutdownFiles.slice(30)) fs.rmSync(path.join(folder, old.name), { force: true });
    return { ok: true, filePath };
  } catch (error) { logError('Shutdown backup', error); return { ok: false, error: String(error.message || error) }; }
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

function createWindow() {
  const win = new BrowserWindow({ width: 1400, height: 900, minWidth: 1000, minHeight: 650, show: false, autoHideMenuBar: true, backgroundColor: '#f5f7fc', webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') } });
  mainWindow = win;
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  win.webContents.setWindowOpenHandler(({ url }) => {
    try { const u = new URL(url); if (u.protocol === 'https:' && ['web.whatsapp.com','whatsapp.com','www.whatsapp.com','wa.me'].includes(u.hostname)) shell.openExternal(u.toString()).catch(() => {}); } catch (_) {}
    return { action: 'deny' };
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.alt || input.control) && !input.shift && input.key.toLowerCase() === 'r') { event.preventDefault(); win.webContents.reloadIgnoringCache(); }
  });
  win.webContents.on('did-finish-load', () => setTimeout(() => {
    if (win.isDestroyed()) return;
    win.webContents.executeJavaScript(`(() => { try { document.body.classList.add('app-locked'); const s=document.getElementById('startLockScreen'); if(s)s.style.display='flex'; ['lock1','lock2','lock3','lock4'].forEach(id=>{const e=document.getElementById(id);if(e)e.value='';}); const f=document.getElementById('lock1');if(f){window.focus();f.focus();} } catch(e){} })()`).catch(() => {});
  }, 120));
  win.webContents.on('will-navigate', (event, url) => { try { const u = new URL(url); if (u.protocol === 'https:' && ['web.whatsapp.com','whatsapp.com','www.whatsapp.com','wa.me'].includes(u.hostname)) { event.preventDefault(); shell.openExternal(u.toString()).catch(() => {}); } } catch (_) {} });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.show());
  let closeApproved = false;
  let closeInProgress = false;
  win.on('close', event => {
    if (closeApproved || win.isDestroyed()) return;
    const choice = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Yes', 'No'], defaultId: 1, cancelId: 1, title: 'Sardar Autos & Oil Store', message: 'Are you sure you want to close?', detail: 'A final encrypted backup will be created before closing.' });
    if (choice !== 0) { event.preventDefault(); return; }
    event.preventDefault();
    if (closeInProgress) return;
    closeInProgress = true;
    (async () => {
      try {
        // Flush the synchronous UI cache to SQLite as one transaction before the final backup.
        const flush = await win.webContents.executeJavaScript(`(async()=>{try{if(!window.sardarDesktop?.saveDatabaseBatch)return {ok:false,error:'Database bridge unavailable'};const data=[{key:'vehiclesDB',value:JSON.parse(localStorage.getItem('sardar_v4_db')||'[]')},{key:'salesDB',value:JSON.parse(localStorage.getItem('sardar_sales_db')||'[]')},{key:'itemPricesDB',value:JSON.parse(localStorage.getItem('sardar_item_prices_db')||'{}')},{key:'auditLog',value:JSON.parse(localStorage.getItem('sardar_audit_log')||'[]')},{key:'recycleBin',value:JSON.parse(localStorage.getItem('sardar_recycle_bin')||'[]')}];return await window.sardarDesktop.saveDatabaseBatch(data);}catch(e){return {ok:false,error:String(e)}}})()`);
        if (!flush?.ok) {
          const decision = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Close Anyway', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Database Save Warning', message: 'The latest screen data could not be fully saved to SQLite.', detail: String(flush?.error || 'Unknown save error') });
          if (decision !== 0) { closeInProgress = false; return; }
        }
        const backup = await createShutdownBackup();
        if (!backup.ok) {
          const decision = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Close Anyway', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Backup Warning', message: 'The final encrypted shutdown backup could not be created.', detail: String(backup.error || 'Unknown backup error') });
          if (decision !== 0) { closeInProgress = false; return; }
        }
      } catch (error) {
        logError('Close workflow', error);
        const decision = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Close Anyway', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Close Warning', message: 'A final save/backup step failed.', detail: String(error.message || error) });
        if (decision !== 0) { closeInProgress = false; return; }
      }
      closeApproved = true;
      win.destroy();
    })();
  });
}
process.on('uncaughtException', error => logError('Uncaught exception', error));
process.on('unhandledRejection', error => logError('Unhandled rejection', error));

app.whenReady().then(() => { if (!gotSingleInstanceLock) return; initializeDatabase(); createWindow(); app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); }).catch(error => { logError('Application startup', error); dialog.showErrorBox('Sardar Autos — Startup Error', `The application could not start safely.\n\n${error.message || error}`); app.quit(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
