"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("__T012_SECURITY_ACCEPTANCE__", {
  contextIsolated: process.contextIsolated === true,
  sandboxed: process.sandboxed === true
});
