import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import * as P from '../../tools/portable/profile.mjs';
import {selectRoots} from '../../tools/portable/walk.mjs';
import {readCentralDirectory,readEntry} from '../../tools/portable/zip-read.mjs';
import {digestFile} from '../../tools/portable/zip-write.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const runtime='.runtime/paddleocr-cpu/';
const wheel=runtime+'python/Lib/site-packages/';
const row=(path,text)=>({path,bytes:Buffer.byteLength(text),sha256:sha(text)});
function fixture(){
 const files=[row('python/Lib/site-packages/vendor/tests/root.pem','abc'),row('models/det/inference.json','{}')];
 const lockBytes=Buffer.from(JSON.stringify({schemaVersion:1,files}));
 return {profileId:'full',lockBytes,expectedLockSha256:sha(lockBytes),
  entries:files.map(record=>({...record,path:runtime+record.path}))};
}

test('the real complete reviewed Paddle inventory admits pinned wheel resources',()=>{
 assert.equal(typeof P.createPaddleRuntimeAllowance,'function','pinned runtime allowance is missing');
 const lockBytes=readFileSync('references/paddle/runtime-lock.json');
 const lock=JSON.parse(lockBytes),entries=lock.files.map(record=>({...record,path:runtime+record.path}));
 const selected=selectRoots(P.profileById('full').roots.filter(root=>root.from==='.runtime/paddleocr-cpu'),
  {rootDir:process.cwd(),exclusions:P.EXCLUSIONS});
 assert.deepEqual(selected.selected.map(record=>record.path).sort(),entries.map(record=>record.path).sort());
 const allowance=P.createPaddleRuntimeAllowance({profileId:'full',lockBytes,expectedLockSha256:sha(lockBytes),entries});
 const resources=['aistudio_sdk/tests/__init__.py','certifi/cacert.pem',
  'future/backports/test/badcert.pem'];
 for(const path of resources){
  const full=wheel+path,record=entries.find(record=>record.path===full);
  assert.ok(record,`actual locked fixture missing: ${path}`);
  const bytes=readFileSync(full);
  assert.equal(bytes.length,record.bytes);assert.equal(sha(bytes),record.sha256);
  assert.ok(P.FORBIDDEN_ENTRY_PATTERNS.some(rule=>rule.pattern.test(full)));
  assert.deepEqual(P.forbiddenEntryHits(P.archiveNameFor(full),allowance),[]);
 }
 const hits=entries.flatMap(record=>P.forbiddenEntryHits(record.path,allowance));
 assert.deepEqual(hits,[],'locked inventory must pass without deleting native-pinned files');
});

test('a Paddle wheel allowance cannot admit a retired parser into the archive', () => {
 const allowance = P.createPaddleRuntimeAllowance(fixture());
 for (const path of ['.runtime/markitdown-0.1.7/certifi/cacert.pem',
   'references/markitdown/runtime-lock.json', wheel+'markitdown/__init__.py',
   wheel+'mammoth-1.11.0.dist-info/METADATA']) {
   assert.ok(P.forbiddenEntryHits(P.archiveNameFor(path), allowance).includes('legacy-ocr-payload'), path);
 }
});

test('preserved baseline MarkItDown resource bytes match the current reviewed lock',t=>{
 const baseline=join(process.env.HISTORICAL_PORTABLE_DIR ?? 'releases/portable','WB08-完整复测-R4原生一致性修复-20261113.zip');
 if(!process.env.HISTORICAL_PORTABLE_DIR && !existsSync(baseline)){t.skip('preserved baseline archive is not available in this checkout');return;}
 assert.equal(digestFile(baseline),'06fdc20782ea88567447defe24a88b605433cdf91bb997144ea13be0f96ae379');
 const lockPath='references/markitdown/runtime-lock.json';
 const matches=readCentralDirectory(baseline).filter(entry=>entry.name.endsWith('/'+lockPath));
 assert.equal(matches.length,1,'expected one historical product runtime lock');
 const carrier=matches[0].name.slice(0,-lockPath.length);
 const lockBytes=readFileSync(lockPath),lock=JSON.parse(lockBytes);
 // bac92d05 updated the reviewed lock when the first-party DOCX reader replaced two packages.
 assert.equal(sha(lockBytes),'d98cca59d43b2d2c3bb66af5d9318ab2183733307641e7afc3950d6b7be2e5b2');
 const previousPin=JSON.parse(readFileSync('references/markitdown/offline-bundle.json')).entries.filter(entry=>entry.path===lockPath);
 assert.equal(previousPin.length,1);
 const archivedLock=readEntry(baseline,matches[0].name);
 assert.equal(archivedLock.crcAgrees,true);assert.equal(archivedLock.sizeAgrees,true);
 assert.equal(archivedLock.data.length,previousPin[0].bytes);assert.equal(archivedLock.sha256,previousPin[0].sha256);
 const previousLock=JSON.parse(archivedLock.data);
 for(const path of ['certifi/cacert.pem','certifi/tests/__init__.py','mpmath/tests/extratest_gamma.py']){
  const read=readEntry(baseline,carrier+'.runtime/markitdown-0.1.7/'+path);
  const record=lock.files.find(record=>record.path===path);
  const previousRecord=previousLock.files.find(record=>record.path===path);
  assert.ok(record && previousRecord,path);
  assert.equal(previousRecord.bytes,record.bytes);assert.equal(previousRecord.sha256,record.sha256);
  assert.equal(read.sizeAgrees,true);assert.equal(read.crcAgrees,true);
  assert.equal(read.data.length,record.bytes);assert.equal(read.sha256,record.sha256);
 }
});

test('runtime exceptions require the reviewed lock digest and the exact complete bytes inventory',()=>{
 assert.equal(typeof P.createPaddleRuntimeAllowance,'function');
 for(const mutation of ['lock-digest','missing','extra','bytes','digest','duplicate']){
  const input=fixture();
  if(mutation==='lock-digest')input.expectedLockSha256='0'.repeat(64);
  if(mutation==='missing')input.entries.pop();
  if(mutation==='extra')input.entries.push(row(runtime+'python/Lib/site-packages/vendor/tests/private.key','private'));
  if(mutation==='bytes')input.entries[0].bytes++;
  if(mutation==='digest')input.entries[0].sha256='0'.repeat(64);
  if(mutation==='duplicate')input.entries.push({...input.entries[0]});
  assert.throws(()=>P.createPaddleRuntimeAllowance(input),/PORTABLE_PADDLE_RUNTIME/ ,mutation);
 }
});

test('core, unlisted runtime files, case materials and non-resource forbidden shapes stay blocked',()=>{
 assert.equal(typeof P.createPaddleRuntimeAllowance,'function');
 const input=fixture(),allowance=P.createPaddleRuntimeAllowance(input);
 assert.deepEqual(P.forbiddenEntryHits(wheel+'vendor/tests/root.pem',allowance),[]);
 const core=P.createPaddleRuntimeAllowance({...input,profileId:'core'});
 for(const path of [wheel+'vendor/tests/private.key',runtime+'models/private.key',
  'artifacts/tests/root.pem','cases/private.key','tests/root.pem'])
  assert.ok(P.forbiddenEntryHits(path,allowance).length,path);
 assert.deepEqual(P.forbiddenEntryHits(wheel+'vendor/tests/root.pem',core),['test-corpus','secret-ish']);
 const illegal=wheel+'vendor/tests/__pycache__/fixture.pyc';
 assert.ok(P.forbiddenEntryHits(illegal,new Set([illegal])).includes('python-cache'));
 const unreviewed=wheel+'vendor/tests/private.key';
 assert.deepEqual(P.forbiddenEntryHits(unreviewed,new Set([unreviewed])),['test-corpus','secret-ish'],
  'an arbitrary path set is not a verified full-runtime allowance');
});

test('old OCR backends are excluded in actual embedded Python and historical package layouts',()=>{
 for(const prefix of [runtime+'packages/',wheel]){
  for(const name of ['torch/__init__.py','torchvision-0.1.dist-info/METADATA','functorch/__init__.py',
   'mineru/__init__.py','mineru_vl_utils/__init__.py']){
   const path=prefix+name;
   assert.ok(P.FORBIDDEN_ENTRY_PATTERNS.some(rule=>rule.id==='legacy-ocr-payload'&&rule.pattern.test(path)),path);
  }
 }
});
