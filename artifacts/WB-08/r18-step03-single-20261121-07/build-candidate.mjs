import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'vite';
import {resolveConfig} from 'electron-vite';
import {indexedZip} from '../../../tools/paddle/zip-payload.mjs';
import {digestFile} from '../../../tools/portable/zip-write.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const repo=path.resolve(root,'../../..');
export const productCommit='a865b8d2dcb42fa4b4757d66b202be0a7edcda38';
export const candidateId='paddle-20261121-08';
export const archiveRoot='CaseRedactor-Paddle';
export const install='C:\\PaddleCandidate-08\\CaseRedactor-Paddle';
const previousSha='418d08a33ae2dbd6d9dc64551d03c8a6cd11cd1d45e4ca9ed4128a1f2abd526d';
const prefix=archiveRoot+'/';
const archiveFile='PaddleOCR-offline-20261121-08.zip';
export const archiveRelative='.task-work/paddle-build/'+candidateId+'/'+archiveFile;
const sourceInputs=['desktop','python-core/desensitizer_core','references','tools/paddle','tools/portable','tools/windows','package.json','pnpm-lock.yaml'];
const runtimeRoots=['.runtime/python/','.runtime/markitdown-0.1.7/','.runtime/paddleocr-cpu/','runtime/electron/','node_modules/zod/'];
const lockFile='便携清单.json';

function inspect(zip) {
  const raw=zip.read(prefix+lockFile);
  const manifest=JSON.parse(raw.data);
  assert.equal(manifest.archiveRoot,archiveRoot);
  assert.equal(manifest.profile,'full');
  assert.equal(manifest.selfDigestExcluded,lockFile);
  const files=new Map(manifest.entries.map(row=>[row.path,row]));
  assert.equal(files.size,manifest.entries.length);
  assert.deepEqual(zip.entries.map(row=>row.name).sort(),[...files.keys(),lockFile].map(file=>prefix+file).sort());
  assert.equal(manifest.declaredEntries,zip.entries.length);
  assert.equal(manifest.declaredBytes,zip.entries.reduce((sum,row)=>sum+row.bytes,0));
  return {manifest,files,manifestSha256:raw.sha256};
}

function copyLockedRuntime(previousArchive, source) {
  assert.equal(digestFile(previousArchive),previousSha,'R18_08_PREVIOUS_ARCHIVE_PIN');
  const zip=indexedZip(previousArchive);
  try {
    const {files}=inspect(zip);
    for(const [relative,expected] of files) {
      if (!runtimeRoots.some(name=>relative.startsWith(name))) continue;
      const actual=zip.read(prefix+relative);
      assert.deepEqual([actual.bytes,actual.sha256],[expected.bytes,expected.sha256]);
      const target=path.join(source,relative.replace(/^runtime\/electron\//u,'node_modules/electron/dist/'));
      fs.mkdirSync(path.dirname(target),{recursive:true});
      fs.writeFileSync(target,actual.data,{flag:'wx'});
    }
  } finally { zip.close(); }
}

export function verifyCandidate(archive) {
  const zip=indexedZip(archive);
  try {
    const {manifest,files,manifestSha256}=inspect(zip);
    const pins=[];
    for(const [name,row] of files) {
      const {bytes,sha256}=zip.read(prefix+name);
      assert.deepEqual([bytes,sha256],[row.bytes,row.sha256],'R18_08_MEMBER_PIN '+name);
      if (name.startsWith('out/') || ['package.json','start-portable.cmd','tools/portable-start.mjs','runtime/electron/electron.exe'].includes(name)) {
        pins.push({path:name,bytes,sha256});
      }
    }
    for(const name of ['out/main/index.js','out/preload/index.js','out/renderer/index.html',
      'out/native/PathBroker.exe','out/native/SecretPrompt.exe','out/native/MineruHost.exe','out/native/SidecarHost.exe',
      'package.json','start-portable.cmd','tools/portable-start.mjs','runtime/electron/electron.exe']) {
      assert(pins.some(row=>row.path===name),'R18_08_REQUIRED_PIN '+name);
    }
    assert(pins.some(row=>/^out\/renderer\/assets\/.+\.js$/u.test(row.path)));
    assert.equal(pins.length,15,'R18_08_CANDIDATE_PIN_COUNT');
    return {
      id:candidateId,productCommit,install,archive:archiveRelative,bytes:fs.statSync(archive).size,sha256:digestFile(archive),
      payloadManifestSha256:manifestSha256,entries:manifest.declaredEntries,unpackedBytes:manifest.declaredBytes,
      verifiedMembers:files.size,runtime:manifest.runtime,runtimeFiles:Object.fromEntries(runtimeRoots.map(name=>[
        name,[...files.keys()].filter(file=>file.startsWith(name)).length,
      ])),pins,vmActions:0,
    };
  } finally { zip.close(); }
}

export function validateSelfCheck(receipt,candidate) {
  assert.deepEqual([receipt.id,receipt.archiveSha256,receipt.previousArchiveSha256,receipt.vmActions],
    [candidateId,candidate.sha256,previousSha,0]);
  assert.equal(receipt.exitCode,0);
  const {report,portableManifest}=receipt;
  const {counts,runtime,engine,launch}=report;
  assert.deepEqual([report.conclusion,report.problems,report.profile,report.rootIsLauncherParent],
    ['PORTABLE-SELF-CHECK-OK',[],'full',true]);
  assert.deepEqual(portableManifest,{path:lockFile,sha256:candidate.payloadManifestSha256,bytes:counts.manifestBytes});
  assert(Number.isSafeInteger(portableManifest.bytes)&&portableManifest.bytes>0);
  assert.deepEqual(counts,{
    declaredEntries:candidate.entries,declaredBytes:candidate.unpackedBytes,
    countedEntries:candidate.entries,countedBytes:candidate.unpackedBytes,
    verifiedEntries:candidate.verifiedMembers,missingEntries:0,mismatchedEntries:0,
    manifestBytes:portableManifest.bytes,
  });
  for(const name of ['electron','python']) {
    assert.equal(runtime[name].status,0);
    assert.equal(runtime[name].insideRoot,true);
    assert(runtime[name].version.endsWith(candidate.runtime[name]));
  }
  assert.deepEqual([engine.coreInsideRoot,engine.status,engine.report.findingCount,engine.report.categoriesFound],
    [true,0,1,['email']]);
  assert.deepEqual([launch.programInsideRoot,launch.argumentsInsideRoot,launch.applicationManifestPresent],
    [true,true,true]);
  return receipt;
}

export function runStandaloneSelfCheck(archive,candidate) {
  assert.equal(digestFile(archive),candidate.sha256);
  const temp=fs.realpathSync(os.tmpdir());
  assert(/^[\x20-\x7e]+$/u.test(temp),'R18_08_SELF_CHECK_ASCII_ROOT_REQUIRED');
  const work=fs.mkdtempSync(path.join(temp,'wb08-r18-08-selfcheck-'));
  const extracted=path.join(work,archiveRoot);
  try {
    const zip=indexedZip(archive);
    let portableManifest;
    try {
      const {files,manifestSha256}=inspect(zip);
      assert.equal(manifestSha256,candidate.payloadManifestSha256);
      for(const {name} of zip.entries) {
        assert(name.startsWith(prefix),'R18_08_SELF_CHECK_MEMBER_ROOT');
        const relative=name.slice(prefix.length);
        const actual=zip.read(name);
        if(relative===lockFile) portableManifest={path:relative,bytes:actual.bytes,sha256:actual.sha256};
        else {
          const expected=files.get(relative);
          assert.deepEqual([actual.bytes,actual.sha256],[expected.bytes,expected.sha256],'R18_08_MEMBER_PIN '+relative);
        }
        const target=path.join(extracted,relative);
        fs.mkdirSync(path.dirname(target),{recursive:true});
        fs.writeFileSync(target,actual.data,{flag:'wx'});
      }
    } finally { zip.close(); }
    const processResult=spawnSync('cmd.exe',['/d','/c','.\\start-portable.cmd','--self-check'],
      {cwd:extracted,encoding:'utf8',windowsHide:true,timeout:260000});
    const marker='T09.3-SELF-CHECK ';
    const rows=(processResult.stdout??'').split(/\r?\n/u).filter(line=>line.startsWith(marker));
    assert.equal(processResult.status,0,rows.join('\n')||String(processResult.error??processResult.stderr));
    assert.equal(rows.length,1);
    return validateSelfCheck({id:candidateId,archiveSha256:candidate.sha256,previousArchiveSha256:previousSha,
      portableManifest,exitCode:processResult.status,report:JSON.parse(rows[0].slice(marker.length)),vmActions:0},candidate);
  } finally {
    const actual=fs.realpathSync(work);
    assert(path.dirname(actual)===temp && path.basename(actual).startsWith('wb08-r18-08-selfcheck-'));
    fs.rmSync(actual,{recursive:true});
  }
}

async function buildCandidate(previousArchive) {
  assert.equal(execFileSync('git',['rev-parse',productCommit+'^{commit}'],{cwd:repo,encoding:'utf8'}).trim(),productCommit);
  const archive=path.join(repo,archiveRelative),work=path.dirname(archive),source=path.join(work,'source');
  fs.mkdirSync(path.dirname(work),{recursive:true});
  fs.mkdirSync(work);
  fs.mkdirSync(source);
  const projection=path.join(work,'source.tar');
  execFileSync('git',['archive','--format=tar','--output='+projection,productCommit,'--',...sourceInputs],{cwd:repo});
  execFileSync('tar',['-xf',projection,'-C',source]);
  copyLockedRuntime(previousArchive,source);
  const input=JSON.parse(fs.readFileSync(path.join(source,'package.json'),'utf8'));
  for(const name of [...Object.keys(input.devDependencies),'react','react-dom'].filter(name=>name!=='electron')) {
    const dependency=path.join(repo,'node_modules',name);
    if (!fs.existsSync(dependency)) continue;
    const target=path.join(source,'node_modules',name);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.symlinkSync(fs.realpathSync(dependency),target,'junction');
  }
  for(const [name,fn] of [['build-path-broker.mjs','buildPathBroker'],['build-sidecar-host.mjs','buildSidecarHost'],
    ['build-mineru-host.mjs','buildMineruHost'],['build-secret-prompt.mjs','buildSecretPrompt']]) {
    const module=await import(pathToFileURL(path.join(source,'tools/windows',name)).href);
    module[fn]({rootDir:source,outDir:path.join(source,'out/native')});
  }
  process.chdir(source);
  process.env.NODE_ENV_ELECTRON_VITE='production';
  const {config}=await resolveConfig({root:source,configFile:path.join(source,'desktop/electron.vite.config.ts')},'build','production');
  config.main.plugins=(config.main.plugins??[]).filter(plugin=>plugin?.name!=='build-native-path-broker');
  config.main.build.rollupOptions.input={index:path.join(source,'desktop/electron/main.ts'),'paddle-smoke':path.join(source,'tools/paddle/vm-smoke.ts')};
  config.preload.build.rollupOptions.input={index:path.join(source,'desktop/electron/preload.ts')};
  config.renderer.build.rollupOptions.input={index:path.join(source,'desktop/renderer/index.html')};
  for(const target of ['main','preload','renderer']) {
    config[target].cacheDir=path.join(work,'cache-'+target);
    config[target].build.outDir=path.join(source,'out',target);
    config[target].build.emptyOutDir=true;
    await build(config[target]);
  }
  const {buildPortable}=await import(pathToFileURL(path.join(source,'tools/portable/build-portable.mjs')).href);
  const built=await buildPortable('full',{rootDir:source,out:archive});
  const receipt=verifyCandidate(archive);
  assert.equal(receipt.sha256,built.archiveSha256);
  fs.writeFileSync(path.join(root,'candidate.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  return receipt;
}

if(process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))) {
  const [mode,previous]=process.argv.slice(2);
  assert(['verify','self-check'].includes(mode) || (mode==='build' && previous),'R18_08_CANDIDATE_MODE');
  if(mode==='self-check') {
    const candidate=JSON.parse(fs.readFileSync(path.join(root,'candidate.json'),'utf8'));
    const receipt=runStandaloneSelfCheck(path.join(repo,archiveRelative),candidate);
    fs.writeFileSync(path.join(root,'candidate-self-check.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify(receipt));
  } else {
    const receipt=mode==='build'?await buildCandidate(path.resolve(previous)):verifyCandidate(path.join(repo,archiveRelative));
    if(mode==='verify') assert.deepEqual(receipt,JSON.parse(fs.readFileSync(path.join(root,'candidate.json'),'utf8')));
    console.log(JSON.stringify(receipt));
  }
}
