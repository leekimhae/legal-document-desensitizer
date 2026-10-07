import {createWriteStream,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
const tests=['wb05-case-storage','wb05-case-business','wb05-generation-commit','case-idempotency','wb05-v2-workspace',
 'workspace-store','decision-journal-store','batch-journal-store','manual-journal-store','ledger-append-race','preview-witness-readiness']
 .map(name=>`tests/product/${name}.test.mjs`);
const sources=['desktop/electron/case/case-controller.ts','desktop/electron/case/case-storage.ts','desktop/electron/case/commit-store.ts',
 'desktop/electron/case/generation-commit-store.ts','desktop/electron/import/import-store.ts','desktop/electron/workspace/workspace-store.ts',
 'desktop/electron/paths/path-grant-service.ts','desktop/electron/release/release-audit-engine-session.ts',
 'desktop/electron/release/release-recovery-engine-session.ts','desktop/electron/release/release-recovery-intent.ts',
 'tests/product/fixtures/case-engine-chain.mjs','out/native/PathBroker.exe',...tests];
const hash=()=>Object.fromEntries(sources.map(path=>[path,createHash('sha256').update(readFileSync(path)).digest('hex')]));
const owned=()=>readdirSync(tmpdir()).filter(name=>name.startsWith('wb05-case-storage-')||name.startsWith('wb02-controller-')).sort();
const processes=()=>execFileSync('powershell',['-NoProfile','-Command',"@(Get-CimInstance Win32_Process -Filter \"Name = 'PathBroker.exe' OR Name = 'SidecarHost.exe' OR Name = 'SecretPrompt.exe'\" | ForEach-Object { $_.ProcessId }) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true}).trim();
const startedAt=new Date().toISOString(),before=hash(),tempsBefore=owned(),processesBefore=processes();
const log='artifacts/WB-05/integration-business-scoped.log',output=createWriteStream(log);
// The expensive full business/PDF journey is reserved for the final frozen
// checkpoint. This scope includes both actual local-controller tests.
const args=['--experimental-strip-types','--test','--test-reporter=tap','--test-concurrency=1',
 '--test-name-pattern=^(?!WB05 v2 real isolated)',...tests];
const child=spawn(process.execPath,args,{windowsHide:true});child.stdout.on('data',b=>output.write(b));child.stderr.on('data',b=>output.write(b));
const exitCode=await new Promise(resolve=>child.on('close',resolve));await new Promise(resolve=>output.end(resolve));
const after=hash(),tempsAfter=owned(),processesAfter=processes(),text=readFileSync(log,'utf8');
const totals=Object.fromEntries([...text.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\r?$/gm)].map(m=>[m[1],Number(m[2])]));
const receipt={scope:'registered case consumers and protected snapshots: scoped development checks',base:'a7c2efe',
 startedAt,endedAt:new Date().toISOString(),exitCode,totals,command:[process.execPath,...args],log,before,after,
 sourceUnchanged:JSON.stringify(before)===JSON.stringify(after),newOwnedTemps:tempsAfter.filter(n=>!tempsBefore.includes(n)),
 processesBefore,processesAfter,closed:false,productionReady:false,fullBusinessJourneyVerified:false,
 pending:['Full v2 resolve/decision/batch/manual journey and OCR image/preview chain at final source-frozen checkpoint.',
 'Publication, signing, controlled Agent grants, explicit migration, UI and WB05-11/12.']};
writeFileSync('artifacts/WB-05/business-consumers-verification.json',JSON.stringify(receipt,null,2)+'\n');
writeFileSync('artifacts/WB-05/integration-business-scoped.exit',`${exitCode}\n`);
console.log(JSON.stringify({exitCode,totals,sourceUnchanged:receipt.sourceUnchanged,newOwnedTemps:receipt.newOwnedTemps,processesBefore,processesAfter}));
process.exitCode=exitCode===0&&receipt.sourceUnchanged&&receipt.newOwnedTemps.length===0&&processesBefore===processesAfter?0:1;
