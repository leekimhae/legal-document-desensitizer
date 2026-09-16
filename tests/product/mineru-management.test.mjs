import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import test from 'node:test';

const root = resolve('.');
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const hash = (path) => createHash('sha256').update(readFileSync(join(root, path))).digest('hex');

test('T04.1 offline installation rejection and source identity regressions', {timeout: 60000}, () => {
  for (const file of ['test_mineru_install.py', 'test_mineru_sources.py', 'test_mineru_lock.py', 'test_mineru_bundle.py', 'test_mineru_policy.py']) {
    const result = spawnSync(join(root, '.runtime/python/python.exe'), [join(root, 'python-core/tests', file)],
      {cwd:root, encoding:'utf8', timeout:45000, windowsHide:true});
    assert.equal(result.status, 0, `${file}\n${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /\bOK\b/);
  }
});

test('T04.1 exact CPU closure, per-file model hashes and SBOM agree', () => {
  const lock = json('references/mineru/runtime-lock.json');
  const sbom = json('references/mineru/sbom.cdx.json');
  const audit = json('references/mineru/vulnerability-review.json');
  assert.equal(lock.mineru, '3.4.5');
  assert.equal(lock.python, '3.12.10');
  assert.equal(lock.device, 'cpu');
  assert.equal(lock.backend, 'transformers');
  assert.equal(lock.model.revision, 'bff20d4ae2bf202df9f45284b4d43681555a97ed');
  assert.equal(lock.packages.find(p => p.name === 'torch').version, '2.10.0+cpu');
  assert.equal(lock.packages.find(p => p.name === 'transformers').version, '4.57.6');
  assert.equal(sbom.components.length, lock.packages.length + 2);
  assert.equal(audit.status, 'restricted-maintenance-only');
  assert.equal(audit.productionReady, false);
  assert.equal(lock.policy.productionReady, false);
  assert.equal(lock.policy.advisoryReviewSha256, hash('references/mineru/advisory-policy.json'));
  assert.equal(audit.packages.filter(p => p.vulnerabilities.length > 0).length,3);
  assert.equal(lock.totals.sourceBytes, lock.artifacts.reduce((n,a) => n+a.bytes,0));
  assert.equal(lock.totals.installedBytes, lock.files.reduce((n,f) => n+f.bytes,0));
  const model = lock.files.filter(f => f.path.startsWith('models/'));
  assert.equal(model.length,13);
  assert.equal(model.reduce((n,f)=>n+f.bytes,0),2328028720);
  assert.equal(new Set(lock.files.map(f=>f.path.toLowerCase())).size,lock.files.length);
  for (const file of lock.files) assert.match(file.sha256,/^[0-9a-f]{64}$/);
  const requirements = readFileSync(join(root,'python-core/requirements-mineru.lock'),'utf8');
  for (const p of lock.packages) {
    assert.ok(requirements.includes(`${p.name}${p.name === 'mineru'?'[vlm]':''}==${p.version} --hash=sha256:${p.sha256}`));
    assert.equal(sbom.components.find(c=>c.name===p.name).hashes[0].content,p.sha256);
  }
  assert.ok(!lock.packages.some(p=>['vllm','lmdeploy','boto3','gradio'].includes(p.name)));
});

test('T04.1 actual offline deployment and CPU model loading evidence bind current sources', () => {
  const evidence = json('artifacts/T04.1/runtime-probe.json');
  assert.equal(evidence.status,'passed');
  assert.equal(evidence.device,'cpu');
  assert.equal(evidence.cudaBuild,null);
  assert.equal(evidence.osNetworkDenied,true);
  assert.equal(evidence.networkAttempts,0);
  assert.equal(evidence.localModelLoaded,true);
  assert.ok(evidence.parameters > 1_000_000_000);
  assert.equal(evidence.lockSha256, hash('references/mineru/runtime-lock.json'));
  for(const [path,sha] of Object.entries(evidence.sourceHashes)) assert.equal(hash(path),sha,path);
  const deployed=json('artifacts/T04.1/offline-deployment.json');
  const bundle=json('references/mineru/offline-bundle.json');
  assert.equal(deployed.status,'passed');
  assert.equal(deployed.relocatedModelProbePassed,true);
  assert.equal(deployed.bundleSha256,bundle.sha256);
  assert.equal(bundle.lockSha256,evidence.lockSha256);
  assert.ok(bundle.entries.some(e=>e.path==='Install.ps1'));
  assert.ok(bundle.entries.some(e=>e.path==='.runtime/mineru-artifacts/python.zip'));
});
