import {createWriteStream,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
const files=['desktop/electron/case/case-storage.ts','desktop/electron/case/append-store.ts',
 'desktop/electron/case/commit-store.ts','desktop/electron/case/generation-commit-store.ts',
 'desktop/electron/case/case-controller.ts','desktop/shared/case-contract.ts','contracts/ipc/case-response-v1.json',
 'tests/product/wb05-case-storage.test.mjs','tests/product/wb05-generation-commit.test.mjs',
 'tests/product/case-idempotency.test.mjs','tests/product/case-ipc-contract.test.mjs','out/native/PathBroker.exe'];
const hash=()=>Object.fromEntries(files.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
const temporary=()=>readdirSync(tmpdir()).filter(n=>n.startsWith('wb05-case-storage-')||n.startsWith('wb05-generation-commit-')).sort();
const processes=()=>execFileSync('powershell',['-NoProfile','-Command',"@(Get-CimInstance Win32_Process -Filter \"Name = 'PathBroker.exe'\" | ForEach-Object { $_.ProcessId }) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true}).trim();
const before=hash(),tempsBefore=temporary(),processesBefore=processes();
const output=createWriteStream('artifacts/WB-05/integration-storage-final.log');
const child=spawn(process.execPath,['--experimental-strip-types','--test','--test-reporter=tap','--test-concurrency=1',...files.filter(p=>p.endsWith('.test.mjs'))],{windowsHide:true});
child.stdout.on('data',b=>output.write(b));child.stderr.on('data',b=>output.write(b));
const exitCode=await new Promise(resolve=>child.on('close',resolve));await new Promise(resolve=>output.end(resolve));
const after=hash(),tempsAfter=temporary(),processesAfter=processes();
const receipt={scope:'trusted business storage and uncertainty IPC contracts only',sourceBase:'46ca062',
 closed:false,productionReady:false,exitCode,before,after,sourceUnchanged:JSON.stringify(before)===JSON.stringify(after),
 tempsBefore,tempsAfter,newOwnedTemps:tempsAfter.filter(n=>!tempsBefore.includes(n)),processesBefore,processesAfter,
 log:'artifacts/WB-05/integration-storage-final.log',limitations:['Controller consumers, publication, signing, authorization, migration and WB05-11/12 remain pending.']};
writeFileSync('artifacts/WB-05/business-storage-verification.json',JSON.stringify(receipt,null,2)+'\n');
writeFileSync('artifacts/WB-05/integration-storage-final.exit',`${exitCode}\n`);
console.log(JSON.stringify({exitCode,sourceUnchanged:receipt.sourceUnchanged,newOwnedTemps:receipt.newOwnedTemps,processesBefore,processesAfter}));
process.exitCode=exitCode===0&&receipt.sourceUnchanged&&receipt.newOwnedTemps.length===0&&processesBefore===processesAfter?0:1;
