import * as electron from 'electron';
import type { BrowserWindow } from 'electron';
import { correlationId } from '../../shared/ipc-contract.ts';
import { releaseChannel, releaseFailure } from '../../shared/release-contract.ts';
import type { CaseChannel } from '../case/register.ts';
import type { CaseSessionRegistry } from '../case/session-registry.ts';
import { isTrustedSender } from '../ipc/sender.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { createReleaseController, type ReleaseController } from './release-controller.ts';

export interface ReleaseChannel {
  session: CaseSessionRegistry;
  controller: ReleaseController;
}

/** A release channel joins the existing case session; a second registry would
 * let an old-case publication answer after the workspace channel switched. */
export function nativeReleaseChannel(store: WorkspaceStore, caseChannel: CaseChannel,
  roots: { installRoot: string; recoveryRoot: string }): ReleaseChannel {
  const controller = createReleaseController({ store, session: caseChannel.session,
    caseController: caseChannel.controller, ...roots, enforceLegacyReadOnly: true,
    writeClipboardText: publishRoot => electron.clipboard.writeText(publishRoot) });
  caseChannel.session.join(() => controller.cancelActive(), () => controller.reclaim());
  return { session: caseChannel.session, controller };
}

export function installReleaseIpc(window: BrowserWindow, trustedUrl: string,
  channel: Pick<ReleaseChannel, 'controller'>): void {
  const contents = window.webContents;
  let generation = 0;
  const invalidate = () => { generation++; channel.controller.cancelActive(); };
  contents.on('did-navigate', invalidate);
  contents.on('did-navigate-in-page', invalidate);
  contents.on('render-process-gone', invalidate);
  contents.once('destroyed', invalidate);
  contents.ipc.handle(releaseChannel, async (event, raw: unknown) => {
    if (!isTrustedSender(event, contents, trustedUrl))
      return releaseFailure(correlationId(raw), 'FORBIDDEN');
    const start = generation;
    return await channel.controller.handle(raw,
      () => !contents.isDestroyed() && generation === start);
  });
}
