import type { BrowserWindow } from 'electron';
import { correlationId } from '../../shared/ipc-contract.ts';
import { caseChannel, caseFailure } from '../../shared/case-contract.ts';
import { isTrustedSender } from '../ipc/sender.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { CaseSessionRegistry } from './session-registry.ts';
import { createCaseController, type CaseChannelOptions, type CaseController } from './case-controller.ts';

export interface CaseChannel {
  session: CaseSessionRegistry;
  controller: CaseController;
}

/** One registry for both new channels.  §4.11's point is that they share the
 *  session, not a queue: two registries would let one channel still answer for a
 *  case the other had already left.
 *
 *  The channel's engine dependencies are passed in rather than defaulted: a
 *  channel built without an `installRoot` can answer the read actions and will
 *  refuse the three write actions by name, which is a visible state rather than
 *  a silently degraded one. */
export function nativeCaseChannel(store: WorkspaceStore, options: CaseChannelOptions,
  session = new CaseSessionRegistry()): CaseChannel {
  store.activateProductStoragePolicy();
  const controller = createCaseController({ store, session, ...options,enforceLegacyReadOnly:true });
  session.join(() => controller.cancelActive(), () => controller.reclaim());
  return { session, controller };
}

/** Wires the case channel and the case switch into the window.
 *
 *  The navigation generation stays where it is and is not merged with the session
 *  epoch: they answer different questions ("did the page reload" versus "did the
 *  case change") and the recovery for each is different - a reload may be retried,
 *  a case change must cancel and reclaim first. */
export function installCaseIpc(window: BrowserWindow, trustedUrl: string, channel: CaseChannel): void {
  const contents = window.webContents;
  let generation = 0;
  const invalidate = () => { generation++; channel.controller.cancelActive(); };
  contents.on('did-navigate', invalidate);
  contents.on('render-process-gone', invalidate);
  contents.once('destroyed', invalidate);
  contents.ipc.handle(caseChannel, async (event, raw: unknown) => {
    if (!isTrustedSender(event, contents, trustedUrl)) return caseFailure(correlationId(raw), 'FORBIDDEN');
    const start = generation;
    return await channel.controller.handle(raw, () => !contents.isDestroyed() && generation === start);
  });
}

/** The switch, expressed as the registry's `prepare` step, for callers that know
 *  the next case id up front.  `installWorkspaceIpc` drives the same primitives
 *  directly, because there the id only exists once the workspace action has run. */
export function caseSwitchSteps(channel: CaseChannel, openNext: (workspaceId: string) => Promise<void>) {
  return { prepare: async (next: string) => {
    // The facts are recomputed from disk before the id changes, so a new case that
    // cannot be opened leaves the session on the old one instead of pointing at a
    // case nobody can read.
    await channel.controller.refresh(next);
    await openNext(next);
  } };
}
