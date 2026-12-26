const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("openERPDesktop", {
  guestMenu:(enabled,token,id)=>ipcRenderer.invoke("guest-menu",enabled,token,id),
  savedSession:(action,value)=>ipcRenderer.invoke("saved-session",action,value),
  execute: (token, action, params) =>
    ipcRenderer.invoke("workspace", token, action, params),
  openWeb: (route) => ipcRenderer.invoke("web", route),
});
