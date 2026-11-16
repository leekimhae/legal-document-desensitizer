import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const prior='artifacts/WB-08/r4-full-candidate-20261113/full14-20261116-01';
const dest='artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01';
fs.mkdirSync(dest,{recursive:true});
const write=(name,text)=>fs.writeFileSync(path.join(dest,name),text,{flag:'wx'});
const priorSha=createHash('sha256').update(fs.readFileSync(path.join(prior,'preflight-binding.json'))).digest('hex');
const extras=[
 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\full14-20261116-01',
 'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第14次',
 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\button-visibility-20261116-01',
 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\button-visibility-20261116-01\\closeout-20261116-01',
 'C:\\Users\\小李\\Desktop\\WB08-ButtonVisibility-20261116-01',
 'C:\\Users\\小李\\Desktop\\WB08-ButtonVisibility-20261116-01\\positive',
 'C:\\Users\\小李\\Desktop\\WB08-ButtonVisibility-20261116-01\\positive\\02_Agent脱敏材料'
];
let source=fs.readFileSync(path.join(prior,'preflight-binding.ps1'),'utf8');
source=source.replaceAll('full14-20261116-01','full15-20261116-01').replaceAll('R14','R15').replaceAll('第14次','第15次').replace('run=\'full15-20261116-01\';round=14',"run='full15-20261116-01';round=15");
source=source.replace("previous='C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\full13-20261115-01\\preflight-binding.json'","previous='C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\full14-20261116-01\\preflight-binding.json'").replace("previousRun='full13-20261115-01';previousRound=13","previousRun='full14-20261116-01';previousRound=14").replace("previousSha256='c5dbcc36dbf096cd907f617eaf391507c223717b917be7cd80fe9ed58ac9e896'",`previousSha256='${priorSha}'`).replaceAll('R13_BASELINE','R14_BASELINE').replace('attempt14 authorization','attempt15 authorization');
source=source.replace('requiredAdditionalDirectories=@(',"requiredAdditionalDirectories=@(\n"+extras.map(p=>"   '"+p+"',").join('\n'));
write('preflight-binding.ps1',source);
let runner=fs.readFileSync(path.join(prior,'run-preflight.ps1'),'utf8').replaceAll('full14-20261116-01','full15-20261116-01').replaceAll('R14','R15').replaceAll('r14','r15').replaceAll('round=14','round=15').replaceAll('$proof.round-ne14','$proof.round-ne15').replaceAll('full13-20261115-01','full14-20261116-01').replaceAll('previousRound=13','previousRound=14').replace('guest-connection-step03-20261116','guest-connection-session-20261113');
write('run-preflight.ps1',runner);
let test=fs.readFileSync(path.join(prior,'test-preflight.mjs'),'utf8');
test=test.replaceAll('full14-20261116-01','__CURRENT__').replaceAll('full13-20261115-01','full14-20261116-01').replaceAll('__CURRENT__','full15-20261116-01').replaceAll('R14','R15').replaceAll('r14','r15').replaceAll('R13_BASELINE','R14_BASELINE').replaceAll('第14次','第15次').replaceAll('第13次','第14次').replaceAll("round:13","round:14").replaceAll("round,14","round,15").replaceAll("previousRound,13","previousRound,14").replaceAll("frozenDirectoryCount,7","frozenDirectoryCount,14").replaceAll("frozenDirectories.length,7","frozenDirectories.length,14").replaceAll('guest-connection-step03-20261116','guest-connection-session-20261113').replace('current14 to previous13','current15 to previous14').replace('root-contained14','root-contained15').replace('preserves all13','preserves all14');
write('test-preflight.mjs',test);
fs.copyFileSync(path.join(prior,'archive-critical-pins.json'),path.join(dest,'archive-critical-pins.json'),fs.constants.COPYFILE_EXCL);
let freeze=fs.readFileSync(path.join(prior,'freeze-host-evidence.mjs'),'utf8').replaceAll('full14-20261116-01','full15-20261116-01');
freeze=freeze.replace("'artifacts/WB-08/r4-step03-tool-dependencies-20261115'","'artifacts/WB-08/r4-step03-tool-dependencies-20261115','artifacts/WB-08/step03-button-visibility-20261116','docs/verification/WB08-R4-第14次完整复测-20261116.md','docs/verification/WB08-第3步按钮可见性修复-20261116.md','tests/product/wb08-r4-attempt14-evidence.test.mjs'");
write('freeze-host-evidence.mjs',freeze);
write('.gitattributes','* -text -whitespace\n');
write('user-approval-source.txt','批准第 15 次完整 R4，用已修复的按钮定位跑。\n用桌面同级新目录 WB08虚拟机输出-R4-20261113-第15次，不要动之前任何一轮的目录。\n按 R4 清单 10 步跑，顺序是 02敏感识别—03分组—03复核快照，不要提前切页。\n跑完按 PASS / FAIL / UNKNOWN 出表，首错就停，不要自己开第 16 次。\n');
write('root-preparation-source.json',JSON.stringify({run:'full15-20261116-01',previous:prior,previousPreflightSha256:priorSha,extraFrozenPaths:extras,source:'New current user R15 authorization',businessCalls:0,productStarted:false},null,2)+'\n');
console.log(JSON.stringify({created:dest,priorSha,extraPaths:extras.length}));
