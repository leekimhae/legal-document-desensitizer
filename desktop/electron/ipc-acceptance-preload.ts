// Separate acceptance entry only; the production preload never exports raw requests.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('__ipcProbe', {
  request: (input: unknown) => ipcRenderer.invoke('case-redactor:request:v1', input),
  cancel: (input: unknown) => ipcRenderer.invoke('case-redactor:cancel:v1', input),
});
