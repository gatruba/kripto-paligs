const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settings', {
  all: () => ipcRenderer.sendSync('settings-get'),
  set: (key, value) => ipcRenderer.sendSync('settings-set', key, value),
  data: () => ipcRenderer.sendSync('data-get'),
  setData: (key, value) => ipcRenderer.send('data-set', key, value),
  onChange: (cb) => ipcRenderer.on('settings-changed', (_e, k, v) => cb(k, v)),
  phoneInfo: () => ipcRenderer.invoke('phone-info'),
});

contextBridge.exposeInMainWorld('net', {
  getText: async (url) => {
    const r = await ipcRenderer.invoke('fetch-json', url);
    if (!r.ok) { const err = new Error('HTTP ' + r.status); err.status = r.status; throw err; }
    return r.text;
  },
  getJSON: async (url) => {
    const r = await ipcRenderer.invoke('fetch-json', url);
    if (!r.ok) {
      const err = new Error('HTTP ' + r.status + ' ' + String(r.text).slice(0, 200));
      err.status = r.status;
      throw err;
    }
    return JSON.parse(r.text);
  },
});
