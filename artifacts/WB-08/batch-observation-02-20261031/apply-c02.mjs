// One explicit, narrow C02 code application. No runnable config or UI launch.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const MAIN='E:/CodexData/Projects/2026案件脱敏软件',W2='E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件';
const C1=W2+'/artifacts/WB-08/RG64-20261024/batch-observation-01/control',C2=C1+'-02';
const ROOT=path.dirname(fileURLToPath(import.meta.url)),OUT=path.join(ROOT,'application'),D=MAIN+'/artifacts/WB-08/closeout-20261031/dialog-interface-fix';
const marker1=W2+'/.task-work/WB08-BATCH-OBS-01/batch-attempt.json',marker2=W2+'/.task-work/WB08-BATCH-OBS-02/batch-attempt.json';
const check=(ok,code)=>{if(!ok)throw Error(code);},digest=b=>createHash('sha256').update(b).digest('hex');
function ancestors(dir){let at=path.resolve(dir);for(;;){const s=fs.lstatSync(at);check(s.isDirectory()&&!s.isSymbolicLink(),'REPARSE:'+at);const p=path.dirname(at);if(p===at)break;at=p;}}
function pin(file){ancestors(path.dirname(file));const st=fs.lstatSync(file);check(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1,'PLAIN_INDEPENDENT_FILE:'+file);const raw=fs.readFileSync(file);return {path:file,bytes:raw.length,sha256:digest(raw)};}
function snapshot(dir){return fs.readdirSync(dir).sort().map(name=>({name,...pin(path.join(dir,name))}));}
function json(file,value){fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});}
const app=[
 ['main.mjs',D+'/main.after.mjs','fa9040bf4895b5c3561bd556bf89e48148b5c680ddc857144483c4908c8dbf70',true],
 ['prepare-scene.mjs',ROOT+'/prepare-scene.mjs','3ed1cf90b4d84cbd5f511bef85b35943ef5ecd36555b29d66fad602e6e74ca0f',true],
 ['prepare-scene.test.mjs',ROOT+'/prepare-scene.test.mjs','9ce6b8ee898ed563c1563afab9e7c2e383045c337825d37a32f121c9c4a53483',true],
 ['dialog-interface.mjs',D+'/dialog-interface.mjs','98536a71ccc28d91a538f5c7aa3987728b68ac350726c2f67ba0b19debc0fd5e',false],
 ['dialog-interface.test.mjs',D+'/dialog-interface.test.mjs','96799f250b1461528efd454316559968429d4c208cd0c63acb270a5a7746ff9e',false],
 ['source-options.fixture.json',D+'/source-options.fixture.json','f440f98ec1f3d18a483fc3ef1b8f7a828ca3d5d1e30950319959295e9b725fa6',false],
 ['main.before.mjs',D+'/main.before.mjs','607e3de7171315ae040ceb6501a49a1f578c2e72d3ab5d0c1c942bb2a3224b6c',false],
 ['applied-main.test.mjs',ROOT+'/applied-main.test.mjs',null,false]
];
check(process.argv.length===3&&process.argv[2]==='--apply','EXPLICIT_APPLY_ONLY');check(process.versions.node==='24.19.0'&&process.versions.electron===undefined,'PURE_PINNED_NODE');ancestors(C2);ancestors(ROOT);check(!fs.existsSync(OUT),'APPLICATION_ALREADY_RECORDED');
const initial=JSON.parse(fs.readFileSync(MAIN+'/artifacts/WB-08/formal-g03-20261031/c02-initial-copy.json'));check(initial.configExcluded===true&&initial.uiLaunchBudget===0&&initial.files.length===17,'COPY_RECORD');
const before=snapshot(C2);check(before.length===17&&before.every(row=>initial.files.some(x=>x.name===row.name&&x.bytes===row.bytes&&x.sha256===row.sha256)),'C02_INITIAL_BYTES_CHANGED');check(!fs.existsSync(C2+'/config.actual.json')&&!fs.existsSync(marker2),'NO_UI_CONFIG_OR_MARKER');
const preserved={control1:snapshot(C1),marker1:pin(marker1)};
const sources=app.map(([name,from,sha256,replace])=>{const p=pin(from);check(sha256===null||p.sha256===sha256,'CANDIDATE_PIN:'+name);check(fs.existsSync(C2+'/'+name)===replace,'TARGET_FRESHNESS:'+name);return {name,from,replace,...p};});
fs.mkdirSync(OUT);fs.mkdirSync(OUT+'/before');json(OUT+'/before.json',{before,preserved,sources,uiLaunchBudget:0});
for(const row of sources){const target=C2+'/'+row.name;if(row.replace){fs.copyFileSync(target,OUT+'/before/'+row.name,fs.constants.COPYFILE_EXCL);check(before.some(x=>x.name===row.name&&x.sha256===pin(target).sha256),'TARGET_CHANGED:'+row.name);fs.writeFileSync(target,fs.readFileSync(row.from));}else fs.copyFileSync(row.from,target,fs.constants.COPYFILE_EXCL);check(pin(target).sha256===row.sha256,'APPLICATION_RAW_DRIFT:'+row.name);}
const after=snapshot(C2);check(JSON.stringify(snapshot(C1))===JSON.stringify(preserved.control1)&&JSON.stringify(pin(marker1))===JSON.stringify(preserved.marker1),'C01_OR_MARKER_CHANGED');check(!fs.existsSync(C2+'/config.actual.json')&&!fs.existsSync(marker2),'NO_UI_CONFIG_OR_MARKER');
json(OUT+'/application.json',{status:'C02_CODE_APPLIED_STATIC_ONLY_NOT_EXECUTED',controlRoot:C2,before,after,overwritten:sources.filter(x=>x.replace).map(x=>x.name),added:sources.filter(x=>!x.replace).map(x=>x.name),C01AndMarkerUnchanged:true,uiLaunchBudget:0,configPublished:false,uiMarkerCreated:false,productStarted:false});console.log(JSON.stringify({status:'APPLIED_STATIC_ONLY',files:after.length,replaced:3,added:5,C01AndMarkerUnchanged:true,uiLaunchBudget:0}));
