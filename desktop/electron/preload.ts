import { contextBridge, ipcRenderer } from 'electron';
import { createBridge } from '../shared/ipc-client.ts';
import { createWorkspaceBridge } from '../shared/workspace-client.ts';
import { createProjectBridge } from '../shared/project-contract.ts';
import { createCaseBridge } from '../shared/case-client.ts';
import { createReleaseBridge } from '../shared/release-client.ts';
import { createArtifactRestoreBridge } from '../shared/artifact-restore-contract.ts';

// Each bridge is a frozen object, so the renderer gets a fixed set of methods and
// cannot add one - the preload is the only place a channel name appears.
// The fourth bridge carries the release actions, with the same fixed surface.
contextBridge.exposeInMainWorld('caseRedactor', createBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
contextBridge.exposeInMainWorld('caseWorkspace', createWorkspaceBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
contextBridge.exposeInMainWorld('caseProjects', createProjectBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
contextBridge.exposeInMainWorld('caseActions', createCaseBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
contextBridge.exposeInMainWorld('caseRelease', createReleaseBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
contextBridge.exposeInMainWorld('caseRestore', createArtifactRestoreBridge((channel, payload) => ipcRenderer.invoke(channel, payload)));
