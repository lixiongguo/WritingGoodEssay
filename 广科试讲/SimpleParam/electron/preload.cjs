const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  listModels: () => ipcRenderer.invoke("models:list"),
  readObj: (name) => ipcRenderer.invoke("models:read", name),
});
