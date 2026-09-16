import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const verifier = join(repoRoot, 'tools', 'verify-architecture-decisions.mjs');
const baselinePath = join(repoRoot, 'references', 'architecture', 'T00.5-architecture-decisions.json');
const reportPath = join(repoRoot, 'docs', 'research', 'T00.5-架构决策记录.md');

function verify(baseline = baselinePath, report = reportPath) {
  return spawnSync(process.execPath, [verifier, baseline, report], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

async function verifyMutatedBaseline(name, mutate) {
  const directory = await mkdtemp(join(tmpdir(), 't005-architecture-'));
  try {
    const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
    mutate(baseline);
    const mutatedPath = join(directory, `${name}.json`);
    await writeFile(mutatedPath, JSON.stringify(baseline), 'utf8');
    return verify(mutatedPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('T00.5 accepts seven architecture decisions and keeps ten implementation gates explicit', () => {
  const result = verify();

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /T00\.5 architecture baseline: 7 accepted decisions, 3 rejected alternatives, 10 implementation gates/);
});

test('T00.5 requires an Electron authority boundary and a sandboxed local renderer', async () => {
  for (const [name, mutate, expectedError] of [
    ['authority', (baseline) => {
      baseline.architecture.authority = 'renderer';
    }, /Electron Main must remain the sole authority broker/],
    ['node-integration', (baseline) => {
      baseline.architecture.renderer.nodeIntegration = true;
    }, /renderer security settings must remain fail-closed/],
    ['remote-content', (baseline) => {
      baseline.architecture.renderer.content = 'remote-or-local';
    }, /renderer content must remain packaged-local-only/],
    ['raw-ipc', (baseline) => {
      baseline.architecture.renderer.preloadApi = 'raw-ipc';
    }, /preload API must remain narrow and typed/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 prohibits a network sidecar and sensitive process arguments', async () => {
  for (const [name, mutate, expectedError] of [
    ['http', (baseline) => {
      baseline.architecture.sidecar.transport = 'localhost-http';
    }, /sidecar transport must remain framed JSON over inherited stdio/],
    ['listener', (baseline) => {
      baseline.architecture.sidecar.listeningSockets = true;
    }, /sidecar must not listen on a socket/],
    ['shell', (baseline) => {
      baseline.architecture.sidecar.allowShell = true;
    }, /sidecar launch must not use a shell/],
    ['arguments', (baseline) => {
      baseline.architecture.sidecar.sensitiveDataChannels.push('command-line');
    }, /sensitive data must not enter command-line arguments/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 requires AppContainer and Job Object isolation without a production fallback', async () => {
  for (const [name, mutate, expectedError] of [
    ['container', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.appContainer = 'optional';
    }, /AppContainer must remain required in production/],
    ['network-capability', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.capabilities.push('internetClient');
    }, /AppContainer capability allowlist must remain empty/],
    ['runtime-execute', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.runtimeGrant = {
        allow: ['read', 'traverse'],
        deny: ['write', 'delete', 'change-permissions', 'take-ownership'],
      };
    }, /runtime grant must allow read, execute and traverse while denying mutation rights/],
    ['breakaway', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.jobObject.childBreakaway = true;
    }, /sidecar child-process breakaway must remain prohibited/],
    ['wall-clock', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.supervisorLimits = [];
    }, /wall-clock timeout must remain enforced by the Main supervisor/],
    ['fallback', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.productionFallback = 'run-unisolated';
    }, /production must fail closed when OS isolation is unavailable/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 gives every job a disposable AppContainer identity and cleans abandoned profiles', async () => {
  for (const [name, mutate, expectedError] of [
    ['profile-identity', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.profileLifecycle = {
        ...(baseline.architecture.sidecar.windowsIsolation.profileLifecycle ?? {}),
        identity: 'shared-application-profile',
      };
    }, /AppContainer profile must remain single-use per job/],
    ['sid-reuse', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.profileLifecycle = {
        ...(baseline.architecture.sidecar.windowsIsolation.profileLifecycle ?? {}),
        sidReuse: true,
      };
    }, /AppContainer SID reuse must remain prohibited/],
    ['cleanup-journal', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.profileLifecycle = {
        ...(baseline.architecture.sidecar.windowsIsolation.profileLifecycle ?? {}),
        create: 'fresh-before-file-grants',
      };
    }, /profile moniker must be journaled before profile creation and grants/],
    ['journal-recovery-targets', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.profileLifecycle = {
        ...(baseline.architecture.sidecar.windowsIsolation.profileLifecycle ?? {}),
        cleanupJournal: {
          ...((baseline.architecture.sidecar.windowsIsolation.profileLifecycle ?? {}).cleanupJournal ?? {}),
          recoveryTargetValidation: 'trust-stored-paths',
        },
      };
    }, /cleanup recovery must recanonicalize and constrain every ACL target/],
    ['cleanup', (baseline) => {
      baseline.architecture.sidecar.windowsIsolation.profileLifecycle = {
        ...(baseline.architecture.sidecar.windowsIsolation.profileLifecycle ?? {}),
        cleanupFailure: 'best-effort-log-only',
      };
    }, /profile cleanup failures must quarantine the profile and block processing/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 freezes race-free process launch and exact handle inheritance', async () => {
  for (const [name, mutate, expectedError] of [
    ['launch-order', (baseline) => {
      baseline.architecture.sidecar.launch = {
        ...(baseline.architecture.sidecar.launch ?? {}),
        sequence: ['create-running', 'assign-job'],
      };
    }, /sidecar must be created suspended, assigned to its configured Job, then resumed/],
    ['handle-list', (baseline) => {
      baseline.architecture.sidecar.launch = {
        ...(baseline.architecture.sidecar.launch ?? {}),
        inheritedHandles: ['stdin-read', 'stdout-write', 'stderr-write', 'job'],
      };
    }, /child handle allowlist must contain exactly the three stdio pipe handles/],
    ['job-handle', (baseline) => {
      baseline.architecture.sidecar.launch = {
        ...(baseline.architecture.sidecar.launch ?? {}),
        jobHandleInheritable: true,
      };
    }, /Job handle must remain non-inheritable/],
    ['environment', (baseline) => {
      baseline.architecture.sidecar.launch = {
        ...(baseline.architecture.sidecar.launch ?? {}),
        environmentMode: 'inherit-parent',
      };
    }, /sidecar environment must be rebuilt from an explicit allowlist/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 preserves offline-by-default boundaries without overstating Electron containment', async () => {
  for (const [name, mutate, expectedError] of [
    ['runtime-network', (baseline) => {
      baseline.offlinePolicy.runtimeNetwork = 'ask';
    }, /runtime network policy must remain deny-all/],
    ['download', (baseline) => {
      baseline.offlinePolicy.dynamicDownloads = 'allowed';
    }, /runtime downloads must remain prohibited/],
    ['remote-export', (baseline) => {
      baseline.offlinePolicy.remoteExport = 'raw-input-allowed';
    }, /remote export boundary must remain deidentified-output-only/],
    ['overclaim', (baseline) => {
      baseline.offlinePolicy.electronMainOsContained = true;
    }, /baseline must not claim OS containment for Electron Main/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 blocks renderer-originated network requests in every session partition', async () => {
  for (const [name, mutate, expectedError] of [
    ['csp', (baseline) => {
      baseline.architecture.renderer.networkGuards = {
        ...(baseline.architecture.renderer.networkGuards ?? {}),
        csp: "default-src *",
      };
    }, /renderer CSP must keep connect, object, frame and form targets disabled/],
    ['partition', (baseline) => {
      baseline.architecture.renderer.networkGuards = {
        ...(baseline.architecture.renderer.networkGuards ?? {}),
        allSessionPartitions: false,
      };
    }, /request denial must cover every renderer session partition/],
    ['request-guard', (baseline) => {
      baseline.architecture.renderer.networkGuards = {
        ...(baseline.architecture.renderer.networkGuards ?? {}),
        onBeforeRequest: 'observe-only',
      };
    }, /renderer requests must be cancelled before dispatch unless locally allowlisted/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 keeps private workspaces separate from the Agent publication directory', async () => {
  for (const [name, mutate, expectedError] of [
    ['agent-access', (baseline) => {
      baseline.storage.agentReadable.push('03_实体与映射');
    }, /Agent-readable allowlist must contain only the publication directory/],
    ['case-name', (baseline) => {
      baseline.storage.internal.caseDirectoryIdentity = 'case-name';
    }, /internal case directories must use opaque UUID identities/],
    ['source-path', (baseline) => {
      baseline.storage.sidecarGrant.sourcePaths = 'original-external-paths';
    }, /sidecar source grants must use imported internal copies/],
    ['root-overlap', (baseline) => {
      baseline.storage.rootSeparation = 'unchecked';
    }, /internal and publication roots must remain canonical, reparse-safe and mutually non-overlapping/],
    ['directory-replacement', (baseline) => {
      baseline.storage.publication.layout = 'replace-stable-directory';
    }, /publication must use immutable version directories/],
    ['agent-visible-staging', (baseline) => {
      baseline.storage.publication.stagingLocation = 'versions-directory';
    }, /publication staging must remain outside the Agent-readable root/],
    ['missing-final-acl-verification', (baseline) => {
      baseline.storage.publication.candidateFinalizeSequence = [
        'build-candidate-in-private-same-volume-sibling',
        'validate-allowlisted-contents-and-links',
        'apply-final-agent-read-only-acl',
        'rename-to-new-immutable-version-directory',
      ];
    }, /candidate finalization must validate and verify its ACL before publication/],
    ['late-final-acl', (baseline) => {
      baseline.storage.publication.candidateFinalizeSequence = [
        'build-candidate-in-private-same-volume-sibling',
        'validate-allowlisted-contents-and-links',
        'rename-to-new-immutable-version-directory',
        'apply-final-agent-read-only-acl',
        'verify-final-agent-read-only-acl',
      ];
    }, /candidate finalization must validate and verify its ACL before publication/],
    ['pointer-switch', (baseline) => {
      baseline.storage.publication.currentPointerSwitch = 'two-directory-rename';
    }, /current publication switch must replace one small pointer file/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 keeps persistent identity mappings under Electron Main ownership', async () => {
  const result = await verifyMutatedBaseline('mapping-access', (baseline) => {
    baseline.storage.mappingBoundary = {
      ...(baseline.storage.mappingBoundary ?? {}),
      sidecarPersistentAccess: 'read-write',
    };
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sidecar access to persistent identity mappings must remain prohibited/);
});

test('T00.5 requires exact runtime artifacts and controlled schema migration', async () => {
  for (const [name, mutate, expectedError] of [
    ['electron-window', (baseline) => {
      baseline.versionPolicy.electron.supportedStableMajors = 4;
    }, /Electron must remain within the latest three supported stable majors/],
    ['python-series', (baseline) => {
      baseline.versionPolicy.python.initialSeries = '3.14';
    }, /initial Python series must remain 3\.12/],
    ['floating-dependencies', (baseline) => {
      baseline.versionPolicy.dependencies.exactResolvedLocks = false;
    }, /dependencies must use exact resolved locks/],
    ['auto-update', (baseline) => {
      baseline.versionPolicy.application.autoUpdate = true;
    }, /application auto-update must remain disabled/],
    ['downgrade', (baseline) => {
      baseline.versionPolicy.dataSchema.downgradeBehavior = 'best-effort';
    }, /unsupported data-schema downgrade must fail closed/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.5 carries forward upstream license and parser safety blocks', async () => {
  for (const [name, gateId] of [
    ['reference-source', 'reference-source-independent-reimplementation'],
    ['pipeline-license', 'mineru-pipeline-license'],
    ['offline-supply-chain', 'resolved-offline-supply-chain'],
  ]) {
    const result = await verifyMutatedBaseline(name, (baseline) => {
      baseline.implementationGates = baseline.implementationGates.filter(({ id }) => id !== gateId);
    });
    assert.notEqual(result.status, 0, `${gateId} must remain recorded`);
    assert.match(result.stderr, /implementation gates do not match the accepted T00\.5 decisions/);
  }
});

test('T00.5 rejects changing an accepted decision into an unresolved proposal', async () => {
  const result = await verifyMutatedBaseline('decision-status', (baseline) => {
    baseline.decisions[0].status = 'proposed';
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /architecture decisions do not match the accepted T00\.5 record/);
});

test('T00.5 report content is integrity-bound to the machine baseline', async () => {
  const directory = await mkdtemp(join(tmpdir(), 't005-report-'));
  try {
    const mutatedReport = join(directory, 'report.md');
    const report = await readFile(reportPath, 'utf8');
    await writeFile(mutatedReport, `${report}\nchanged`, 'utf8');

    const result = verify(baselinePath, mutatedReport);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /report content does not match the accepted T00\.5 record/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
