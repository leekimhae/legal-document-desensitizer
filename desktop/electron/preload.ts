import { contextBridge, ipcRenderer } from 'electron';
import { createBridge } from '../shared/ipc-client.ts';
import { createWorkspaceBridge } from '../shared/workspace-client.ts';
import { createCaseBridge } from '../shared/case-client.ts';

// Each bridge is a frozen object, so the renderer gets a fixed set of methods and
// cannot add one - the preload is the only place a channel name appears.
// WB-02 adds the third: the status bridge, the workspace bridge, and the case
// channel's own actions.  `docs/WB-01-验收.md` and §3.1 of the design both said
// "2" and are corrected in the same change; the `preload-surface` probe reads the
// count off this file rather than being told it.
contextBridge.exposeInMainWorld('caseRedactor', createBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
contextBridge.exposeInMainWorld('caseWorkspace', createWorkspaceBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
contextBridge.exposeInMainWorld('caseActions', createCaseBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
