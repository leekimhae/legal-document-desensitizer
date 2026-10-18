import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { HERE,ROOT,PATHS,TARGET,BASE_MANIFEST_SHA,readBase,hash,fingerprint,composeMetadata,prerequisitesFor } from './build-repair.mjs';
const {raw,manifest}=readBase();
const initialContract=existsSync(join(HERE,'repair-bundle/repair-contract.json'))?readFileSync(join(HERE,'repair-bundle/repair-contract.json')):null;
const initialPayloadPresent=existsSync(join(HERE,'repair-bundle/payload'));
test('original candidate and all six old fingerprints are pinned',()=>{
 assert.equal(hash(raw),BASE_MANIFEST_SHA);assert.equal(PATHS.length,6);assert.equal(PATHS.at(-1),'便携清单.json');
 const pin=JSON.parse(readFileSync(join(HERE,'base-pin.json')));assert.equal(pin.finalized,false);assert.equal(pin.entries.at(-1).sha256,BASE_MANIFEST_SHA);
 assert.equal(TARGET,['C:','Users','T','Desktop','WB08-1018简化','法律文书脱敏助手-便携版'].join(String.fromCharCode(92)));
});
test('metadata regenerates a self-inclusive fixed point and preserves every other entry',()=>{
 const payload=new Map(PATHS.slice(0,4).map((path,n)=>[path,Buffer.from('synthetic-new-'+n)]));
 const output=composeMetadata(manifest,payload),next=JSON.parse(output.get('便携清单.json'));
 assert.equal(next.declaredEntries,30449);assert.equal(next.declaredBytes,next.entries.reduce((n,row)=>n+row.bytes,0)+output.get('便携清单.json').length);
 for(const row of next.entries){const prior=manifest.entries.find(old=>old.path===row.path);if(output.has(row.path))assert.deepEqual((({bytes,sha256})=>({bytes,sha256}))(row),fingerprint(output.get(row.path)));else assert.deepEqual(row,prior);}
 assert.match(output.get('使用说明.txt').toString(),new RegExp(String(next.declaredBytes)));
 assert.deepEqual(output.get('便携清单.json'),composeMetadata(manifest,payload).get('便携清单.json'));
});
test('metadata rejects missing or injected payload paths',()=>{
 assert.throws(()=>composeMetadata(manifest,new Map()));
 const payload=new Map(PATHS.slice(0,4).map(path=>[path,Buffer.from('synthetic')]));payload.set('../case.txt',Buffer.from('forbidden'));assert.throws(()=>composeMetadata(manifest,payload));
});
test('unchanged source IPC renderer native and policy prerequisite closure is bound',()=>{
 const pins=prerequisitesFor(manifest);assert.equal(pins.length,106);
 for(const row of manifest.entries.filter(row=>/^(out\/|python-core\/|references\/|tools\/)/.test(row.path)&&!PATHS.includes(row.path)))assert.ok(pins.some(pin=>pin.path===row.path&&pin.sha256===row.sha256));
 for(const path of PATHS)assert.equal(pins.some(row=>row.path===path),false);
});
test('installer retains exact retry and T scope without mutating finalization state',()=>{
 const script=readFileSync(join(HERE,'repair-bundle/apply-repair.ps1'),'utf8');
 assert.match(script,/\$io\.HResult -ne -2147023721/);assert.doesNotMatch(script,/HResult\s*-band|Stop-Process|taskkill|SetAccessControl|AppContainerProfile/);
 assert.match(script,/\$Contract\.entries\.Count-ne6/);assert.match(script,/\$Contract\.prerequisites\.Count-ne106/);
 assert.equal(existsSync(join(HERE,'repair-bundle/repair-contract.json')),initialContract!==null);assert.equal(existsSync(join(HERE,'repair-bundle/payload')),initialPayloadPresent);
});
test('finalization without explicit source commit and payload root is refused without changing contract',()=>{
 const run=spawnSync(process.execPath,[join(HERE,'build-repair.mjs'),'--finalize'],{cwd:ROOT,windowsHide:true,encoding:'utf8'});
 assert.notEqual(run.status,0);if(initialContract)assert.deepEqual(readFileSync(join(HERE,'repair-bundle/repair-contract.json')),initialContract);else assert.equal(existsSync(join(HERE,'repair-bundle/repair-contract.json')),false);
});
test('generated T target has one separator and passes real account prefix and canonical guards without writes',()=>{
 const slash=String.fromCharCode(92);
 const expected=['C:','Users','T','Desktop','WB08-1018简化','法律文书脱敏助手-便携版'].join(slash);
 assert.equal(TARGET,expected,'JavaScript target must contain single Windows path separators');
 const script=readFileSync(join(HERE,'repair-bundle/apply-repair.ps1'),'utf8');
 const target=script.match(/^\$target='([^']+)'$/m)?.[1];assert.equal(target,expected);
 const quote=value=>"'"+value.replaceAll("'","''")+"'";
 const source=`$ErrorActionPreference='Stop'\n$target=${quote(target)}\n$separator=[char]92\n$expectedRoot='C:'+$separator+'Users'+$separator+'T'\nif(-not$target.StartsWith($expectedRoot+$separator,[StringComparison]::OrdinalIgnoreCase)){throw 'ACCOUNT_PREFIX_FALSE'}\nif(-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($target),$target)){throw 'CANONICAL_COMPARE_FALSE'}\nWrite-Output 'TARGET_ACCOUNT_PREFIX_AND_CANONICAL_OK'`;
 const result=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{windowsHide:true,encoding:'utf8',timeout:15000});
 assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/TARGET_ACCOUNT_PREFIX_AND_CANONICAL_OK/);
});