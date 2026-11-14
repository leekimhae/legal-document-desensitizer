import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const report = readFileSync(new URL('../../docs/verification/WB08-R4-第7次完整复测-20261114.md', import.meta.url), 'utf8');
const rows = report.split(/\r?\n/u).filter(line => line.startsWith('|') && line.endsWith('|'))
  .map(line => line.slice(1, -1).split('|').map(cell => cell.trim()));

test('seventh attempt passes import, fails parsing, and preserves eight unexecuted steps', () => {
  const steps = rows.filter(([number]) => /^\d+$/u.test(number));
  assert.deepEqual(steps.map(([number]) => Number(number)), Array.from({ length: 10 }, (_, i) => i + 1));
  assert.deepEqual(steps.map(row => row[2]), ['PASS', 'FAIL', ...Array(8).fill('UNKNOWN')]);
});

test('each input reports its own material, route, job, outcome and elapsed milliseconds', () => {
  // Immutable job and routing receipts from the seventh-run guest readback.
  const expected = [
    ['01-同名甲-合成.txt', 'dfca47f0-85f3-491e-9984-59ef54083a26', '89df18e5-f7a7-4c92-b98c-7a56f9493c03',
      'b9ea88fa-cbb7-4fc7-aeea-bc8ba63d10f6', '36276', '34153', 'PASS'],
    ['02-同名乙-合成.txt', 'f0f2cc92-127a-470e-8adb-a9a6fc8c97bd', 'e9ad920f-4e08-4a67-a9ad-548f9d352f67',
      '91378520-8316-4b91-8122-30db17ffe0e9', '35073', '30953', 'PASS'],
    ['03-文书-合成.docx', 'bf18236e-acfb-4b27-af99-bbc0069f2a34', '41b7b064-5724-40b1-967f-06772973f851',
      '887dfad3-27d9-49a6-ac00-5df00158becd', '20311', '18551', 'PASS'],
    ['04-表格-合成.html', '907c8308-736d-48c7-8480-3e767a3757f3', 'edf8861e-8e9d-4939-aca3-1da9ded28ed6',
      '36a261ee-3508-4e50-bc0f-5aec1bb46a2c', '22349', '19396', 'PASS'],
    ['05-文字-合成.pdf', 'fc70aef4-5233-46af-b9fd-f84940ef3abd', 'b59e3605-3a58-4334-9893-21d8c2e6a200',
      'b5a80637-dfb5-4742-8d72-214948934814', '29651', '15219', 'PASS'],
    ['06-全新两页扫描-合成.pdf', '6a6bde94-3470-4f4c-b449-5995b4b569c1', 'e6d0f5e0-4105-4c14-a29f-d8a83a169dec',
      '8a2a9a0c-4548-45fe-a4b3-dd37a95e3c80', '8a81f08f-48db-4452-b7ec-deb063973078', '624859', '571349', '37593', 'FAIL'],
  ];
  const materials = rows.filter(([name]) => /^0[1-6]-/u.test(name));
  assert.deepEqual(materials.map(row => row[0]), expected.map(row => row[0]));
  for (const [i, [name, ...values]] of expected.entries()) {
    const row = materials[i].slice(1).join(' ').replaceAll(/[,，](?=\d{3}(?!\d))/gu, '');
    const result = materials[i][5];
    if (i < 5) assert.match(result, /document\.md/u, name);
    else {
      assert.match(result, /未生成 ocr\.json/u);
      assert.match(result, /INVALID_RESPONSE/u);
    }
    for (const value of values) {
      if (/^\d+$/u.test(value)) assert.match(row, new RegExp('(?<!\\d)' + value + '(?!\\d)'), name);
      else assert.ok(row.includes(value), name + ' missing ' + value);
    }
  }
});

test('the report retains the worker transport failure and the separately recorded fallback failure', () => {
  for (const value of ['6a44cdc8-e3dc-4855-967e-bc5cbeef6172', 'TRANSPORT_ERROR', 'INVALID_RESPONSE',
    'IMAGE_DOMINANT', 'NO_TEXT_LAYER', '本批异常停止，请查看下方提示。']) {
    assert.ok(report.includes(value), value);
  }
});
