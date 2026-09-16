import { contextBridge, ipcRenderer } from 'electron';
import { createBridge } from '../shared/ipc-client.ts';
import { createWorkspaceBridge } from '../shared/workspace-client.ts';

contextBridge.exposeInMainWorld('caseRedactor', createBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
contextBridge.exposeInMainWorld('caseWorkspace', createWorkspaceBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
