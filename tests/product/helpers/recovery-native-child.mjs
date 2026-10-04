import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../../desktop/electron/workspace/workspace-store.ts';
import { withCaseLock } from '../../../desktop/electron/case/commit-store.ts';
import { openReleaseRecoveryEngineSession } from '../../../desktop/electron/release/release-recovery-engine-session.ts';

let text = ''; for await (const chunk of process.stdin) text += chunk;
const config = JSON.parse(text);
const store = new WorkspaceStore(config.internal, '0.1.0');
let pid = null;
const deps = { store, installRoot: process.cwd(), recoveryRoot: config.recoveryRoot,
  caseController: { withReleasePointerScope: (workspaceId, body) => withCaseLock(config.caseRoot,
    broker => body({ broker, workspaceId, signal: new AbortController().signal })) },
  collectSecret: async () => Buffer.from('wb04b-native-synthetic-secret'),
  onStage: (stage, startedPid) => {
    if (stage === 'started') pid = startedPid;
    process.stdout.write(JSON.stringify({ stage, pid }) + '\n');
    if (stage === 'staged' && config.mode === 'write-interruption') {
      if (!Number.isInteger(pid) || pid <= 0) throw Error('OWNED_PID_MISSING');
      process.kill(pid);
    }
  },
};
const lifetime = new AbortController();
const engine = await openReleaseRecoveryEngineSession(deps, config.workspaceId, lifetime.signal);
try {
  const grant = await engine.confirm({ protocolVersion: 1, action: 'recovery.confirm', requestId: randomUUID(),
    workspaceId: config.workspaceId, actor: 'lawyer-001', warningSha256: engine.warning.warningSha256,
    warningText: engine.warning.warningText }, lifetime.signal);
  const input = { protocolVersion: 1, action: 'recovery.run', requestId: randomUUID(), workspaceId: config.workspaceId,
    clientToken: randomUUID(), grantId: grant.grantId };
  process.stdout.write(JSON.stringify({ input }) + '\n');
  try {
    await engine.run(input, lifetime.signal);
    if (config.mode !== 'ack-lost') throw Error('INTERRUPTION_WAS_NOT_REACHED');
    if (!(await engine.reclaim())) throw Error('CLEANUP_FAILED');
    // The caller receives no success receipt from this Main process.
    process.exit(23);
  } catch (error) {
    if (config.mode !== 'write-interruption' || !['TRANSPORT_ERROR', 'CANCELLED'].includes(error.code)) throw error;
    process.stdout.write(JSON.stringify({ refused: error.code }) + '\n');
  }
} finally { engine.cancel(); if (!(await engine.reclaim())) throw Error('CLEANUP_FAILED'); }
