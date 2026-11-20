import type { App, BrowserWindow } from 'electron';
type OwnedProcessService={close():Promise<void>};
type Close = () => Promise<void>;
const lifetimes = new WeakMap<App, Set<Close>>();

// Keep Main alive until owned Jobs and temporary grants have been reclaimed.
export function bindSidecarLifetime(app:App,window:BrowserWindow,service:OwnedProcessService):void {
  let sessions = lifetimes.get(app);
  if (!sessions) {
    const appSessions = new Set<Close>();
    sessions = appSessions;
    lifetimes.set(app, sessions);
    let draining = false, drained = false;
    app.on('before-quit', event => {
      if (drained || (!draining && appSessions.size === 0)) return;
      event.preventDefault();
      if (draining) return;
      draining = true;
      void Promise.allSettled([...appSessions].map(close => close())).then(() => {
        drained = true;
        app.quit();
      });
    });
  }
  const appSessions = sessions;
  let closing:Promise<void>|undefined;
  const close = () => closing ??= (async () => {
    try { await service.close(); }
    finally { appSessions.delete(close); }
  })();
  sessions.add(close);
  window.once('closed', () => { void close().catch(() => {}); });
}
