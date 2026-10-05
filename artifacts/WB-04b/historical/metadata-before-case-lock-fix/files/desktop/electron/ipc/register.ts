import type { IpcMainInvokeEvent, WebContents } from 'electron';
import { IPC_CHANNELS, correlationId, failure } from '../../shared/ipc-contract.ts';
import { createDispatcher, createExecutionBudget, type StatusHandler } from './dispatcher.ts';
import { isTrustedSender } from './sender.ts';

export const applicationStatus: StatusHandler = () => ({
  application: 'case-redactor', ipcVersion: 1, core: 'not-connected',
});

export function installWindowIpc(contents: WebContents, trustedUrl: string, handler: StatusHandler = applicationStatus): void {
  const budget = createExecutionBudget();
  let dispatcher = createDispatcher(handler, budget);
  const route = (kind: 'request' | 'cancel') => async (event: IpcMainInvokeEvent, raw: unknown) => {
    if (!isTrustedSender(event, contents, trustedUrl)) return failure(correlationId(raw), 'FORBIDDEN');
    return await dispatcher[kind](raw);
  };
  contents.ipc.handle(IPC_CHANNELS.request, route('request'));
  contents.ipc.handle(IPC_CHANNELS.cancel, route('cancel'));
  // Reset only after a new main document commits, never for an attempted/blocked navigation.
  contents.on('did-navigate', () => {
    dispatcher.dispose();
    dispatcher = createDispatcher(handler, budget);
  });
  contents.on('render-process-gone', () => dispatcher.dispose());
  contents.once('destroyed', () => dispatcher.dispose());
}
