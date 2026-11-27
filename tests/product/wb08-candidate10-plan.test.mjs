import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const PLAN_PATH = resolve(ROOT, 'docs/superpowers/plans/2026-11-27-candidate-10-wb09-closeout.md');
const planText = readFileSync(PLAN_PATH, 'utf8');

test('Candidate 10 plan covers all 6 work packages, 3 user decisions, and WB09 closeout constraints', () => {
  for (const token of [
    '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32',
    'D1',
    'D2',
    'D3',
    'WP-01',
    'WP-02',
    'WP-03',
    'WP-04',
    'WP-05',
    'WP-06',
    'THIRD-PARTY-NOTICES.md',
    'protected-material-job.ts',
    'ocr-policy.json',
    '2880×1620',
    'WSAEACCES',
  ]) {
    assert.ok(planText.includes(token), `Candidate 10 plan missing required token: ${token}`);
  }
});

test('All repository files explicitly referenced by Candidate 10 plan exist', () => {
  const referencedFiles = [
    'docs/verification/WB08-WB09-候选09独立终验结论-20261127.md',
    'docs/superpowers/plans/2026-10-19-wb07-docx-worker.md',
    'docs/superpowers/plans/2026-10-19-wb07-pdfium-evidence.md',
    'references/paddle/ocr-policy.json',
    'tools/portable/profile.mjs',
    'tools/portable/build-portable.mjs',
    'references/licenses/THIRD-PARTY-NOTICES-CANDIDATE-09-DRAFT.md',
    'contracts/acceptance/wb07-9-unknowns-resolution-matrix.json',
    'desktop/electron/release/protected-material-job.ts',
    'docs/verification/WB08-C02-P3-适配器复审与客机B09执行手册-20261125.md',
  ];
  for (const rel of referencedFiles) {
    assert.equal(existsSync(resolve(ROOT, rel)), true, `Referenced file missing: ${rel}`);
  }
});
