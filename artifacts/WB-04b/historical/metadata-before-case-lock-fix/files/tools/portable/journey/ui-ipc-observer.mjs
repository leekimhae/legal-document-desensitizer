// QA-only registration observation. Production handlers receive the original
// receiver, event and request; their returned object/rejection is never replaced.
const channels = new Map([
  ['case-redactor:case:v1', 'caseActions'],
  ['case-redactor:release:v1', 'caseRelease'],
  ['case-redactor:workspace:v1', 'caseWorkspace'],
]);
const installed = new WeakSet();

export function observeIpcRegistrations(ipc, { origin = () => null, record, registered = () => {} }) {
  if (installed.has(ipc)) throw new Error('IPC registrations already observed');
  const original = ipc.handle;
  if (typeof original !== 'function' || typeof record !== 'function') throw new TypeError('IPC handle and record are required');
  installed.add(ipc);
  ipc.handle = function (channel, handler) {
    if (!channels.has(channel)) return original.call(this, channel, handler);
    const result = original.call(this, channel, async function (event, raw, ...rest) {
      const context = origin();
      const row = { ipcChannel: channel, channel: channels.get(channel), action: raw?.action,
        request: raw, origin: context ? { ...context } : null };
      try {
        const response = await handler.call(this, event, raw, ...rest);
        row.response = response; record(row); return response;
      } catch (error) {
        row.error = error; record(row); throw error;
      }
    });
    registered(channel); return result;
  };
  let restored = false;
  return () => {
    if (restored) return;
    ipc.handle = original; installed.delete(ipc); restored = true;
  };
}
