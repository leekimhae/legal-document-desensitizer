// Draft evidence-only checker. This never runs acceptance, closes WB-06, or writes Git.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,lstat,realpath,readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve,dirname,join,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureInventory,sha} from '../prepare-fix-20261009/source-inventory.mjs';
import {verifyCurrentV2Package} from '../../../tools/wb05/current-package-evidence.mjs';
import {CATEGORY_NAMES,MEMBERSHIP,CLOSING_CHECK,TEST_ROOTS} from '../../../tools/regression/categories.mjs';

const own=fileURLToPath(import.meta.url),here=dirname(own),repo=resolve(here,'../../..');
const runId='e83f84e3-7f31-4c8a-9b4b-a8ed0d0b7e50';
const fullDir='artifacts/WB-06/final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1';
const packageDir='artifacts/WB-06/package-prepare-7fea9ea2-30d2-492f-8e00-f6021819fb59';
const nativeDir='artifacts/WB-06/native-prepare-8d278542-dbb3-49fd-b9e0-2b3744c91fc8';
const preflightDir='artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b';
const canonicalPackage='artifacts/WB-05/packaged-acceptance.json';
const canonicalFull='artifacts/T09.1/full-regression-acceptance.json';
const shaPattern=/^[a-f0-9]{64}$/;
const stamp=()=>new Date().toISOString();
const hashFile=path=>new Promise((done,fail)=>{const hash=createHash('sha256');
  createReadStream(path).on('data',bytes=>hash.update(bytes)).on('error',fail).on('end',()=>done(hash.digest('hex')));});
async function absent(path){try{await lstat(path);return false;}catch(error){if(error.code==='ENOENT')return true;throw error;}}
function pathOf(name){
  assert.equal(typeof name,'string');assert.ok(name&&!name.includes('\\')&&!name.includes('\0'));
  assert.ok(!isAbsolute(name)&&!name.split('/').some(part=>!part||part==='.'||part==='..'));
  const path=resolve(repo,name),rel=relative(repo,path).replaceAll('\\','/');
  assert.equal(rel,name,'repository-relative canonical path required');return path;
}
async function regular(path,{nonEmpty=true}={}){
  const info=await lstat(path);assert.equal(info.isFile(),true,'regular file required');
  if(nonEmpty)assert.ok(info.size>0,'nonempty receipt/log required');
  let cursor=path;while(true){assert.equal((await lstat(cursor)).isSymbolicLink(),false,'link refused');
    const next=dirname(cursor);if(next===cursor)break;cursor=next;}
  assert.equal((await realpath(dirname(path))).toLowerCase(),resolve(dirname(path)).toLowerCase(),'resolved parent drift');
  return info;
}
async function jsonAt(name){const path=pathOf(name);await regular(path);return JSON.parse(await readFile(path,'utf8'));}
function mapShape(map,label){assert.ok(map&&typeof map==='object'&&!Array.isArray(map),label);
  assert.ok(Object.keys(map).length>0,label+' empty');for(const [name,hash]of Object.entries(map)){pathOf(name);assert.match(hash,shaPattern,label+': '+name);}}
async function verifyMap(map,label){mapShape(map,label);for(const [name,hash]of Object.entries(map)){
  await regular(pathOf(name),{nonEmpty:false});assert.equal(await hashFile(pathOf(name)),hash,label+': '+name);}}
async function historicalMap(map,label){mapShape(map,label);for(const [name,hash]of Object.entries(map)){
  // The full runner intentionally replaces this canonical file. Its prior bytes must
  // still exist as the runner's separate, byte-identical retained snapshot.
  const retained=name===canonicalFull?fullDir+'/prior-t091-before.json':name;
  await regular(pathOf(retained),{nonEmpty:false});assert.equal(await hashFile(pathOf(retained)),hash,label+': '+name);}}
function date(value){assert.ok(Number.isFinite(Date.parse(value)),'timestamp required');return Date.parse(value);}
function interval(row){assert.ok(date(row.endedAt)>=date(row.startedAt),'completion before start');}
function boundary(value){assert.equal(value.closed,false);assert.equal(value.formalAcceptance,false);
  assert.equal(value.productionReady,false);assert.equal(value.powerLossTested,false);}
function currentHead(){const row=spawnSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8',windowsHide:true});
  assert.equal(row.error,undefined);assert.equal(row.status,0,row.stderr);assert.equal(row.signal,null);return row.stdout.trim();}
function ancestor(commit,head){const row=spawnSync('git',['merge-base','--is-ancestor',commit,head],{cwd:repo,encoding:'utf8',windowsHide:true});
  assert.equal(row.error,undefined);assert.equal(row.status,0,'candidate commit must be an ancestor: '+commit);assert.equal(row.signal,null);}
export function assertLaunchPassed(row,errorKey){assert.equal(row.exitCode,0);assert.equal(row.signal,null);assert.equal(row[errorKey],null);}
export function assertFrozenSources(current,expected){assert.deepEqual(current,expected,'current source/payload drift');}
export async function verifyIsolatedReceipt(receipt,{absentPath=absent}={}){
  for(const [key,value]of Object.entries({exitCode:0,childExitCode:0,signal:null,failure:null,removed:true,managedCacheRemoved:true}))
    assert.equal(receipt[key],value,'isolated '+key);
  interval(receipt);assert.equal(typeof receipt.tempRoot,'string');assert.ok(isAbsolute(receipt.tempRoot));
  assert.equal(typeof receipt.managedCacheRoot,'string');assert.equal(dirname(receipt.managedCacheRoot),receipt.tempRoot);
  assert.equal(await absentPath(receipt.tempRoot),true,'owned Temp remains');assert.equal(await absentPath(receipt.managedCacheRoot),true,'managed cache remains');
}
const isolated=verifyIsolatedReceipt;
export function tap(log,expectedSummaries=1,includeTodo=true){const result={};
  for(const key of ['tests','pass','fail','cancelled','skipped',...(includeTodo?['todo']:[])]){
    const clean=log.replace(/\x1b\[[0-9;]*m/g,'');
    const rows=[...clean.matchAll(new RegExp(`^\\s*[#ℹ]\\s+${key}\\s+(\\d+)\\s*$`,'gm'))].map(row=>Number(row[1]));
    assert.equal(rows.length,expectedSummaries,'TAP summaries: '+key);result[key]=rows;}
  for(let i=0;i<expectedSummaries;i++){assert.ok(result.tests[i]>0);assert.equal(result.pass[i],result.tests[i]);
    for(const key of ['fail','cancelled','skipped',...(includeTodo?['todo']:[])])assert.equal(result[key][i],0,key);}
  return expectedSummaries===1?Object.fromEntries(Object.entries(result).map(([key,values])=>[key,values[0]])):
    {product:Object.fromEntries(Object.entries(result).map(([key,values])=>[key,values[0]])),demo:Object.fromEntries(Object.entries(result).map(([key,values])=>[key,values[1]]))};
}
async function discovered(){const files=[];async function walk(name){for(const entry of await readdir(pathOf(name),{withFileTypes:true})){
  const next=name+'/'+entry.name;if(entry.isDirectory())await walk(next);else if(entry.isFile()&&(entry.name.endsWith('.test.mjs')||/^test_.+\.py$/.test(entry.name)))files.push(next);}}
  for(const root of TEST_ROOTS)await walk(root);return files.sort();}
async function snapshot(name,freeze,freezeHash){const value=await jsonAt(name);
  assert.equal(value.head,freeze.candidateHead);assert.equal(value.freezeSha256,freezeHash);
  assert.equal(value.driverSha256,freeze.driverSha256);assert.deepEqual(value.helperSha256,freeze.helperSha256);
  assert.deepEqual(value.packageReceipt,freeze.packageReceipt);assert.deepEqual(value.protectedRawSha256,freeze.protectedRawSha256);
  assert.deepEqual(value.sources,freeze.sourceMap);date(value.at);return value;}
async function rawCopies(entries){assert.ok(entries&&Object.keys(entries).length>0,'raw copy manifest empty');
  for(const [name,row]of Object.entries(entries)){pathOf(name);const copy=pathOf(packageDir+'/'+row.copy);
    assert.ok(row.copy&&!row.copy.includes('..'),'raw copy traversal');assert.match(row.sha256,shaPattern);
    assert.equal((await regular(copy,{nonEmpty:row.nonEmpty})).size,row.bytes);assert.equal(await hashFile(copy),row.sha256);
    if(name!==canonicalPackage){await regular(pathOf(name),{nonEmpty:row.nonEmpty});assert.equal(await hashFile(pathOf(name)),row.sha256,'raw original drift: '+name);}}
}
async function normalizedSubset(map,freeze){mapShape(map,'prerequisite source subset');
  for(const [name,hash]of Object.entries(map)){assert.ok(Object.hasOwn(freeze.sourceMap,name),'unfrozen prerequisite source: '+name);
    const bytes=await readFile(pathOf(name));assert.equal(sha(bytes),freeze.sourceMap[name],'prerequisite current bytes');
    assert.equal(sha(bytes.toString('utf8').replaceAll('\r\n','\n')),hash,'prerequisite normalized source: '+name);}}
export function assertFinalReview(review,{candidateHead,inventorySha256,checkerSha256,completedAfter,reviewedSha256}){
  assert.ok(review&&typeof review==='object','final independent review required');
  assert.equal(review.schemaVersion,1);assert.equal(review.task,'WB-06');assert.equal(review.kind,'final-independent-evidence-review');
  assert.equal(review.verdict,'no-blocking-findings');assert.deepEqual(review.blockingFindings,[]);
  assert.equal(typeof review.reviewer,'string');assert.ok(review.reviewer.trim());assert.equal(review.candidateHead,candidateHead);
  assert.equal(review.inventorySha256,inventorySha256);assert.equal(review.checkerSha256,checkerSha256);
  assert.ok(date(review.completedAt)>=date(completedAfter),'review must follow all six gates');
  assert.deepEqual(review.reviewedSha256,reviewedSha256,'review must cover exact actual inputs');
  assert.deepEqual([...review.scope].sort(),['actual-package','cleanup','final-six-gates','named-prerequisites','old-raw-preservation','source-payload-zip'].sort());
}

// The exact full-report measurement guard is copied from the reviewed frozen driver below.
// It separates report checks, the separately executed closing contract, and category overlap.
function assertFullReport(report, row, freeze, expectation) {
  const { channel: expectedChannel, discoveredFiles } = expectation;
  assert.equal(report.task, 'T09.1'); assert.equal(report.mode, 'full'); assert.equal(report.status, 'passed');
  assert.equal(report.syntheticOnly, true); assert.equal(report.productionReady, false);
  assert.deepEqual(report.carriedFromPrevious, []); assert.deepEqual(report.discardedReadings, []);
  assert.ok(Number.isFinite(Date.parse(report.generatedAt)));
  assert.ok(Date.parse(report.generatedAt) >= Date.parse(row.startedAt), 'prior T09.1 report is not a new reading');
  assert.ok(Date.parse(report.generatedAt) <= Date.parse(row.endedAt), 'report time outside this step');
  assert.equal(report.environment.channel, expectedChannel); assert.deepEqual(report.environment.channels, [expectedChannel]);
  assert.equal(report.environment.targetTimeoutMs, 900000); assert.equal(report.environment.windowMs, 0);
  assert.equal(report.environment.stoppedEarly, false);
  assert.deepEqual(report.plan.categoryNamesRequired, CATEGORY_NAMES);
  assert.deepEqual(report.measuredThisRun, report.plan.categoryNamesRequired);
  const m = report.measurements;
  for (const key of ['casesRead', 'casesPassed', 'filesMeasured', 'uniqueTestFiles'])
    assert.ok(Number.isSafeInteger(m[key]) && m[key] > 0, `full ${key}`);
  assert.equal(m.casesPassed, m.casesRead);
  for (const key of ['casesFailed', 'filesPending', 'crashes']) assert.equal(m[key], 0, `full ${key}`);
  for (const key of ['observedRed', 'extraRed', 'missingRed', 'pendingRed']) assert.deepEqual(m[key], [], `full ${key}`);
  assert.equal(m.byCategory.length, CATEGORY_NAMES.length);
  assert.deepEqual(m.byCategory.map(category => category.name), report.plan.categoryNamesRequired);
  assert.deepEqual(Object.keys(MEMBERSHIP).sort(), [...CATEGORY_NAMES].sort(), 'current membership category names');
  const declaredUniqueFiles = [...new Set(CATEGORY_NAMES.flatMap(name => MEMBERSHIP[name]))].sort();
  assert.deepEqual(discoveredFiles, declaredUniqueFiles, 'current disk discovery differs from complete membership');
  assert.ok(declaredUniqueFiles.includes(CLOSING_CHECK), 'closing contract must remain declared');
  assert.equal(m.uniqueTestFiles, discoveredFiles.length, 'unique discovered file count');
  assert.equal(report.plan.discoveredTestFiles, discoveredFiles.length, 'plan discovery count');
  assert.equal(report.plan.claimedTestFiles, declaredUniqueFiles.length, 'plan claimed count');
  const expectedTargetCount = CATEGORY_NAMES.reduce((sum, name) =>
    sum + MEMBERSHIP[name].filter(file => file !== CLOSING_CHECK).length, 0);
  // Overlap is intentional; the closing contract is measured separately, once.
  assert.equal(m.filesMeasured, expectedTargetCount, 'measured target count excluding closing contract');
  assert.equal(m.filesMeasured, m.byCategory.reduce((sum, category) => sum + category.targets.length, 0));
  assert.deepEqual([...new Set(m.byCategory.flatMap(category => category.targets.map(target => target.file)))].sort(),
    discoveredFiles.filter(file => file !== CLOSING_CHECK), 'unique measured file set excluding closing contract');
  assert.equal(m.casesRead, m.byCategory.reduce((sum, category) => sum + category.tests, 0));
  assert.equal(report.environment.plannedFiles, m.filesMeasured);
  assert.equal(report.environment.attemptedFiles, m.filesMeasured);
  for (const category of m.byCategory) {
    assert.equal(category.fail, 0); assert.equal(category.cancelled, 0); assert.equal(category.skipped, 0);
    assert.equal(category.tests, category.pass); assert.ok(category.tests > 0);
    assert.deepEqual(category.pending, []); assert.deepEqual(category.red, []);
    assert.equal(category.verdict, 'passed');
    assert.ok(category.measuredAt !== null); assert.ok(category.targets.length > 0);
    const members = MEMBERSHIP[category.name];
    assert.equal(category.members, members.length, `${category.name} declared membership count`);
    assert.deepEqual(category.targets.map(target => target.file).sort(),
      members.filter(file => file !== CLOSING_CHECK).sort(), `${category.name} exact measured targets`);
    for (const key of ['tests', 'pass', 'fail', 'cancelled', 'skipped'])
      assert.equal(category[key], category.targets.reduce((sum, target) => sum + target[key], 0),
        `${category.name} ${key} target totals`);
    for (const target of category.targets) {
      assert.equal(target.channel, expectedChannel); assert.equal(target.status, 0);
      assert.equal(target.timedOut, false); assert.equal(target.crash, false);
      assert.ok(target.measuredAt !== null); assert.ok(target.tests > 0);
      assert.equal(target.tests, target.pass); assert.equal(target.fail, 0);
      assert.equal(target.cancelled, 0); assert.equal(target.skipped, 0); assert.deepEqual(target.red, []);
    }
  }
  assert.ok(Array.isArray(report.checks) && report.checks.length > 0);
  assert.ok(report.checks.every(check => check.ok === true), 'full report contains unsuccessful checks');
  const closing = report.checks.find(check => check.id === 'the-artifact-satisfies-its-own-contract-test');
  assert.ok(closing?.ok === true, 'actual full runner closing contract missing');
  const assertions = /通过（(\d+) 项断言）/.exec(closing.detail);
  assert.ok(assertions && Number(assertions[1]) > 0, 'closing assertion count must come from actual report');
  assert.ok(report.sourceSha256 && Object.keys(report.sourceSha256).length > 0);
  for (const [path, hash] of Object.entries(report.sourceSha256))
    assert.equal(hash, freeze.sourceMap[path], `full report source binding: ${path}`);
  row.full = { status: report.status, reportSha256: row.fullReportSha256,
    casesRead: m.casesRead, casesPassed: m.casesPassed, filesMeasured: m.filesMeasured,
    checksPassed: report.checks.filter(check => check.ok === true).length, checksTotal: report.checks.length,
    closingContract: { checkId: closing.id, detail: closing.detail, assertionsReported: Number(assertions[1]) } };
}

async function main(){
  const args=process.argv.slice(2);assert.equal(args.length,2,'usage: node verify-closeout.mjs --manifest <repository-relative JSON>');
  assert.equal(args[0],'--manifest');const manifestName=args[1],output=join(here,'status.json');
  assert.equal(await absent(output),true,'closeout scope already used; no overwrite');
  assert.equal((await realpath(here)).toLowerCase(),here.toLowerCase(),'output parent drift');
  const manifestPath=pathOf(manifestName);await regular(manifestPath);const manifestHash=await hashFile(manifestPath);
  const manifest=await jsonAt(manifestName);assert.equal(manifest.schemaVersion,1);assert.equal(manifest.task,'WB-06');
  assert.equal(manifest.runId,runId);assert.match(manifest.currentHead,/^[a-f0-9]{40}$/);
  assert.match(manifest.productCandidateHead,/^[a-f0-9]{40}$/);assert.equal(currentHead(),manifest.currentHead);
  ancestor(manifest.productCandidateHead,manifest.currentHead);
  assert.ok(manifest.inputs&&typeof manifest.inputs==='object');
  const required={freeze:fullDir+'/freeze.json',fullStatus:fullDir+'/status.json',packageStatus:packageDir+'/status.json',
    packageCandidate:packageDir+'/candidate.json',nativeStatus:nativeDir+'/status.json',
    t032Result:preflightDir+'/t032-result.json',t032Cleanup:preflightDir+'/t032-cleanup.json',
    t032Log:preflightDir+'/t032-native-tree.log',t032Contract:preflightDir+'/t032-contract.log',
    t092Result:preflightDir+'/t092-result.json',t092Log:preflightDir+'/t092-environment.log',
    t092Contract:preflightDir+'/t092-contract.log',preflightStatus:preflightDir+'/status.json'};
  const requiredKeys=[...Object.keys(required),'t032Receipt','t092Receipt','finalReview'].sort();
  assert.deepEqual(Object.keys(manifest.inputs).sort(),requiredKeys,'exact named inputs required');
  const inputHashes={};for(const [key,ref]of Object.entries(manifest.inputs)){
    assert.deepEqual(Object.keys(ref).sort(),['path','sha256']);assert.match(ref.sha256,shaPattern);pathOf(ref.path);
    if(required[key])assert.equal(ref.path,required[key],'wrong actual run input: '+key);
    assert.ok(!ref.path.includes('prior-'),'prior prerequisite snapshot cannot stand in for actual measurement');
    await regular(pathOf(ref.path));assert.equal(await hashFile(pathOf(ref.path)),ref.sha256,'external input drift: '+key);
    inputHashes[ref.path]=ref.sha256;
  }
  const load=key=>jsonAt(manifest.inputs[key].path);
  const freeze=await load('freeze'),freezeHash=manifest.inputs.freeze.sha256;
  assert.equal(freeze.schemaVersion,1);assert.equal(freeze.task,'WB-06');assert.equal(freeze.runId,'32fb1e91-3f63-481e-8ad4-5913077ce8f1');
  assert.equal(freeze.candidateHead,manifest.currentHead);mapShape(freeze.sourceMap,'sourceMap');mapShape(freeze.helperSha256,'helpers');
  assert.deepEqual(Object.keys(freeze.helperSha256).sort(),['artifacts/WB-06/prepare-fix-20261009/source-inventory.mjs',
    'tools/regression/run-isolated-wb05-final.mjs','tools/regression/test-process.mjs','tools/regression/owned-test-temp.mjs'].sort());
  assert.equal(Object.hasOwn(freeze.protectedRawSha256,canonicalFull),false,'canonical full cannot be protected historical raw');
  assert.equal(freeze.sourceCount,Object.keys(freeze.sourceMap).length);assert.ok(freeze.sourceCount>0);
  assert.equal(await hashFile(pathOf(fullDir+'/run-frozen.mjs')),freeze.driverSha256);await verifyMap(freeze.helperSha256,'helpers');
  await verifyMap(freeze.protectedRawSha256,'protected historical raw');
  assert.equal(freeze.packageReceipt.path,packageDir+'/status.json');assert.equal(freeze.packageReceipt.sha256,manifest.inputs.packageStatus.sha256);
  const sources=await captureInventory(repo);assertFrozenSources(sources,freeze.sourceMap);
  const inventoryHash=sha(JSON.stringify(sources));

  const native=await load('nativeStatus');assert.equal(native.runId,'8d278542-dbb3-49fd-b9e0-2b3744c91fc8');
  assert.equal(native.status,'targeted-passed');boundary(native);interval(native);
  assert.equal(native.expectedSelectedTests,1);assert.equal(native.filter,'^final region plan');
  assert.deepEqual(native.counts,{tests:1,pass:1,fail:0,cancelled:0,skipped:0,todo:0});assert.equal(native.launcherExitCode,0);
  assert.equal(native.sourcesEqual,true);assert.equal(native.evidenceEqual,true);assert.deepEqual(native.evidenceAfter,native.evidenceBefore);
  assert.deepEqual(native.nativeBefore,[]);assert.deepEqual(native.nativeAfter,[]);assert.deepEqual(native.workspaceAfter,native.workspaceBefore);
  assert.deepEqual(native.inventoryAfter,native.inventoryBefore);assert.equal(native.inventoryAfter.sourceCount,freeze.sourceCount);
  assert.equal(native.inventoryAfter.inventorySha256,inventoryHash);
  const nativeIsolated=await jsonAt(nativeDir+'/native-target.isolated.json');assert.deepEqual(nativeIsolated,native.isolated);await isolated(nativeIsolated);
  assert.equal(await hashFile(pathOf(nativeDir+'/native-target.log')),native.logSha256);
  assert.deepEqual(tap(await readFile(pathOf(nativeDir+'/native-target.log'),'utf8')),native.counts);
  const nativeRoots={'original':'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d',
    'failed-resume':'artifacts/WB-06/resume-a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022',
    'first-diagnostic':'artifacts/WB-06/readiness-diagnostic-11c6ecb4-4587-47ea-9a0a-104813918056'};
  const nativeRaw={};for(const [key,hash]of Object.entries(native.evidenceBefore)){
    const [root,name,...rest]=key.split('/');assert.equal(rest.length,0);assert.ok(Object.hasOwn(nativeRoots,root));nativeRaw[nativeRoots[root]+'/'+name]=hash;}
  await verifyMap(nativeRaw,'native protected originals');

  const candidate=await load('packageCandidate'),pack=await load('packageStatus');
  assert.equal(candidate.schemaVersion,1);assert.equal(candidate.task,'WB-06');assert.equal(candidate.rootCandidateCommitted,true);
  assert.match(candidate.head,/^[a-f0-9]{40}$/);ancestor(manifest.productCandidateHead,candidate.head);ancestor(candidate.head,manifest.currentHead);
  assert.equal(pack.runId,'7fea9ea2-30d2-492f-8e00-f6021819fb59');assert.equal(pack.status,'checks-passed');boundary(pack);interval(pack);
  assert.equal(pack.wb07Started,false);assert.equal(pack.failure,null);assert.equal(pack.head,candidate.head);
  assert.deepEqual(candidate.sources,freeze.sourceMap);assert.equal(candidate.sourceCount,freeze.sourceCount);
  assert.equal(candidate.inventorySha256,inventoryHash);assert.equal(pack.inventorySha256,inventoryHash);
  assert.equal(pack.candidateSha256,manifest.inputs.packageCandidate.sha256);
  assert.equal(pack.driverSha256,await hashFile(pathOf(packageDir+'/run-package-refresh.mjs')));
  for(const flag of ['sourcesEqual','protectedEqual','automaticProtectedEqual','currentPackageVerified','oldRawPreserved','cleanupObserved'])assert.equal(pack[flag],true,flag);
  assert.deepEqual(pack.protectedBefore,candidate.protectedMap??{});assert.deepEqual(pack.protectedAfter,pack.protectedBefore);
  await historicalMap(candidate.protectedMap,'package protected raw');assert.deepEqual(pack.automaticProtectedAfter,pack.automaticProtectedMap);
  await historicalMap(pack.automaticProtectedMap,'automatic protected raw');await rawCopies(pack.previousRaw);await rawCopies(pack.currentRaw);
  for(const name of ['sources-before.json','sources-after.json'])assert.deepEqual(await jsonAt(packageDir+'/'+name),freeze.sourceMap);
  assert.deepEqual(pack.nativeBefore,[]);assert.deepEqual(pack.nativeAfter,[]);assert.deepEqual(pack.workspaceAfter,pack.workspaceBefore);
  assert.ok(Array.isArray(pack.checkpoints)&&pack.checkpoints.length>=5);for(const checkpoint of pack.checkpoints){
    assert.deepEqual(checkpoint.native,[]);assert.deepEqual(checkpoint.workspace,pack.workspaceBefore);date(checkpoint.at);}
  assert.deepEqual(pack.steps.map(row=>row.name),['build-package','actual-package','ten-contracts']);
  for(const row of pack.steps){interval(row);assertLaunchPassed(row,'error');
    assert.equal(await hashFile(pathOf(packageDir+'/'+row.log)),row.logSha256);
    if(row.isolated){const receipt=await jsonAt(packageDir+'/'+row.receipt);assert.deepEqual(receipt,row.rawReceipt);
      assert.equal(await hashFile(pathOf(packageDir+'/'+row.receipt)),row.receiptSha256);await isolated(receipt);}}
  const targeted=pack.steps[2];assert.deepEqual(tap(await readFile(pathOf(packageDir+'/'+targeted.log),'utf8')),targeted.counts);
  const actualPackage=await verifyCurrentV2Package(repo);assert.equal(actualPackage.runId,pack.newPackageRunId);
  assert.notEqual(actualPackage.runId,pack.previousIdentity.runId);assert.equal(actualPackage.archive.before,pack.builtIdentity.archiveSha256);
  assert.equal(actualPackage.archive.after,pack.builtIdentity.archiveSha256);assert.deepEqual(actualPackage.archive,pack.currentIdentity.archive);
  assert.equal(actualPackage.archive.before,actualPackage.archive.after);assert.equal(actualPackage.status,'passed');
  assert.ok(date(actualPackage.startedAt)>=date(pack.steps[1].startedAt));
  const actualPackageHash=await hashFile(pathOf(canonicalPackage));assert.equal(actualPackageHash,pack.currentRaw[canonicalPackage].sha256);
  assert.equal((await regular(pathOf(actualPackage.archive.path))).size,pack.builtIdentity.archiveBytes);
  assert.equal(await hashFile(pathOf(pack.oldZip.path)),pack.oldZip.sha256);
  assert.equal((await regular(pathOf(pack.oldZip.path))).size,pack.oldZip.bytes);
  assert.equal(await absent(resolve(pack.builtIdentity.archive)),true,'staging ZIP remains');

  const full=await load('fullStatus');assert.equal(full.task,'WB-06');assert.equal(full.runId,freeze.runId);
  assert.equal(full.scope,'local-windows-synthetic-six-gates');assert.equal(full.status,'checks-passed');boundary(full);interval(full);
  assert.equal(full.failure,null);assert.equal(full.candidateHead,freeze.candidateHead);assert.equal(full.sourceCount,freeze.sourceCount);
  assert.equal(full.freezeSha256,freezeHash);assert.equal(full.driverSha256,freeze.driverSha256);assert.equal(full.sourcesEqual,true);
  assert.equal(full.priorT091Sha256,pack.automaticProtectedMap[canonicalFull]);
  assert.deepEqual(full.sourceDrift,[]);assert.deepEqual(full.cleanup.nativeBefore,[]);assert.deepEqual(full.cleanup.nativeAfter,[]);
  assert.deepEqual(full.cleanup.workspaceAfter,full.cleanup.workspaceBefore);
  assert.deepEqual(full.steps.map(row=>row.name),['full-regression','test','lint','typecheck','schema-check','build']);
  assert.equal(full.channel,'wb06-final-prepare-'+freeze.runId);assert.equal(full.environment.platform,'win32');
  assert.equal(full.environment.pnpm_config_verify_deps_before_run,'warn');
  assert.ok(date(full.startedAt)>=date(pack.endedAt),'full must follow completed actual package');
  await snapshot(fullDir+'/bindings-before.json',freeze,freezeHash);await snapshot(fullDir+'/bindings-after.json',freeze,freezeHash);
  for(const name of ['sources-before.json','sources-after.json'])assert.deepEqual(await jsonAt(fullDir+'/'+name),freeze.sourceMap);
  let priorEnd=full.startedAt;for(const row of full.steps){
    interval(row);assert.ok(date(row.startedAt)>=date(priorEnd),'six gates must be serial');priorEnd=row.endedAt;
    assert.equal(row.status,'passed');assertLaunchPassed(row,'launchError');
    assert.deepEqual(row.sourceDrift,[]);assert.deepEqual(row.nativeBefore,[]);assert.deepEqual(row.nativeAfter,[]);
    assert.deepEqual(row.workspaceAfter,full.cleanup.workspaceBefore);
    assert.equal(row.log,row.name+'.log');assert.equal(row.isolatedReceipt,row.name+'.isolated.json');
    assert.equal(await hashFile(pathOf(fullDir+'/'+row.log)),row.logSha256);
    const receipt=await jsonAt(fullDir+'/'+row.isolatedReceipt);assert.deepEqual(receipt,row.isolated);await isolated(receipt);
    assert.equal(await hashFile(pathOf(fullDir+'/'+row.isolatedReceipt)),row.isolatedReceiptSha256);
    await snapshot(fullDir+'/'+row.name+'.bindings-before.json',freeze,freezeHash);
    await snapshot(fullDir+'/'+row.name+'.bindings-after.json',freeze,freezeHash);
  }
  const fullRow=full.steps[0];assert.deepEqual(fullRow.args,['tools/regression/run-full-regression.mjs','--fresh',
    '--target-timeout-ms=900000','--window-ms=0','--channel='+full.channel]);
  for(const [i,command]of ['test','lint','typecheck','schema:check','build'].entries()){
    assert.equal(full.steps[i+1].command.toLowerCase(),(process.env.ComSpec??'').toLowerCase());
    assert.deepEqual(full.steps[i+1].args,['/d','/s','/c','pnpm '+command]);}
  const fullReport=await jsonAt(fullDir+'/full-regression-acceptance.json');
  assert.equal(await hashFile(pathOf(fullDir+'/full-regression-acceptance.json')),fullRow.fullReportSha256);
  assert.equal(await hashFile(pathOf(canonicalFull)),fullRow.fullReportSha256,'canonical current T09.1 report identity');
  const derivedRow={...fullRow};assertFullReport(fullReport,derivedRow,freeze,{channel:full.channel,discoveredFiles:await discovered()});
  assert.deepEqual(derivedRow.full,fullRow.full,'full step summary must match actual report');
  const pnpmCounts=tap(await readFile(pathOf(fullDir+'/test.log'),'utf8'),2,false);assert.deepEqual(pnpmCounts,full.steps[1].testCounts);

  // Named T03.2/T09.2 are retained actual measurements, with their own unchanged source subsets.
  const t032=await load('t032Result'),cleanup=await load('t032Cleanup'),tree=await load('t032Receipt');
  assert.equal(t032.task,'WB-06');assert.equal(t032.step,'t032-native-tree');assert.equal(t032.exitCode,0);interval(t032);
  assert.deepEqual(t032.nativeAfter,[]);assert.equal(cleanup.task,'WB-06');assert.equal(cleanup.nativeProcesses,0);
  assert.equal(cleanup.recoveryRecords,0);assert.equal(cleanup.preexistingFixturePreserved,true);
  assert.deepEqual([...cleanup.removedOwnedFixtureDirectories].sort(),[...t032.newFixtureDirectories].sort());
  assert.equal(tree.task,'T03.2');assert.equal(tree.schemaVersion,1);assert.equal(tree.passed,true);assert.equal(tree.probeOnly,true);
  assert.deepEqual(tree.evidence.map(row=>row.mode),['terminate','parent-eof','host-kill','bad-header','bad-type']);
  for(const row of tree.evidence){assert.equal(row.passed,true);assert.equal(row.pids.length,2);assert.notEqual(row.pids[0],row.pids[1]);
    for(const key of ['parentAndChildDead','journalAbsent','profileMappingAbsent','stdoutSecretAbsent','metadataDenied','listingDenied','ungrantedReadDenied'])assert.equal(row.checks[key],true,key);
    const crash=['parent-eof','host-kill'].includes(row.mode);assert.equal(row.checks.cleanupAcknowledged,!crash);assert.equal(row.checks.recoveredJobs,crash?1:0);
    if(row.mode.startsWith('bad-'))assert.ok(row.events.some(event=>event.event==='failed'&&event.code==='HOST_PROTOCOL'));}
  assert.deepEqual(Object.keys(tree.sourceSha256).sort(),['desktop/native/SidecarHost.cs','tools/acceptance/run-sidecar-native-tree.mjs','tests/product/sidecar-native-acceptance-contract.test.mjs'].sort());
  for(const key of ['probe','integrity','binary'])assert.match(tree.generatedSha256[key],shaPattern);
  await normalizedSubset(tree.sourceSha256,freeze);
  const nativeLog=await readFile(pathOf(manifest.inputs.t032Log.path),'utf8');
  for(const mode of tree.evidence.map(row=>row.mode))assert.ok(nativeLog.includes(mode+': passed'),'native mode log absent');
  const t032Counts=tap(await readFile(pathOf(manifest.inputs.t032Contract.path),'utf8'));assert.equal(t032Counts.tests,1);
  const t092=await load('t092Result'),environment=await load('t092Receipt');interval(t092);assert.equal(t092.task,'WB-06');assert.equal(t092.exitCode,0);
  assert.equal(environment.task,'T09.2');assert.equal(environment.schemaVersion,1);assert.equal(environment.status,'passed');
  assert.equal(environment.environment.platform,'win32');assert.equal(environment.temporaryRemoved,true);assert.deepEqual(environment.failedCheckIds,[]);
  assert.ok(environment.checks.length>0&&environment.checks.every(row=>row.passed===true));
  assert.deepEqual(environment.readings.map(row=>row.id).sort(),[...environment.plan.probeIds].sort());
  assert.equal(new Set(environment.plan.probeIds).size,environment.plan.probeIds.length);
  for(const reading of environment.readings){assert.equal(reading.finished,true);assert.equal(reading.agrees,true);
    assert.deepEqual(reading.missingKeys,[]);assert.deepEqual(reading.disagreedKeys,[]);}
  const environmentLog=await readFile(pathOf(manifest.inputs.t092Log.path),'utf8');
  const environmentSummary=/passed: (\d+) checks over (\d+) readings in (\d+) ms -> artifacts\/T09\.2\/offline-permission-acceptance\.json/.exec(environmentLog);
  assert.ok(environmentSummary,'actual environment summary missing');assert.equal(Number(environmentSummary[1]),environment.checks.length);
  assert.equal(Number(environmentSummary[2]),environment.readings.length);assert.equal(Number(environmentSummary[3]),environment.elapsedMs);
  assert.ok(date(environment.generatedAt)>=date(t092.startedAt)&&date(environment.generatedAt)<=date(t092.endedAt));
  await normalizedSubset(environment.sourceSha256,freeze);
  assert.equal(await absent(pathOf(environment.environment.scratchRelative)),true,'environment scratch remains');
  const environmentCounts=tap(await readFile(pathOf(manifest.inputs.t092Contract.path),'utf8'));assert.equal(environmentCounts.tests,10);
  const preflight=await load('preflightStatus');assert.equal(preflight.runId,'06e30f97-e634-4154-9fee-03c8870f719b');
  assert.equal(preflight.task,'WB-06');assert.equal(preflight.productionReady,false);interval(preflight);
  assert.ok(preflight.steps.every(row=>row.exitCode===0));

  // Human/independent-agent review is an external input covering these exact completed artifacts.
  const reviewRef=manifest.inputs.finalReview;assert.ok(!pathOf(reviewRef.path).startsWith(here+'\\')&&!pathOf(reviewRef.path).startsWith(here+'/'));
  const review=await load('finalReview'),checkerHash=await hashFile(own);
  const expectedReviewed={...inputHashes};delete expectedReviewed[reviewRef.path];
  assertFinalReview(review,{candidateHead:manifest.currentHead,inventorySha256:inventoryHash,checkerSha256:checkerHash,
    completedAfter:full.endedAt,reviewedSha256:expectedReviewed});

  // Recheck current identities after all reads. No success evidence is written before this point.
  assert.equal(currentHead(),manifest.currentHead);assert.deepEqual(await captureInventory(repo),freeze.sourceMap);
  await verifyMap(freeze.protectedRawSha256,'final protected raw');await historicalMap(candidate.protectedMap,'final package protected raw');
  await historicalMap(pack.automaticProtectedMap,'final automatic protected raw');await verifyMap(nativeRaw,'final native protected raw');
  for(const [name,hash]of Object.entries(inputHashes))assert.equal(await hashFile(pathOf(name)),hash,'input changed during checker: '+name);
  assert.equal(await hashFile(manifestPath),manifestHash);assert.equal(await hashFile(own),checkerHash);
  assert.equal(await hashFile(pathOf(canonicalPackage)),actualPackageHash);
  assert.equal(await hashFile(pathOf(actualPackage.archive.path)),actualPackage.archive.before);
  assert.equal(await hashFile(pathOf(canonicalFull)),fullRow.fullReportSha256);
  const receipt={schemaVersion:1,task:'WB-06',runId,status:'checks-passed',scope:'independent-evidence-prerequisites-only',
    candidateHead:manifest.currentHead,productCandidateHead:manifest.productCandidateHead,sourceCount:freeze.sourceCount,inventorySha256:inventoryHash,
    manifest:{path:manifestName,sha256:manifestHash},checkerSha256:checkerHash,inputs:manifest.inputs,
    nativeTarget:{runId:native.runId,counts:native.counts},actualPackage:{runId:actualPackage.runId,reportSha256:actualPackageHash,
      archive:actualPackage.archive,sourceBindings:Object.keys(actualPackage.sourceBindingsBefore).length,payloadBindings:Object.keys(actualPackage.packageBindings).length},
    full:{runId:full.runId,...derivedRow.full,uniqueTestFiles:fullReport.measurements.uniqueTestFiles,byCategory:fullReport.measurements.byCategory.map(row=>({name:row.name,tests:row.tests,pass:row.pass,targets:row.targets.length}))},
    literalPnpmTest:pnpmCounts,staticGates:full.steps.slice(2).map(row=>({name:row.name,exitCode:row.exitCode,logSha256:row.logSha256})),
    namedPrerequisites:{t032:{modes:tree.evidence.map(row=>row.mode),contract:t032Counts},t092:{probes:environment.readings.length,checks:environment.checks.length,contract:environmentCounts}},
    finalIndependentReview:{path:reviewRef.path,sha256:reviewRef.sha256,reviewer:review.reviewer},
    cleanupEvidenceValidated:true,sourcePayloadIdentityValidated:true,oldRawHashesValidated:true,
    checkedAt:stamp(),closed:false,formalAcceptance:false,productionReady:false,powerLossTested:false,wb07Started:false,
    remainingGate:'root must decide formal closure, update unbound documentation, verify final current identity, and commit locally'};
  await writeFile(output,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({status:receipt.status,output:relative(repo,output).replaceAll('\\','/'),closed:false,formalAcceptance:false,productionReady:false}));
}

if(resolve(process.argv[1]??'')===own){try{await main();}catch(error){console.error(String(error.stack??error));process.exitCode=1;}}
