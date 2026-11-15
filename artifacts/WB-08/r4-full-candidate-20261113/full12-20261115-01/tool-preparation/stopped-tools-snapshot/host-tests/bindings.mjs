import assert from 'node:assert/strict';
export const expected={run:'full12-20261115-01',round:12,
 guestRunDir:String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full12-20261115-01`,
 install:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`,outputName:'WB08虚拟机输出-R4-20261113-第12次',
 bundle:String.raw`C:\WB08独立验收-R4-20261113\WB08终测-20261112`};
export function assertBindings(config){
 for(const [key,value] of Object.entries(expected))assert.equal(config[key],value,'R12_BINDING_'+key);
 assert.deepEqual(Object.keys(config.digests).sort(),['out/main/index.js','out/native/MineruHost.exe','out/native/SidecarHost.exe']);
 for(const value of Object.values(config.digests))assert.match(value,/^[a-f0-9]{64}$/u);
 assert.deepEqual(config.packageIdentity,{name:'legal-document-desensitizer',version:'0.1.0',productName:'法律文书脱敏助手',main:'./out/main/index.js'});
 assert.equal(config.packageIdentitySha256,'0dd1b0328d3fc8d7d8d31251484de77bf0ba8c9de0802a2ddccf9be9b4d04f75');
}
export function assertNoOldExecutionScope(source){
 for(const token of ['full10-20261115-01','full11-20261115-01','WB08-R4第10次-20261115','WB08虚拟机输出-R4-20261113-第11次','guest-connection-session-20261113','guest-connection-r4-11-20261115'])assert.ok(!source.includes(token),'OLD_EXECUTION_SCOPE:'+token);
}
