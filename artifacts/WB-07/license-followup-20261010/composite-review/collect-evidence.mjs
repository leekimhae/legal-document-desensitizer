import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readCentralDirectory, readEntry } from '../../../../tools/portable/zip-read.mjs';

const base = path.resolve('artifacts/WB-07/license-followup-20261010/composite-review');
const archive = 'releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/legal-redactor-portable-full-0.1.0.zip';
const analysisPath = 'artifacts/WB-07/closeout-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/fix-analysis-full.json';
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const write = (name, data) => { const target = path.join(base, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, data); return path.relative(base, target).replaceAll('\\', '/'); };
const json = (name, data) => write(name, JSON.stringify(data, null, 2) + '\n');
const analysis = JSON.parse(fs.readFileSync(analysisPath));
const components = analysis.components.filter(c => ['pypdfium2','sympy'].includes(c.name));
const names = readCentralDirectory(archive).map(e => e.name);
const selected = names.filter(n => /(?:pypdfium2(?:_raw)?(?:-5\.(?:10\.1|13\.0)\.dist-info)?\/.*(?:METADATA|REUSE\.toml|version\.json|version\.py|pdfium\.dll|LICENSE|AUTHORS)|sympy-1\.14\.0\.dist-info\/.*(?:METADATA|LICENSE|AUTHORS))/.test(n));
const extracted = selected.map(name => {
  const entry = readEntry(archive, name);
  if (!entry.sizeAgrees || !entry.crcAgrees) throw new Error('ZIP verification mismatch: '+name);
  const localFile = write('actual/'+name.replace(/^.*?\/\.runtime\//,'.runtime/'), entry.data);
  return { archiveMember: name, localFile, bytes: entry.bytes, sha256: entry.sha256, crcAgrees: entry.crcAgrees, sizeAgrees: entry.sizeAgrees };
});
json('actual-evidence.json', { generatedAt: new Date().toISOString(), archive, archiveReadScope: 'central-directory and selected license/metadata/version/DLL members only', analysisPath, components, entries: extracted });
console.log(JSON.stringify({components:components.map(c=>({id:c.id,licenseCount:c.licenseTexts.length})),selectedMembers:extracted.length,inventory:extracted.filter(e=>/METADATA|version\.json|pdfium\.dll$/.test(e.archiveMember))},null,2));

const urls = [
  ...['5.10.1','5.13.0'].flatMap(v=>[
    [`upstream/pypdfium2-${v}/README.md`, `https://raw.githubusercontent.com/pypdfium2-team/pypdfium2/${v}/README.md`],
    [`upstream/pypdfium2-${v}/REUSE.toml`, `https://raw.githubusercontent.com/pypdfium2-team/pypdfium2/${v}/REUSE.toml`],
    [`upstream/pypdfium2-${v}/pypi.json`, `https://pypi.org/pypi/pypdfium2/${v}/json`],
  ]),
  ['upstream/sympy-1.14.0/LICENSE','https://raw.githubusercontent.com/sympy/sympy/1.14.0/LICENSE'],
  ['upstream/sympy-1.14.0/AUTHORS','https://raw.githubusercontent.com/sympy/sympy/1.14.0/AUTHORS'],
  ['upstream/sympy-1.14.0/pypi.json','https://pypi.org/pypi/sympy/1.14.0/json'],
];
const fetched=[];
for (const [name,url] of urls) {
  const response = await fetch(url);
  if(!response.ok) throw new Error(response.status+' '+url);
  const data = Buffer.from(await response.arrayBuffer());
  fetched.push({ sourceUrl: url, resolvedUrl: response.url, localFile: write(name,data), bytes: data.length, sha256:hash(data), retrievedAt:new Date().toISOString() });
}
json('upstream-evidence.json', fetched);
console.log(JSON.stringify({fetched:fetched.map(e=>({file:e.localFile,bytes:e.bytes,sha256:e.sha256}))},null,2));
