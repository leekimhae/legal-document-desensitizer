"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("__ipcProbe", {
  request: (input) => electron.ipcRenderer.invoke("case-redactor:request:v1", input),
  cancel: (input) => electron.ipcRenderer.invoke("case-redactor:cancel:v1", input)
});
