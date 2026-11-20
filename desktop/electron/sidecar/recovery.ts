import { hostEventSchema, type HostTransport } from './host-transport.ts';
import { SidecarError } from './supervisor.ts';

export type RecoveryOptions = { signal?: AbortSignal; recoverWorkspaces?: boolean };

// Bound the caller even if an I/O dependency takes longer to acknowledge cancellation.
export async function untilRecoveryAbort<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let onAbort: () => void = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try { return await Promise.race([cancelled, run()]); }
  finally { signal.removeEventListener('abort', onAbort); }
}

export function recoverNativeHost(host: HostTransport, installRoot: string, recoveryRoot: string,
  watchdogMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let recovered = false, failed = false;
    const fail = () => { failed = true; host.terminate(); };
    const onMessage = (raw: unknown) => {
      const parsed = hostEventSchema.safeParse(raw);
      if (!parsed.success || parsed.data.event !== 'recovered' || recovered) { fail(); return; }
      recovered = true;
      host.close();
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      host.off('message', onMessage);
      host.off('fault', fail);
      host.off('close', onClose);
    };
    const onClose = (code: number | null) => {
      cleanup();
      if (code === 0 && recovered && !failed) resolve();
      else reject(new SidecarError('TRANSPORT_ERROR'));
    };
    const onAbort = () => {
      cleanup();
      try { host.terminate(true); } catch { /* The interrupted recovery still fails closed. */ }
      finally { reject(new SidecarError('CANCELLED')); }
    };
    const timer = setTimeout(fail, watchdogMs);
    host.on('message', onMessage);
    host.on('fault', fail);
    host.on('close', onClose);
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) { onAbort(); return; }
    try { host.send({ protocolVersion: 1, type: 'host.recover', installRoot, recoveryRoot }); }
    catch { fail(); }
  });
}
