import type { App, BrowserWindow } from 'electron';
type OwnedProcessService={close():Promise<void>};
const sessions=new Set<OwnedProcessService>();
let installed=false,draining=false,drained=false;

// Keep Main alive until owned Jobs and temporary grants have been reclaimed.
export function bindSidecarLifetime(app:App,window:BrowserWindow,service:OwnedProcessService):void {
  sessions.add(service);
  const close=async()=>{try {await service.close();}finally {sessions.delete(service);}};
  window.once('closed',()=>{void close();});
  if(installed)return;installed=true;
  app.on('before-quit',event=>{
    if(drained||(!draining&&sessions.size===0))return;
    event.preventDefault();if(draining)return;draining=true;
    void Promise.allSettled([...sessions].map(service=>service.close())).then(()=>{drained=true;app.quit();});
  });
}
