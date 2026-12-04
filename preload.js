const { contextBridge, ipcRenderer } = require('electron');

const desktopAPI = {
  loadDatabase: () => ipcRenderer.invoke('database-load'),
  saveDatabase: (key, value) => ipcRenderer.invoke('database-save', key, value),
  saveDatabaseBatch: entries => ipcRenderer.invoke('database-save-batch', entries),
  importLegacyDatabase: payload => ipcRenderer.invoke('database-import-legacy', payload),
  openExternal: url => ipcRenderer.invoke('open-external', String(url || '')),
  openWhatsApp: url => ipcRenderer.invoke('open-whatsapp', String(url || '')),
  silentPrint: () => ipcRenderer.invoke('silent-print'),
  saveBackup: payload => ipcRenderer.invoke('save-backup', payload),
  restoreBackup: () => ipcRenderer.invoke('restore-backup'),
  selectBackupFolder: () => ipcRenderer.invoke('select-backup-folder'),
  openBackupFolder: () => ipcRenderer.invoke('open-backup-folder'),
  verifyPin: pin => ipcRenderer.invoke('verify-pin', String(pin || '')),
  changePin: pin => ipcRenderer.invoke('change-pin', String(pin || ''))
};
contextBridge.exposeInMainWorld('sardarDesktop', desktopAPI);
contextBridge.exposeInMainWorld('electronAPI', desktopAPI);
