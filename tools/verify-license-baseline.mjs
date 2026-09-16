import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const gitObjectPattern = /^[0-9a-f]{40}$/;
const expectedComponents = new Map([
  ['reference-main-source', {
    revision: '033b1e545bddf43d96d626d2b97783ef9316cb83',
    declaredLicense: 'MIT (README statement only; no root license file)',
    licenseStatus: 'ambiguous',
    distributionDecision: 'blocked',
    conditions: ['ideas-only', 'no-source-copy', 'require-standard-root-license-or-written-rightsholder-clarification'],
  }],
  ['reference-format-converter', {
    revision: '033b1e545bddf43d96d626d2b97783ef9316cb83',
    declaredLicense: 'MIT',
    licenseStatus: 'clear-for-component-only',
    distributionDecision: 'excluded',
    conditions: ['include-mit-license-if-reused', 'audit-resolved-npm-dependencies-in-T00.3'],
  }],
  ['markitdown', {
    revision: 'e57e33291f10e1bb9e3ae26885f735477994f48d',
    declaredLicense: 'MIT',
    licenseStatus: 'clear-with-notices',
    distributionDecision: 'conditional',
    conditions: ['include-mit-license', 'preserve-verbatim-third-party-notices', 'pin-release-and-hashes-in-T03.1', 'audit-resolved-python-dependencies-in-T00.3'],
  }],
  ['mineru-source', {
    revision: '4fe4bde114a23ee5dd637eae99b767f4669bf58c',
    declaredLicense: 'LicenseRef-MinerU-Open-Source-License-2026',
    licenseStatus: 'custom-apache-2.0-plus-additional-terms',
    distributionDecision: 'conditional',
    conditions: ['include-mineru-custom-license', 'include-apache-2.0-license', 'retain-attribution-notices', 'mark-modified-mineru-files', 'check-100m-mau-or-usd20m-monthly-revenue-threshold', 'prominent-mineru-attribution-for-online-services', 'pin-release-and-hashes-in-T04.1'],
  }],
  ['mineru-vlm-weights', {
    revision: 'bff20d4ae2bf202df9f45284b4d43681555a97ed',
    declaredLicense: 'Apache-2.0',
    licenseStatus: 'clear-at-model-card-level',
    distributionDecision: 'conditional',
    conditions: ['include-apache-2.0-license', 'retain-model-card-attribution', 'pin-weight-revision-and-file-checksums-in-T04.1', 'audit-inference-runtime-in-T00.3'],
  }],
  ['mineru-pipeline-weights', {
    revision: 'ed6b654c018d742e65a17671e379c5e6ecc87ec9',
    declaredLicense: 'AGPL-3.0 repository declaration with incomplete per-submodel clarity',
    licenseStatus: 'mixed-or-ambiguous',
    distributionDecision: 'blocked',
    conditions: ['do-not-bundle-in-closed-portable-zip', 'obtain-written-clarification-or-design-complete-agpl-compliance', 'build-per-submodel-license-matrix-in-T04.1'],
  }],
]);
const expectedEvidence = new Map([
  ['reference-main-source', [
    ['README.md', 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/README.md', '12ac77d3502d40334dfc7a888c0d0b4bcff177d9', 16123],
  ]],
  ['reference-format-converter', [
    ['format-converter/LICENSE-flyingmouse-format.txt', 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/format-converter/LICENSE-flyingmouse-format.txt', '5873ce86f60b166053523e579be08fa7b5bb46e1', 1064],
    ['format-converter/package.json', 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/format-converter/package.json', 'adbc2be7914aee6455d7c5b0c39c0f3191848f88', 688],
  ]],
  ['markitdown', [
    ['LICENSE', 'https://github.com/microsoft/markitdown/blob/e57e33291f10e1bb9e3ae26885f735477994f48d/LICENSE', '9e841e7a26e4eb057b24511e7b92d42b257a80e5', 1141],
    ['packages/markitdown/ThirdPartyNotices.md', 'https://github.com/microsoft/markitdown/blob/e57e33291f10e1bb9e3ae26885f735477994f48d/packages/markitdown/ThirdPartyNotices.md', '44edd8f26f6e089b1cb4288a32d43138f044388c', 12799],
  ]],
  ['mineru-source', [
    ['LICENSE.md', 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/LICENSE.md', '6496f953085e712b9e1724681661b73d534fa5d8', 3301],
    ['README.md', 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/README.md', 'd056e5ca21a9f45504cbdecf74e6d25c3bb750b8', 40453],
    ['mineru/utils/enum_class.py', 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/utils/enum_class.py', 'd666903c2410221bd7fae757c65aab93f67c8eca', 3933],
    ['mineru/cli/models_download.py', 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/cli/models_download.py', 'da7bd4688179237f904f1b1a9833c6801e6d7cb9', 5219],
    ['mineru/utils/models_download_utils.py', 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/utils/models_download_utils.py', 'd059132bb2d7bca06a898b47b970e5b21b59ba03', 13159],
  ]],
  ['mineru-vlm-weights', [
    ['README.md', 'https://huggingface.co/opendatalab/MinerU2.5-Pro-2605-1.2B/blob/bff20d4ae2bf202df9f45284b4d43681555a97ed/README.md'],
    ['Hugging Face model API', 'https://huggingface.co/api/models/opendatalab/MinerU2.5-Pro-2605-1.2B/revision/bff20d4ae2bf202df9f45284b4d43681555a97ed', undefined, undefined, 'apache-2.0'],
  ]],
  ['mineru-pipeline-weights', [
    ['README.md', 'https://huggingface.co/opendatalab/PDF-Extract-Kit-1.0/blob/ed6b654c018d742e65a17671e379c5e6ecc87ec9/README.md'],
    ['models/MFR/unimernet_hf_small_2503/README.md', 'https://huggingface.co/opendatalab/PDF-Extract-Kit-1.0/blob/ed6b654c018d742e65a17671e379c5e6ecc87ec9/models/MFR/unimernet_hf_small_2503/README.md'],
    ['Hugging Face model API', 'https://huggingface.co/api/models/opendatalab/PDF-Extract-Kit-1.0/revision/ed6b654c018d742e65a17671e379c5e6ecc87ec9', undefined, undefined, null],
  ]],
]);
const expectedReferenceAbsenceEvidence = {
  tree: '49abdfdf995c83e090890235cfaeaa065d213317',
  entryCount: 47,
  checkedRootPaths: ['LICENSE', 'LICENSE.md', 'COPYING', 'COPYING.md'],
  foundRootPaths: [],
  licenseApiUrl: 'https://api.github.com/repos/Lirunyi-123/legal-document-desensitizer/license?ref=033b1e545bddf43d96d626d2b97783ef9316cb83',
  licenseApiStatus: 404,
};
const expectedReleaseGates = [
  {
    id: 'reference-source-copy',
    status: 'blocked',
    resolution: 'Keep implementation independent unless a standard root license or written rightsholder clarification is obtained.',
  },
  {
    id: 'mineru-pipeline-weight-bundling',
    status: 'blocked',
    resolution: 'Do not put PDF-Extract-Kit pipeline weights in the portable ZIP until every shipped submodel has a compatible documented license or an AGPL compliance design is approved.',
  },
];
const expectedFollowUps = [
  'T00.3 resolved dependency and security audit',
  'T03.1 MarkItDown release and hash pin',
  'T04.1 MinerU source/model release and checksum pin',
  'T09.5 final shipped-file license scan and NOTICE replacement',
];
const expectedNoticeSha256 = 'b835f2650e6ad554b91faee2aa66407e61dc0beffcb6f3a8aeaf8a80b914d5c5';

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function validateEvidence(component) {
  invariant(Array.isArray(component.evidence) && component.evidence.length > 0, `${component.id} must include evidence`);
  const expected = expectedEvidence.get(component.id);
  invariant(component.evidence.length === expected.length, `${component.id} evidence list does not match the reviewed evidence`);
  const seenPaths = new Set();
  for (const evidence of component.evidence) {
    invariant(typeof evidence.path === 'string' && evidence.path.length > 0, `${component.id} evidence path must not be empty`);
    invariant(!seenPaths.has(evidence.path), `${component.id} has duplicate evidence path: ${evidence.path}`);
    seenPaths.add(evidence.path);
    invariant(typeof evidence.url === 'string' && evidence.url.startsWith('https://'), `${component.id} evidence URL must use HTTPS`);
    const reviewed = expected.find(([path]) => path === evidence.path);
    invariant(reviewed !== undefined, `${component.id} has unexpected evidence path: ${evidence.path}`);
    invariant(evidence.url === reviewed[1], `${component.id} evidence URL does not match reviewed evidence: ${evidence.path}`);
    if (evidence.sha !== undefined) invariant(gitObjectPattern.test(evidence.sha), `${component.id} evidence sha must be a Git object id`);
    if (evidence.size !== undefined) invariant(Number.isInteger(evidence.size) && evidence.size > 0, `${component.id} evidence size must be positive`);
    invariant(evidence.sha === reviewed[2] && evidence.size === reviewed[3] && evidence.reportedLicense === reviewed[4], `${component.id} evidence identity does not match: ${evidence.path}`);
  }
}

export function validateLicenseBaseline(baseline, notice) {
  invariant(baseline?.schemaVersion === 1, 'schemaVersion must be 1');
  invariant(baseline?.auditId === 'T00.2', 'auditId must be T00.2');
  invariant(typeof baseline?.legalNotice === 'string' && baseline.legalNotice.includes('not a legal opinion'), 'engineering legal disclaimer is required');
  invariant(Array.isArray(baseline?.components), 'components must be an array');
  invariant(baseline.components.length === expectedComponents.size, 'baseline must contain exactly six reviewed components');

  const seen = new Set();
  for (const component of baseline.components) {
    invariant(expectedComponents.has(component.id), `unexpected component: ${component.id}`);
    invariant(!seen.has(component.id), `duplicate component: ${component.id}`);
    seen.add(component.id);

    const expected = expectedComponents.get(component.id);
    invariant(gitObjectPattern.test(component.revision ?? ''), `${component.id} revision must be a Git object id`);
    invariant(component.revision === expected.revision, `${component.id} revision does not match the reviewed evidence`);
    invariant(component.declaredLicense === expected.declaredLicense, `${component.id} license does not match the reviewed evidence`);
    invariant(component.licenseStatus === expected.licenseStatus, `${component.id} license status does not match the reviewed evidence`);
    invariant(component.inclusionStatus === 'not-included', `${component.id} must remain not-included during T00.2`);
    invariant(component.distributionDecision === expected.distributionDecision, `${component.id} distribution decision must remain ${expected.distributionDecision}`);
    invariant(Array.isArray(component.conditions), `${component.id} conditions must be an array`);
    if (component.id === 'markitdown') invariant(component.conditions.includes('preserve-verbatim-third-party-notices'), 'markitdown must preserve upstream third-party notices verbatim');
    invariant(JSON.stringify(component.conditions) === JSON.stringify(expected.conditions), `${component.id} conditions do not match the reviewed evidence`);
    validateEvidence(component);
  }
  for (const id of expectedComponents.keys()) invariant(seen.has(id), `missing component: ${id}`);

  const reference = baseline.components.find(({ id }) => id === 'reference-main-source');
  invariant(JSON.stringify(reference.absenceEvidence) === JSON.stringify(expectedReferenceAbsenceEvidence), 'reference-main-source license absence evidence does not match the reviewed snapshot');

  invariant(JSON.stringify(baseline?.releaseGates) === JSON.stringify(expectedReleaseGates), 'release gates do not match the reviewed T00.2 decisions');
  invariant(JSON.stringify(baseline?.requiredFollowUps) === JSON.stringify(expectedFollowUps), 'required follow-ups do not match the reviewed T00.2 decisions');

  if (typeof notice === 'string') notice = notice.replaceAll('\r\n', '\n');
  invariant(typeof notice === 'string' && notice.startsWith('# Third-Party Notices — DRAFT / 草案\n'), 'NOTICE must remain explicitly marked as a draft during T00.2');
  invariant(notice.includes('当前仓库尚未捆绑这些第三方组件'), 'NOTICE must state that T00.2 has not bundled third-party components');
  for (const id of expectedComponents.keys()) invariant(notice.includes(`\`${id}\``), `NOTICE missing component: ${id}`);
  const normalizedNotice = notice.replaceAll('\r\n', '\n');
  const noticeSha256 = createHash('sha256').update(normalizedNotice).digest('hex');
  invariant(baseline?.noticeNormalizedSha256 === expectedNoticeSha256 && noticeSha256 === expectedNoticeSha256, 'NOTICE content does not match the reviewed T00.2 draft');

  return {
    componentCount: baseline.components.length,
    blockedCount: baseline.components.filter(({ distributionDecision }) => distributionDecision === 'blocked').length,
  };
}

async function main() {
  const baselinePath = resolve(process.argv[2] ?? 'references/licenses/T00.2-license-baseline.json');
  const noticePath = resolve(process.argv[3] ?? 'THIRD_PARTY_NOTICES.DRAFT.md');
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  const notice = await readFile(noticePath, 'utf8');
  const result = validateLicenseBaseline(baseline, notice);
  process.stdout.write(`T00.2 license baseline: ${result.componentCount} components, ${result.blockedCount} blocked from distribution\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    process.stderr.write(`[license-baseline] ${error.message}\n`);
    process.exitCode = 1;
  });
}
