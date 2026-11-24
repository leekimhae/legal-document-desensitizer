import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import test, {before} from 'node:test';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const candidateRoot = resolve(process.env.WB08_R437_CANDIDATE ?? '.');
const artifact = leaf => join(repo,'artifacts/WB-08',leaf);
const bind = JSON.parse(readFileSync(artifact('paddle-20261122-09/candidate.json')));
const runner = artifact('r4-round18-20261124-37/payload/runner');
const prior = artifact('r4-round18-20261124-36/payload/runner');
const executable = join(candidateRoot,'runtime/electron/electron.exe');
const skip = process.platform !== 'win32' || process.env.WB08_RUN_R437_UIA !== '1';
const options={skip,timeout:180_000};
let WorkspaceStore;

before(async () => {
  if(skip)return;
  assert.match(candidateRoot,/^[\x20-\x7e]+$/u,'Candidate 09 requires an ASCII path for the packaged native runtime');
  assert(existsSync(executable),'Set WB08_R437_CANDIDATE to an unpacked local Candidate 09');
  const portable = readFileSync(join(candidateRoot,'便携清单.json'));
  assert.equal(createHash('sha256').update(portable).digest('hex'),bind.payloadManifestSha256);
  for(const pin of bind.pins){
    const data=readFileSync(join(candidateRoot,pin.path));
    assert.deepEqual([data.length,createHash('sha256').update(data).digest('hex')],[pin.bytes,pin.sha256],pin.path);
  }
  ({WorkspaceStore}=await import('../../desktop/electron/workspace/workspace-store.ts'));
});

async function coldReopen(mode){
  const scope=mkdtempSync(join(tmpdir(),'wb08-r437-cold-reopen-'));
  assert.match(scope,/^[\x20-\x7e]+$/u);
  const local=join(scope,'local'),roaming=join(scope,'roaming'),proof=join(scope,'runner');
  const internal=join(local,'CaseRedactor','workspaces');
  for(const dir of [internal,roaming,proof])mkdirSync(dir,{recursive:true});
  const store=new WorkspaceStore(internal,JSON.parse(readFileSync(join(candidateRoot,'package.json'))).version);
  store.activateProductStoragePolicy();
  for(const leaf of (mode==='wrong-workspace'?['case','other']:['case'])){
    const output=join(scope,leaf);
    mkdirSync(output);
    const record=await store.create(output,'R4-37 synthetic '+leaf);
    writeFileSync(join(proof,leaf+'.json'),JSON.stringify({...record,caseRoot:join(internal,record.workspaceId)}));
  }
  for(const file of readdirSync(runner).filter(name=>name.endsWith('.ps1')))copyFileSync(join(runner,file),join(proof,file));
  const env={...process.env,LOCALAPPDATA:local,APPDATA:roaming};
  for(const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','T011_SMOKE'])delete env[key];
  const app=spawn(executable,[candidateRoot,'--user-data-dir='+join(scope,'profile'),'--force-renderer-accessibility'],
    {cwd:candidateRoot,env,stdio:'ignore'});
  const exited=new Promise((resolve,reject)=>{app.once('exit',resolve);app.once('error',reject);});
  const quote=value=>"'"+value.replaceAll("'","''")+"'";
  const psFile=join(dirname(fileURLToPath(import.meta.url)),'fixtures','wb08-r4-round18-37-reopen.ps1');
  const script=`& ([scriptblock]::Create([IO.File]::ReadAllText(${quote(psFile)},[Text.Encoding]::UTF8))) `
    + `${app.pid} ${quote(proof)} ${quote(runner)} ${quote(prior)} ${quote(mode)}`;
  const response=spawnSync('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe',
    ['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {env,encoding:'utf8',windowsHide:true,timeout:125_000});
  assert.equal(response.status,0,response.error?.message ?? response.stderr);
  const observed=JSON.parse(response.stdout);
  assert.equal(await exited,0);
  return observed;
}

test('R4-36 fails to find its summary action on a real collapsed Candidate 09 window',options,async()=>{
  const observed=await coldReopen('old-collapsed');
  console.log(JSON.stringify({mode:'old-collapsed',...observed}));
  assert.deepEqual([observed.initialExpanded,observed.preExpanded,observed.oldRegexMatches],[true,false,false]);
  assert.ok(observed.fault || observed.status==='BLOCKED');
  assert.deepEqual(observed.intentLeaves,[]);
});

for(const mode of ['collapsed','expanded'])test(`R4-37 opens the synthetic case through the real ${mode} Candidate 09 window`,options,async()=>{
  const observed=await coldReopen(mode);
  console.log(JSON.stringify({mode,...observed}));
  const intents=mode==='collapsed'?['open-recovery-workspace-tools.intent.json','open-recovery.intent.json']:['open-original.intent.json'];
  assert.deepEqual([observed.preExpanded,observed.status,observed.workspaceMatched,observed.pickerBound,observed.intentLeaves.sort()],
    [mode==='expanded','OPEN_SUBMITTED',true,true,intents.sort()]);
});

test('R4-37 rejects a drifted lifecycle HWND before any picker intent',options,async()=>{
  const observed=await coldReopen('wrong-window');
  assert.equal(observed.failure,'R18_LATER_PRODUCT_BINDING');
  assert.equal(observed.fault.readbackDiagnostics.reopenProductMatches,false);
  assert.deepEqual(observed.intentLeaves,[]);
});

test('R4-37 rejects a different active workspace on a real reopened window',options,async()=>{
  const observed=await coldReopen('wrong-workspace');
  console.log(JSON.stringify({mode:'wrong-workspace',...observed}));
  assert.equal(observed.status,'OPEN_SUBMITTED');
  assert.equal(observed.wrongScopeFault,'R18_LATER_ACTIVE_CASE_DIFFERS');
  assert.equal(observed.wrongScopeDiagnostics.reopenWorkspaceMatches,false);
  assert.deepEqual(observed.intentLeaves,['open-recovery.intent.json']);
});
