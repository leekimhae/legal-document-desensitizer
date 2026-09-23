import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { sensitiveRegionPlanSchema } from '../../desktop/shared/region-contract.ts';

const python = '.runtime/python/python.exe';
const script = `import json, sys
sys.dont_write_bytecode = True
sys.path.insert(0, 'python-core')
from desensitizer_core import sensitive
from desensitizer_core.sensitive.regions import plan_regions
with open('tests/product/fixtures/region-materials.json', encoding='utf-8') as file:
    materials = json.load(file)['cases'][0]['materials']
documents = [{'documentId': item['documentId'], 'text': item['text']} for item in materials]
policy = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(sensitive.IMPLEMENTED_IDS)}
receipt = sensitive.resolve(documents, policy, [])
print(json.dumps(plan_regions(materials, receipt), ensure_ascii=False))`;

test('the real Python coordinate plan parses at the case boundary without image output', {
  skip: !existsSync(python),
}, () => {
  const run = spawnSync(python, ['-B', '-c', script], { encoding: 'utf8', maxBuffer: 4_000_000,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(run.status, 0, run.stderr);
  const generated = JSON.parse(run.stdout);
  const parsed = sensitiveRegionPlanSchema.safeParse(generated);
  assert.equal(parsed.success, true, JSON.stringify(generated.materials.flatMap((material) =>
    material.pages.flatMap((page) => page.occurrences.map((row) => row.token)))));
  const plan = parsed.data;
  assert.ok(plan.materials[0].pages[0].blocks.length > 0);
  assert.equal('output' in plan.materials[0].pages[0], false);
  const forged = structuredClone(plan);
  forged.materials[0].pages[0].output = { image: 'unsafe' };
  assert.equal(sensitiveRegionPlanSchema.safeParse(forged).success, false);
});
