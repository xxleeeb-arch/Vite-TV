import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/bridge'
import type { DesktopBridge } from '../shared/bridge'

const bridge: DesktopBridge = {
  http: (url, init) => ipcRenderer.invoke(IPC.http, url, init),
  fetchText: (url) => ipcRenderer.invoke(IPC.fetchText, url),
  pickTextFile: (accept) => ipcRenderer.invoke(IPC.pickTextFile, accept),
  storage: {
    getItem: (key) => ipcRenderer.invoke(IPC.storageGet, key),
    setItem: (key, value) => ipcRenderer.invoke(IPC.storageSet, key, value),
    removeItem: (key) => ipcRenderer.invoke(IPC.storageRemove, key),
  },
}

contextBridge.exposeInMainWorld('mediaHub', bridge)
