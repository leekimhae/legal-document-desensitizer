#!/usr/bin/env node
// Read-only: inspect saved official evidence and the actual release ZIP; emit JSON.
// Usage: node artifacts/WB-07/license-followup-20261010/composite-review/sympy/verify-sympy.mjs [actual-full-zip]
// Downloaded package contents are never imported, installed, or executed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCentralDirectory, readEntry } from '../../../../../tools/portable/zip-read.mjs';

const evidenceDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(evidenceDir, '../../../../..');
const actualZip = process.argv[2] ? resolve(process.argv[2]) : join(root,
  'releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/legal-redactor-portable-full-0.1.0.zip');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const pypiUrl = 'https://pypi.org/pypi/sympy/1.14.0/json';
const rawLicenseUrl = 'https://raw.githubusercontent.com/sympy/sympy/1.14.0/LICENSE';
const rawLatexLicenseUrl = 'https://raw.githubusercontent.com/sympy/sympy/1.14.0/sympy/parsing/latex/LICENSE.txt';
const metadataFile = join(evidenceDir, 'pypi-sympy-1.14.0.json');
const metadataBytes = readFileSync(metadataFile);
const metadata = JSON.parse(metadataBytes);
assert.equal(metadata.info.name, 'sympy');
assert.equal(metadata.info.version, '1.14.0');
const wheelRecord = metadata.urls.find((item) => item.filename === 'sympy-1.14.0-py3-none-any.whl');
assert.ok(wheelRecord, 'official PyPI version metadata must list the wheel');
const wheelPath = join(evidenceDir, wheelRecord.filename);
const wheelBytes = readFileSync(wheelPath);
assert.equal(wheelBytes.length, wheelRecord.size);
assert.equal(sha256(wheelBytes), wheelRecord.digests.sha256);
assert.equal(wheelRecord.digests.sha256, 'e091cc3e99d2141a0ba2847328f5479b05d94a6635cb96148ccb3f34671bd8f5');

function readChecked(path, member) {
  const result = readEntry(path, member);
  assert.equal(result.crcAgrees, true, `${member}: CRC mismatch`);
  assert.equal(result.sizeAgrees, true, `${member}: size mismatch`);
  return result;
}

const sourceDirectory = readCentralDirectory(wheelPath);
const actualDirectory = readCentralDirectory(actualZip);
const mainLicenseMember = 'sympy-1.14.0.dist-info/licenses/LICENSE';
const authorsMember = 'sympy-1.14.0.dist-info/licenses/AUTHORS';
const packageMetadataMember = 'sympy-1.14.0.dist-info/METADATA';
const sourceMainLicense = readChecked(wheelPath, mainLicenseMember);
const rawLicenseBytes = readFileSync(join(evidenceDir, 'raw-LICENSE.txt'));
assert.ok(rawLicenseBytes.equals(sourceMainLicense.data), 'raw source LICENSE must match official wheel');
assert.equal(sourceMainLicense.sha256, '07a5e9819f727b4986ad2829c7a29a6320d42575f720eb24d71b7fef573a0286');
const rawLatexLicenseBytes = readFileSync(join(evidenceDir, 'raw-latex-LICENSE.txt'));
const latexLicenseMember = 'sympy/parsing/latex/LICENSE.txt';
const sourceLatexLicense = readChecked(wheelPath, latexLicenseMember);
assert.ok(rawLatexLicenseBytes.equals(sourceLatexLicense.data), 'raw LaTeX LICENSE must match official wheel');
assert.equal(sourceLatexLicense.sha256, '007bc30a58fa40a996e772047120de4eaf31f5110e4f9c3b5f93fcdfbe2eaca1');

const licenseGroups = [
  { component: 'SymPy main', license: 'BSD-3-Clause', mainLicenseLines: [1, 28], conditionLines: [8, 15], scope: 'Default project code, subject to stated subcomponent rules' },
  { component: 'Diofant patches', license: 'BSD-3-Clause', mainLicenseLines: [32, 63], conditionLines: [43, 50], scope: 'Patches taken from Diofant; the license does not enumerate the exact patch files', fileAttributionResolved: false },
  { component: 'multipledispatch', license: 'BSD-3-Clause', mainLicenseLines: [67, 97], conditionLines: [77, 84], prefix: 'sympy/multipledispatch/' },
  { component: 'PyDy examples', license: 'BSD-3-Clause', mainLicenseLines: [101, 128], conditionLines: [110, 117], prefix: 'sympy/parsing/autolev/tests/pydy-example-repo/' },
  { component: 'latex2sympy', license: 'MIT', mainLicenseLines: [132, 153], conditionLines: [144, 145], prefix: 'sympy/parsing/latex/', localLicense: { member: latexLicenseMember, lines: [1, 21], conditionLines: [12, 13] } },
];
const lines = rawLicenseBytes.toString('utf8').split('\n');
assert.ok(lines[31].startsWith('Patches that were taken from the Diofant project'));
assert.ok(lines[66].startsWith('Submodules taken from the multipledispatch project'));
assert.ok(lines[100].startsWith('The files under the directory sympy/parsing/autolev/tests/pydy-example-repo'));
assert.ok(lines[131].startsWith('The files under the directory sympy/parsing/latex'));

const componentPrefixes = licenseGroups.filter((group) => group.prefix).map((group) => group.prefix);
const relevantMemberNames = new Set([mainLicenseMember, authorsMember, packageMetadataMember]);
for (const entry of sourceDirectory) {
  if (componentPrefixes.some((prefix) => entry.name.startsWith(prefix))) relevantMemberNames.add(entry.name);
}
const sourceMembers = [...relevantMemberNames].sort().map((name) => {
  const result = readChecked(wheelPath, name);
  return { member: name, bytes: result.bytes, sha256: result.sha256, crcAgrees: true, sizeAgrees: true,
    sourceUrl: wheelRecord.url, sourceWheelSha256: wheelRecord.digests.sha256 };
});
const runtimes = [
  { id: 'markitdown-0.1.7', prefix: '法律文书脱敏助手-便携版/.runtime/markitdown-0.1.7/' },
  { id: 'mineru-3.4.5-cpu', prefix: '法律文书脱敏助手-便携版/.runtime/mineru-3.4.5-cpu/packages/' },
];
const actualRuntimes = runtimes.map((runtime) => {
  const members = sourceMembers.map((sourceMember) => {
    const actualMember = runtime.prefix + sourceMember.member;
    const result = readChecked(actualZip, actualMember);
    assert.equal(result.sha256, sourceMember.sha256, `${actualMember}: official source mismatch`);
    const version = sourceMember.member === packageMetadataMember
      ? /^Version: (.+)$/m.exec(result.data.toString('utf8'))?.[1] : undefined;
    if (version !== undefined) assert.equal(version, '1.14.0');
    return { member: actualMember, relativeMember: sourceMember.member, bytes: result.bytes,
      sha256: result.sha256, crcAgrees: true, sizeAgrees: true,
      sourceMember: sourceMember.member, sourceSha256: sourceMember.sha256, matchesSource: true,
      ...(version === undefined ? {} : { version }) };
  });
  const componentMembership = componentPrefixes.map((prefix) => {
    const sourceNames = sourceDirectory.filter((entry) => entry.name.startsWith(prefix)).map((entry) => entry.name).sort();
    const actualNames = actualDirectory.filter((entry) => entry.name.startsWith(runtime.prefix + prefix))
      .map((entry) => entry.name.slice(runtime.prefix.length)).sort();
    assert.deepEqual(actualNames, sourceNames, `${runtime.id}/${prefix}: member set differs`);
    return { prefix, actualMembers: actualNames.length, sourceMembers: sourceNames.length,
      memberSetsMatch: true, actualMemberNames: actualNames, sourceMemberNames: sourceNames };
  });
  return { ...runtime, version: '1.14.0', members, componentMembership };
});
const report = {
  schemaVersion: 1,
  verifiedAt: new Date().toISOString(),
  package: { name: 'sympy', version: '1.14.0' },
  result: 'passed',
  verificationScope: 'The complete bundled multipledispatch, parsing/latex, and PyDy-example member sets, plus main LICENSE, AUTHORS, and package METADATA, in both actual runtimes; this is not a whole-package per-file provenance audit.',
  aggregateSpdxExpression: 'BSD-3-Clause AND MIT',
  aggregateExpressionResolved: true,
  rationale: 'BSD-3-Clause project/components and the MIT LaTeX component are simultaneously shipped under their respective terms; they are not an OR choice.',
  actualArchive: { path: relative(root, actualZip).replaceAll('\\', '/'), archiveHashScope: 'Whole-archive SHA is supplied by parent acceptance evidence, not recomputed by this focused check' },
  officialSources: {
    pypi: { url: pypiUrl, evidenceFile: 'pypi-sympy-1.14.0.json', bytes: metadataBytes.length, sha256: sha256(metadataBytes), infoLicense: metadata.info.license, infoLicenseExpression: metadata.info.license_expression ?? null, metadataFieldUsedToDetermineLicense: false },
    wheel: { url: wheelRecord.url, evidenceFile: wheelRecord.filename, bytes: wheelBytes.length, sha256: sha256(wheelBytes), expectedPyPiSha256: wheelRecord.digests.sha256, expectedPyPiBytes: wheelRecord.size, matchesPyPi: true },
    rawLicense: { url: rawLicenseUrl, evidenceFile: 'raw-LICENSE.txt', bytes: rawLicenseBytes.length, sha256: sha256(rawLicenseBytes), matchesWheel: true, lineNumberBasis: 'Original raw UTF-8 source, one-based; blank lines retained' },
    rawLatexLicense: { url: rawLatexLicenseUrl, evidenceFile: 'raw-latex-LICENSE.txt', bytes: rawLatexLicenseBytes.length, sha256: sha256(rawLatexLicenseBytes), matchesWheel: true },
  },
  licenseGroups,
  sourceMembers,
  actualRuntimes,
  noticeRetention: { completeMainLicenseRequired: true, removePyDySection: false, reason: 'PyDy examples are absent from actual runtimes and the official wheel, but the shipped full upstream main LICENSE is preserved without deleting its PyDy notice.', latexIndependentMitNoticeRetained: true },
  limitations: [
    'The upstream main LICENSE identifies Diofant-derived patches without enumerating exact files. No exact Diofant per-file attribution is claimed. Its BSD-3-Clause rule matches the main license class, so this limitation does not prevent the aggregate BSD-3-Clause AND MIT conclusion.',
    'AUTHORS and package metadata do not establish subcomponent licensing; the conclusion uses actual retained license texts, complete scoped member sets, and official wheel byte comparisons.',
    'This focused evidence does not substitute for full product acceptance or a legal opinion.',
  ],
  execution: { readOnly: true, installedDownloads: false, executedDownloads: false, productTestsRun: false, verificationScript: 'verify-sympy.mjs' },
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
