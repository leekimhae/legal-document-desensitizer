import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { finalRegionPlanSchema, verifyFinalRegionPlanDigests } from '../../desktop/shared/final-region-contract.ts';
import { sensitiveManualMaterialSchema } from '../../desktop/shared/manual-contract.ts';

const python = '.runtime/python/python.exe';
test('manual review and final region plans can reference page 1000', () => {
  for (const count of [250, 1000, 1001]) {
    const text = '甲'.repeat(count);
    const pages = Array.from({ length: count }, (_, index) => ({
      page: index + 1, start: index, end: index + 1,
    }));
    const manual = { documentId: 'thick', text, paragraphs: [{ index: 0, textStart: 0, length: count }], pages, hits: [] };
    assert.equal(sensitiveManualMaterialSchema.safeParse(manual).success, count <= 1000);
    const digest = 'a'.repeat(64);
    const plan = { finalRegionVersion: 'sensitive-final-regions-v1', resolutionVersion: 'sensitive-resolution-v1',
      sourceDigest: digest, resolutionDigest: digest, decisionDigest: digest, manualDigest: digest,
      contextDigest: digest, planDigest: digest, fill: [0,0,0,255], publishable: true, blockers: [],
      materials: [{ documentId: 'thick', pages: pages.map(({ page }) => ({
        page, width: 1, height: 1, imageSha256: digest, boxes: [],
      })) }] };
    assert.equal(finalRegionPlanSchema.safeParse(plan).success, count <= 1000);
  }
});
const script = `import json,sys
sys.dont_write_bytecode=True
sys.path[:0]=['python-core','python-core/tests']
from test_final_regions import case
from desensitizer_core.sensitive.regions import plan_final_regions
print(json.dumps(plan_final_regions(*case()),ensure_ascii=False))`;

test('real final mask plan matches the strict cross-language contract', {
  skip: !existsSync(python),
}, async () => {
  const run = spawnSync(python, ['-B', '-c', script], {
    encoding: 'utf8', maxBuffer: 4_000_000,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
  });
  assert.equal(run.status, 0, run.stderr);
  const plan = JSON.parse(run.stdout);
  assert.equal(finalRegionPlanSchema.safeParse(plan).success, true);
  assert.equal(await verifyFinalRegionPlanDigests(plan), true);
  const staged = structuredClone(plan);
  const page = staged.materials[0].pages[0];
  Object.assign(page, { width: 2400, height: 1121 });
  assert.equal(finalRegionPlanSchema.safeParse(staged).success, true);
  page.width++;
  assert.equal(finalRegionPlanSchema.safeParse(staged).success, false);
  const mutations = [
    (item) => { item.publishable = false; },
    (item) => { item.contextDigest = '0'.repeat(64); },
    (item) => { item.materials[0].pages[0].boxes[0].rowIds = []; },
    (item) => { item.materials[0].pages[0].boxes[0].bbox[2] = 100; },
    (item) => { item.materials[0].pages[0].boxes[0].fill = [0, 0, 0, 0]; },
    (item) => { item.materials[0].pages[0].page = 2; },
    (item) => { item.materials[0].pages[0].boxes[0].ruleIds.push('rule-000001'); },
    (item) => { item.materials[0].pages[0].boxes[0].extra = 'unreviewed'; },
    (item) => { item.materials[0].pages.push(structuredClone(item.materials[0].pages[0])); },
  ];
  for (const mutate of mutations) {
    const forged = structuredClone(plan);
    mutate(forged);
    const parsed = finalRegionPlanSchema.safeParse(forged);
    assert.equal(parsed.success && await verifyFinalRegionPlanDigests(parsed.data), false);
  }
});
