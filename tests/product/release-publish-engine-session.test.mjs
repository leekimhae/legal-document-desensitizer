import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { issueReleaseAccessBinding, readReleaseBoundary,
  runReleaseAccessMaterialJob }
  from '../../desktop/electron/release/release-access-engine-session.ts';
import { runReleasePlanJob, runReleasePublishJob, runReleaseStatusJob }
  from '../../desktop/electron/release/release-engine-session.ts';
import { NativeHostTransport } from '../../desktop/electron/sidecar/host-transport.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { renderAgentInstructions } from '../../desktop/shared/agent-instructions.ts';
import { createRuntimePrivacy } from './wb05-runtime-privacy.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const python = resolve('.runtime/python/python.exe');
const makeSafeText = String.raw`
import sys
from pathlib import Path
sys.path.insert(0, str(Path.cwd()))
from desensitizer_core.publish import safe_markdown, agent_index
package, release_id, document_id = sys.argv[1:]
source = safe_markdown.sanitize_with_text(
    [{'documentId': document_id, 'markdown': '# 合成安全文书\n'}], release_id)
root = Path(package)
(root / 'documents').mkdir(parents=True)
(root / 'documents' / (document_id + '.md')).write_bytes(
    source['documents'][0]['markdown'].encode('utf-8'))
(root / 'safety-report.json').write_bytes(
    agent_index._encode_document(source['report']))
`;

test('real AppContainer plans and publishes one sealed safe text and PNG package',
  { timeout: 480_000 }, async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-publish-job-'));
    t.after(async () => { await rm(root, { recursive: true, force: true }); });
    const internal = join(root, 'internal');
    const publication = join(root, 'publication');
    await mkdir(internal); await mkdir(publication);
    const store = new WorkspaceStore(internal, '0.1.0');
    const workspace = await store.create(publication, '合成发布作业');
    const { caseRoot, publishRoot } = await store.importContext(workspace.workspaceId);
    const privateValue = 'WB05_SYNTHETIC_INTERNAL_MAPPING_PRIVATE';
    const recoveredPath = join(caseRoot, '04_审计与恢复', 'recovered-mapping.json');
    await writeFile(recoveredPath, JSON.stringify({ records: [{ values: [privateValue] }] }));
    const privacy = createRuntimePrivacy({ content: [privateValue] });
    const releaseId = randomUUID(), documentId = randomUUID();
    const packagePath = join(caseRoot, '02_解析中间产物', randomUUID(), 'publish-safe-text');
    const seeded = spawnSync(python, ['-B', '-c', makeSafeText,
      packagePath, releaseId, documentId], {
      cwd: resolve('python-core'), encoding: 'utf8', timeout: 30_000,
    });
    assert.equal(seeded.status, 0, seeded.stderr);
    privacy.checkBytes('safe-fixture-stdout', Buffer.from(seeded.stdout));
    privacy.checkBytes('safe-fixture-stderr', Buffer.from(seeded.stderr));
    const page = Buffer.from('89504e470d0a1a0a', 'hex');
    const pageSha = sha(page);
    const pagesPath = join(caseRoot, '05_发布暂存', 'regions', 'pages');
    await mkdir(pagesPath, { recursive: true });
    await writeFile(join(pagesPath, `${pageSha}.png`), page);
    const broker = new NativePathBroker();
    let safeText, safePages;
    try {
      const jobPath = resolve(packagePath, '..');
      const documentsPath = join(packagePath, 'documents');
      const files = [];
      for (const name of [`documents/${documentId}.md`, 'safety-report.json']) {
        const path = join(packagePath, ...name.split('/'));
        const bytes = await readFile(path);
        files.push({ name, bytes: bytes.length, sha256: sha(bytes),
          identity: (await broker.inspect(path)).identity });
      }
      const report = JSON.parse(await readFile(join(packagePath,
        'safety-report.json'), 'utf8'));
      safeText = { packagePath, packageIdentity: (await broker.inspect(packagePath)).identity,
        jobIdentity: (await broker.inspect(jobPath)).identity,
        documentDirectoryIdentity: (await broker.inspect(documentsPath)).identity,
        releaseId, contextDigest: 'a'.repeat(64),
        reportDigest: report.reportDigest, files };
      safePages = [{ sha256: pageSha, bytes: page.length,
        identity: (await broker.inspect(join(pagesPath, `${pageSha}.png`))).identity }];
    } finally { await broker.close(); }
    const events = [];
    const privacyWitness = privacy.observeNativeHost(t, NativeHostTransport, {
      onFrame: frame => {
        events.push({ type: frame?.type, event: frame?.event,
          code: frame?.code ?? frame?.error?.code,
          stage: frame?.stage, exitCode: frame?.exitCode,
          stderrBytes: frame?.stderrBytes,
          operation: frame?.result?.operation });
      },
    });
    const deps = { store, installRoot: resolve('.'), recoveryRoot: join(root, 'recovery') };
    const signal = new AbortController().signal;
    const plan = await runReleasePlanJob(deps,
      { workspaceId: workspace.workspaceId, releaseId, safeText, safePages }, signal);
    assert.equal(plan.releaseId, releaseId);
    privacy.checkValue('main-plan', plan);
    let receipt;
    try {
      receipt = await runReleasePublishJob(deps,
        { workspaceId: workspace.workspaceId, releaseId, safeText, safePages,
          sourcePlanDigest: plan.sourcePlanDigest, indexDigest: plan.indexDigest,
          reportDigest: plan.reportDigest }, signal);
    } catch (error) {
      privacy.checkValue('main-publish-exception', error);
      let pointer = null;
      try { pointer = JSON.parse(await readFile(join(publishRoot, 'current.json'), 'utf8')); }
      catch { /* An absent pointer is a useful diagnostic. */ }
      throw new Error(`publish failed ${error?.code ?? error?.name}; `
        + `pointer=${JSON.stringify(pointer)}; events=${JSON.stringify(events)}`);
    }
    assert.equal(receipt.current.releaseId, releaseId);
    privacy.checkValue('main-published', receipt);
    const pointer = JSON.parse(await readFile(join(publishRoot, 'current.json'), 'utf8'));
    assert.equal(pointer.releaseId, releaseId);
    assert.equal(pointer.manifestSha256, receipt.current.manifestSha256);
    assert.ok(events.some((event) => event.type === 'result'
      && event.operation === 'publish'));
    let status;
    try { status = await runReleaseStatusJob(deps, workspace.workspaceId, signal); }
    catch (error) { privacy.checkValue('main-status-exception', error);
      throw new Error(`restart-style status failed ${error?.code ?? error?.name}; `
        + `pointer=${JSON.stringify(pointer)}; events=${JSON.stringify(events)}`); }
    assert.deepEqual(status.current, receipt.current);
    privacy.checkValue('main-status', status);
    const access = await issueReleaseAccessBinding(deps, workspace.workspaceId, signal);
    assert.deepEqual(access, receipt.current);
    const boundary = await readReleaseBoundary(deps, { ...access,
      workspaceId: workspace.workspaceId, path: 'current.json' }, signal);
    assert.deepEqual(JSON.parse(boundary.toString('utf8')), pointer);
    const instructions = await readReleaseBoundary(deps, { ...access,
      workspaceId: workspace.workspaceId, path: 'AGENTS.md' }, signal);
    assert.equal(instructions.toString('utf8'), renderAgentInstructions());
    privacy.checkBytes('agent-pointer', boundary);
    privacy.checkBytes('agent-instructions', instructions);
    const { material, headingOrigin } = await runReleaseAccessMaterialJob(deps, { ...access,
      workspaceId: workspace.workspaceId,
      path: `versions/${releaseId}/documents/${documentId}.md`,
    }, signal);
    assert.equal(material.path, `documents/${documentId}.md`);
    assert.equal(material.digest, sha(await readFile(join(publishRoot,
      'versions', releaseId, 'documents', `${documentId}.md`))));
    assert.equal(material.heading, '合成安全文书');
    assert.equal(headingOrigin, 'markdown');
    privacy.checkValue('agent-material', material);
    await assert.rejects(runReleaseAccessMaterialJob(deps, { ...access,
      workspaceId: workspace.workspaceId, path: '../04_审计与恢复/recovered-mapping.json' }, signal), error => {
      privacy.checkValue('agent-internal-refusal', error);
      return /^PATH_/u.test(error.code);
    });
    assert.ok((await readFile(recoveredPath)).includes(Buffer.from(privateValue)));
    privacyWitness.check();
    assert.equal(privacyWitness.secretSends, 0);
    assert.ok(privacyWitness.hostCount >= 4);
    await privacy.checkTree('case-metadata', caseRoot, { allowContentPaths: [recoveredPath] });
    await privacy.checkTree('safe-text-package', packagePath);
    await privacy.checkTree('publication', publishRoot);
    await privacy.checkTree('runtime-recovery', deps.recoveryRoot);
    privacy.emitReport();
  });
