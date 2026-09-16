import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const expectedReportSha256 = '3ad76fe8c0532bffd32eeeea5ab86a01b16bdcf6b3987a963b700979c1acdbe7';

const expectedArchitecture = {
  authority: 'electron-main',
  renderer: {
    content: 'packaged-local-only',
    customProtocol: 'app',
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true,
    webview: false,
    preloadApi: 'narrow-typed-capability-api',
    validateIpcSender: true,
    permissions: 'deny-by-default',
    navigation: 'deny-by-default',
    networkGuards: {
      sessionPartition: 'dedicated-in-memory',
      csp: "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'",
      onBeforeRequest: 'single-central-listener-cancel-non-allowlisted-before-dispatch',
      allowedSchemes: ['app', 'data'],
      allSessionPartitions: true,
      serviceWorkers: 'disabled',
      downloads: 'disabled',
    },
  },
  sidecar: {
    runtimeRole: 'document-processing-and-sensitive-entity-analysis',
    runtimeDistribution: 'embedded-cpython-x64',
    lifecycle: 'one-supervised-process-tree-per-job',
    transport: 'length-prefixed-utf8-json-over-inherited-stdio',
    listeningSockets: false,
    allowShell: false,
    sensitiveDataChannels: ['authorized-internal-paths', 'framed-stdin'],
    protocolOutput: 'stdout-only',
    diagnostics: 'sanitized-stderr',
    independentSchemaValidation: true,
    cancellation: 'protocol-request-then-job-termination',
    timeouts: 'mandatory',
    maxFrameBytes: 'schema-defined',
    launch: {
      executable: 'fixed-absolute-path-and-sha256',
      arguments: 'fixed-non-sensitive-allowlist',
      sequence: [
        'create-suspended-with-security-capabilities',
        'assign-preconfigured-job-object',
        'resume-main-thread',
      ],
      handleListAttribute: 'PROC_THREAD_ATTRIBUTE_HANDLE_LIST',
      inheritedHandles: ['stdin-read', 'stdout-write', 'stderr-write'],
      jobHandleInheritable: false,
      environmentMode: 'fresh-explicit-allowlist',
      environmentKeys: [
        'SystemRoot',
        'LOCALAPPDATA',
        'TEMP',
        'TMP',
        'PYTHONUTF8',
        'PYTHONNOUSERSITE',
        'PYTHONDONTWRITEBYTECODE',
        'HF_HUB_OFFLINE',
        'TRANSFORMERS_OFFLINE',
        'MINERU_MODEL_SOURCE',
      ],
      parentEnvironmentInheritance: false,
      currentDirectory: 'current-job-directory',
    },
    windowsIsolation: {
      appContainer: 'required',
      capabilities: [],
      fileGrants: 'authorized-imported-inputs-read-only-and-current-job-directory-read-write',
      runtimeGrant: {
        tree: 'hash-verified-runtime-tree',
        allow: ['read', 'execute', 'traverse'],
        deny: ['write', 'delete', 'change-permissions', 'take-ownership'],
      },
      jobObject: {
        required: true,
        killOnClose: true,
        childBreakaway: false,
        limits: ['process-count', 'memory', 'cpu-time'],
      },
      supervisorLimits: ['wall-clock-time'],
      profileLifecycle: {
        identity: 'single-use-per-job-uuid-moniker',
        namePattern: 'CaseRedactor.Job.<job-uuid>',
        sidReuse: false,
        crossCaseSharing: 'prohibited',
        privateStorage: 'sensitive-scratch',
        create: 'durably-journal-moniker-and-grant-paths-before-fresh-profile-and-file-grants',
        shutdownSequence: [
          'terminate-job-object',
          'revoke-all-temporary-aces',
          'delete-appcontainer-profile-and-private-storage',
        ],
        cleanupFailure: 'quarantine-profile-and-block-processing-and-publication',
        startupRecovery: 'replay-durable-cleanup-journal-revoke-delete-or-block-processing',
        cleanupJournal: {
          location: 'protected-internal-application-state-outside-agent-and-sidecar-grants',
          write: 'schema-validated-checksummed-atomic-and-flushed',
          contents: 'job-moniker-and-internal-uuid-grant-paths-only',
          logging: 'prohibited',
          publication: 'prohibited',
          recoveryTargetValidation: 'resolve-final-path-reject-reparse-and-require-allowed-root-before-acl-operation',
        },
      },
      productionFallback: 'fail-closed',
      developmentFallback: 'explicit-unsafe-synthetic-data-only',
    },
  },
};

const expectedOfflinePolicy = {
  runtimeNetwork: 'deny-all',
  dynamicDownloads: 'prohibited',
  remoteContent: 'prohibited',
  telemetry: 'disabled',
  crashUpload: 'disabled',
  updateChecks: 'disabled',
  inboundServices: 'prohibited',
  remoteExport: 'lawyer-approved-deidentified-output-only-through-a-separate-future-boundary',
  sidecarOsNetworkEnforced: true,
  electronMainOsContained: false,
  electronMainProtection: 'no-network-feature-surface-plus-runtime-deny-guards',
  releaseVerification: 'complete-journey-under-os-level-egress-denial',
  claimBoundary: 'does-not-protect-against-a-compromised-electron-main-process',
};

const expectedStorage = {
  rootSeparation: 'canonical-reparse-safe-mutually-nonoverlapping',
  internal: {
    defaultRoot: '%LOCALAPPDATA%\\CaseRedactor\\workspaces',
    caseDirectoryIdentity: 'uuid-v4',
    directories: [
      '00_任务配置',
      '01_原始材料',
      '02_解析中间产物',
      '03_实体与映射',
      '04_审计与恢复',
      '05_发布暂存',
    ],
    agentAccess: 'prohibited',
  },
  sidecarGrant: {
    sourcePaths: 'imported-internal-copies',
    inputs: 'explicit-files-read-only',
    jobOutput: '02_解析中间产物/<job-id>-read-write',
    caseRootImplicitGrant: false,
    reparsePoints: 'prohibited',
  },
  mappingBoundary: {
    persistenceOwner: 'electron-main',
    sidecarPersistentAccess: 'prohibited',
    sidecarEphemeralAccess: 'framed-sensitive-schema-fields-no-log-no-cache',
    atRest: 'per-case-encrypted',
    publication: 'prohibited',
  },
  publication: {
    rootName: '02_Agent脱敏材料',
    layout: 'immutable-version-directories-with-current-pointer',
    versionsDirectory: 'versions',
    versionIdentity: 'release-id-bound-to-manifest-sha256',
    stagingLocation: 'private-same-volume-sibling-outside-agent-root',
    stagingPattern: '.CaseRedactor.publish-staging-<uuid>',
    candidateFinalizeSequence: [
      'build-candidate-in-private-same-volume-sibling',
      'validate-allowlisted-contents-and-links',
      'apply-final-agent-read-only-acl',
      'verify-final-agent-read-only-acl',
      'rename-to-new-immutable-version-directory',
    ],
    candidateCommit: 'rename-to-new-version-directory-destination-must-not-exist',
    currentPointer: 'current.json',
    currentPointerSwitch: 'single-file-replace-with-write-through',
    construction: 'allowlist-rebuild',
    links: 'prohibited',
    agentGrant: 'final-root-read-only',
    oldVersions: 'immutable-safe-and-available-for-rollback',
  },
  agentReadable: ['02_Agent脱敏材料'],
};

const expectedVersionPolicy = {
  application: {
    scheme: 'semver',
    autoUpdate: false,
    upgradeChannel: 'user-initiated-signed-hash-verified-offline-package',
  },
  electron: {
    selection: 'exact-version-chosen-at-T01.1-freeze',
    supportedStableMajors: 3,
    exactLock: true,
    fusesPinned: true,
    releaseMustRemainSupported: true,
  },
  python: {
    initialSeries: '3.12',
    architecture: 'x64',
    distribution: 'embedded',
    exactPatchAndArtifactSha256At: 'T01.1',
  },
  dependencies: {
    exactResolvedLocks: true,
    platformSpecific: 'windows-x64',
    offlineArtifacts: true,
    artifactSha256: true,
    cycloneDxSbom: true,
    runtimeResolutionOrDownload: false,
  },
  models: {
    immutableRevision: true,
    perFileSha256: true,
    configurationSha256: true,
    runtimeDownload: false,
  },
  protocols: {
    rendererMainIpc: 'independent-schema-version',
    mainPythonFrames: 'independent-schema-version',
    manifest: 'independent-schema-version',
    safetyReport: 'independent-schema-version',
    breakingChange: 'major-version',
  },
  dataSchema: {
    versionType: 'monotonic-integer',
    migration: 'encrypted-backup-then-validated-atomic-switch',
    migrationFailure: 'preserve-old-data-and-fail-closed',
    downgradeBehavior: 'reject-newer-schema',
  },
};

const expectedDecisions = [
  ['ADR-001', 'Electron Main is the sole authority broker'],
  ['ADR-002', 'Use framed JSON over inherited stdio for a per-job Python sidecar'],
  ['ADR-003', 'Require AppContainer and Job Object isolation in production'],
  ['ADR-004', 'Keep the runtime offline by default and state the containment limit'],
  ['ADR-005', 'Separate private workspaces from allowlist-built Agent publications'],
  ['ADR-006', 'Pin supported runtimes, artifacts and independently versioned schemas'],
  ['ADR-007', 'Carry P00 license and supply-chain blocks into implementation'],
].map(([id, title]) => ({ id, title, status: 'accepted' }));

const expectedRejectedAlternatives = [
  {
    id: 'ordinary-python-child',
    reason: "Application-level path checks cannot contain a compromised parser running with the user's file and network permissions.",
  },
  {
    id: 'localhost-http-sidecar',
    reason: 'A listener adds port discovery, authentication, cross-user connection and SSRF exposure without a core product need.',
  },
  {
    id: 'typescript-only-runtime',
    reason: 'It discards the Python document and OCR ecosystem while leaving native parser isolation unsolved.',
  },
];

const expectedImplementationGates = [
  ['electron-security-baseline', ['T01.2', 'T01.3']],
  ['sidecar-framed-ipc', ['T01.3', 'T03.2']],
  ['sidecar-appcontainer', ['T01.1', 'T03.2', 'T09.2']],
  ['sidecar-job-object', ['T03.2', 'T09.2']],
  ['workspace-boundary', ['T02.1', 'T02.2', 'T02.3', 'T02.4']],
  ['runtime-offline-verification', ['T09.2', 'T09.4']],
  ['exact-runtime-and-dependency-locks', ['T01.1', 'T03.1', 'T04.1', 'T09.5']],
  ['reference-source-independent-reimplementation', ['all']],
  ['mineru-pipeline-license', ['T04.1', 'T09.5']],
  ['resolved-offline-supply-chain', ['T03.1', 'T04.1', 'T09.5']],
].map(([id, ownerTasks]) => ({ id, status: 'required-before-release', ownerTasks }));

const expectedEvidence = [
  ['electron-security', 'https://www.electronjs.org/docs/latest/tutorial/security'],
  ['electron-sandbox', 'https://www.electronjs.org/docs/latest/tutorial/sandbox'],
  ['electron-support-policy', 'https://www.electronjs.org/docs/latest/tutorial/electron-timelines'],
  ['windows-appcontainer', 'https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-isolation'],
  ['windows-appcontainer-launch', 'https://learn.microsoft.com/en-us/windows/win32/secauthz/implementing-an-appcontainer'],
  ['windows-job-objects', 'https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects'],
  ['windows-job-assignment', 'https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-assignprocesstojobobject'],
  ['windows-process-attribute-list', 'https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute'],
  ['windows-file-access-rights', 'https://learn.microsoft.com/en-us/windows/win32/fileio/file-security-and-access-rights'],
  ['windows-file-replacement', 'https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-movefileexw'],
  ['electron-web-request', 'https://www.electronjs.org/docs/latest/api/web-request'],
  ['python-embedded-distribution', 'https://docs.python.org/3.12/using/windows.html#the-embeddable-package'],
  ['T00.2-license-audit', 'docs/research/T00.2-许可证审计.md'],
  ['T00.3-security-audit', 'docs/research/T00.3-依赖与安全审计.md'],
  ['T00.4-test-baseline', 'docs/research/T00.4-测试基线.md'],
].map(([id, location]) => location.startsWith('https://') ? { id, url: location } : { id, path: location });

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizedSha256(text) {
  const normalized = `${text.replace(/\r\n/g, '\n').trimEnd()}\n`;
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function validateArchitecture(architecture) {
  invariant(architecture?.authority === 'electron-main', 'Electron Main must remain the sole authority broker');
  invariant(architecture?.renderer?.content === 'packaged-local-only', 'renderer content must remain packaged-local-only');
  invariant(
    architecture?.renderer?.contextIsolation === true
      && architecture.renderer.sandbox === true
      && architecture.renderer.nodeIntegration === false
      && architecture.renderer.webSecurity === true
      && architecture.renderer.webview === false,
    'renderer security settings must remain fail-closed',
  );
  invariant(architecture?.renderer?.preloadApi === 'narrow-typed-capability-api', 'preload API must remain narrow and typed');
  invariant(architecture?.renderer?.networkGuards?.csp === expectedArchitecture.renderer.networkGuards.csp, 'renderer CSP must keep connect, object, frame and form targets disabled');
  invariant(architecture?.renderer?.networkGuards?.allSessionPartitions === true, 'request denial must cover every renderer session partition');
  invariant(architecture?.renderer?.networkGuards?.onBeforeRequest === 'single-central-listener-cancel-non-allowlisted-before-dispatch', 'renderer requests must be cancelled before dispatch unless locally allowlisted');
  invariant(architecture?.sidecar?.transport === 'length-prefixed-utf8-json-over-inherited-stdio', 'sidecar transport must remain framed JSON over inherited stdio');
  invariant(architecture?.sidecar?.listeningSockets === false, 'sidecar must not listen on a socket');
  invariant(architecture?.sidecar?.allowShell === false, 'sidecar launch must not use a shell');
  invariant(isDeepStrictEqual(architecture?.sidecar?.sensitiveDataChannels, ['authorized-internal-paths', 'framed-stdin']), 'sensitive data must not enter command-line arguments');
  invariant(isDeepStrictEqual(architecture?.sidecar?.launch?.sequence, expectedArchitecture.sidecar.launch.sequence), 'sidecar must be created suspended, assigned to its configured Job, then resumed');
  invariant(isDeepStrictEqual(architecture?.sidecar?.launch?.inheritedHandles, ['stdin-read', 'stdout-write', 'stderr-write']), 'child handle allowlist must contain exactly the three stdio pipe handles');
  invariant(architecture?.sidecar?.launch?.jobHandleInheritable === false, 'Job handle must remain non-inheritable');
  invariant(architecture?.sidecar?.launch?.environmentMode === 'fresh-explicit-allowlist', 'sidecar environment must be rebuilt from an explicit allowlist');
  invariant(architecture?.sidecar?.windowsIsolation?.appContainer === 'required', 'AppContainer must remain required in production');
  invariant(isDeepStrictEqual(architecture?.sidecar?.windowsIsolation?.capabilities, []), 'AppContainer capability allowlist must remain empty');
  invariant(
    isDeepStrictEqual(architecture?.sidecar?.windowsIsolation?.runtimeGrant?.allow, ['read', 'execute', 'traverse'])
      && isDeepStrictEqual(architecture?.sidecar?.windowsIsolation?.runtimeGrant?.deny, ['write', 'delete', 'change-permissions', 'take-ownership']),
    'runtime grant must allow read, execute and traverse while denying mutation rights',
  );
  invariant(architecture?.sidecar?.windowsIsolation?.jobObject?.childBreakaway === false, 'sidecar child-process breakaway must remain prohibited');
  invariant(isDeepStrictEqual(architecture?.sidecar?.windowsIsolation?.supervisorLimits, ['wall-clock-time']), 'wall-clock timeout must remain enforced by the Main supervisor');
  invariant(architecture?.sidecar?.windowsIsolation?.profileLifecycle?.identity === 'single-use-per-job-uuid-moniker', 'AppContainer profile must remain single-use per job');
  invariant(architecture?.sidecar?.windowsIsolation?.profileLifecycle?.sidReuse === false, 'AppContainer SID reuse must remain prohibited');
  invariant(architecture?.sidecar?.windowsIsolation?.profileLifecycle?.create === 'durably-journal-moniker-and-grant-paths-before-fresh-profile-and-file-grants', 'profile moniker must be journaled before profile creation and grants');
  invariant(
    architecture?.sidecar?.windowsIsolation?.profileLifecycle?.cleanupJournal?.recoveryTargetValidation
      === 'resolve-final-path-reject-reparse-and-require-allowed-root-before-acl-operation',
    'cleanup recovery must recanonicalize and constrain every ACL target',
  );
  invariant(architecture?.sidecar?.windowsIsolation?.profileLifecycle?.cleanupFailure === 'quarantine-profile-and-block-processing-and-publication', 'profile cleanup failures must quarantine the profile and block processing');
  invariant(architecture?.sidecar?.windowsIsolation?.productionFallback === 'fail-closed', 'production must fail closed when OS isolation is unavailable');
  invariant(isDeepStrictEqual(architecture, expectedArchitecture), 'process architecture does not match the accepted T00.5 record');
}

function validateOfflinePolicy(policy) {
  invariant(policy?.runtimeNetwork === 'deny-all', 'runtime network policy must remain deny-all');
  invariant(policy?.dynamicDownloads === 'prohibited', 'runtime downloads must remain prohibited');
  invariant(policy?.remoteExport === 'lawyer-approved-deidentified-output-only-through-a-separate-future-boundary', 'remote export boundary must remain deidentified-output-only');
  invariant(policy?.electronMainOsContained === false, 'baseline must not claim OS containment for Electron Main');
  invariant(isDeepStrictEqual(policy, expectedOfflinePolicy), 'offline policy does not match the accepted T00.5 record');
}

function validateStorage(storage) {
  invariant(isDeepStrictEqual(storage?.agentReadable, ['02_Agent脱敏材料']), 'Agent-readable allowlist must contain only the publication directory');
  invariant(storage?.internal?.caseDirectoryIdentity === 'uuid-v4', 'internal case directories must use opaque UUID identities');
  invariant(storage?.sidecarGrant?.sourcePaths === 'imported-internal-copies', 'sidecar source grants must use imported internal copies');
  invariant(storage?.rootSeparation === 'canonical-reparse-safe-mutually-nonoverlapping', 'internal and publication roots must remain canonical, reparse-safe and mutually non-overlapping');
  invariant(storage?.publication?.layout === 'immutable-version-directories-with-current-pointer', 'publication must use immutable version directories');
  invariant(storage?.publication?.stagingLocation === 'private-same-volume-sibling-outside-agent-root', 'publication staging must remain outside the Agent-readable root');
  invariant(
    isDeepStrictEqual(storage?.publication?.candidateFinalizeSequence, expectedStorage.publication.candidateFinalizeSequence),
    'candidate finalization must validate and verify its ACL before publication',
  );
  invariant(storage?.publication?.currentPointerSwitch === 'single-file-replace-with-write-through', 'current publication switch must replace one small pointer file');
  invariant(storage?.mappingBoundary?.sidecarPersistentAccess === 'prohibited', 'sidecar access to persistent identity mappings must remain prohibited');
  invariant(isDeepStrictEqual(storage, expectedStorage), 'storage boundary does not match the accepted T00.5 record');
}

function validateVersionPolicy(policy) {
  invariant(policy?.electron?.supportedStableMajors === 3, 'Electron must remain within the latest three supported stable majors');
  invariant(policy?.python?.initialSeries === '3.12', 'initial Python series must remain 3.12');
  invariant(policy?.dependencies?.exactResolvedLocks === true, 'dependencies must use exact resolved locks');
  invariant(policy?.application?.autoUpdate === false, 'application auto-update must remain disabled');
  invariant(policy?.dataSchema?.downgradeBehavior === 'reject-newer-schema', 'unsupported data-schema downgrade must fail closed');
  invariant(isDeepStrictEqual(policy, expectedVersionPolicy), 'version policy does not match the accepted T00.5 record');
}

export function validateArchitectureBaseline(baseline, reportText) {
  invariant(baseline?.schemaVersion === 1, 'schemaVersion must be 1');
  invariant(baseline?.recordId === 'T00.5', 'recordId must be T00.5');
  invariant(baseline?.decidedAt === '2026-09-03', 'decision date does not match T00.5');
  invariant(baseline?.status === 'accepted', 'T00.5 status must remain accepted');
  invariant(baseline?.scope === 'Architecture decisions only; no T01.1 product runtime is created and no prior release gate is cleared.', 'scope must remain architecture-only');

  validateArchitecture(baseline.architecture);
  validateOfflinePolicy(baseline.offlinePolicy);
  validateStorage(baseline.storage);
  validateVersionPolicy(baseline.versionPolicy);

  invariant(isDeepStrictEqual(baseline.decisions, expectedDecisions), 'architecture decisions do not match the accepted T00.5 record');
  invariant(isDeepStrictEqual(baseline.rejectedAlternatives, expectedRejectedAlternatives), 'rejected alternatives do not match the accepted T00.5 decisions');
  invariant(isDeepStrictEqual(baseline.implementationGates, expectedImplementationGates), 'implementation gates do not match the accepted T00.5 decisions');
  invariant(isDeepStrictEqual(baseline.evidence, expectedEvidence), 'architecture evidence does not match the accepted T00.5 record');
  invariant(baseline.report?.path === 'docs/research/T00.5-架构决策记录.md', 'report path does not match T00.5');
  invariant(baseline.report?.normalizedSha256 === expectedReportSha256, 'report digest does not match the accepted T00.5 record');
  invariant(normalizedSha256(reportText) === expectedReportSha256, 'report content does not match the accepted T00.5 record');
}

async function main() {
  invariant(process.argv.length <= 4, 'usage: node tools/verify-architecture-decisions.mjs [baseline.json] [report.md]');
  const baselinePath = resolve(process.argv[2] ?? resolve(repoRoot, 'references/architecture/T00.5-architecture-decisions.json'));
  const reportPath = resolve(process.argv[3] ?? resolve(repoRoot, 'docs/research/T00.5-架构决策记录.md'));
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  const reportText = await readFile(reportPath, 'utf8');

  validateArchitectureBaseline(baseline, reportText);
  console.log(`T00.5 architecture baseline: ${baseline.decisions.length} accepted decisions, ${baseline.rejectedAlternatives.length} rejected alternatives, ${baseline.implementationGates.length} implementation gates`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
