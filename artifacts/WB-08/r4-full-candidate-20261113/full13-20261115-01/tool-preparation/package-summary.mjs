import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const a=path.dirname(fileURLToPath(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const h=fs.readFileSync(path.join(a,'helper-libs.zip')),z=fs.readFileSync(path.join(a,'R13-step03-tools-01.zip')),m=fs.readFileSync(path.join(a,'step03-transfer/manifest.json')),config=fs.readFileSync(path.join(a,'helper-libs-staging/run-config.json'));
const helpers=JSON.parse(fs.readFileSync(path.join(a,'helper-libs-staging/helper-libs-manifest.json'),'utf8'));
const expected={run:'full13-20261115-01',sha256:sha(h),bytes:h.length,members:helpers.members.length+1,sourceConfigurationSha256:sha(config)};
fs.writeFileSync(path.join(a,'helper-libs-expected.json'),JSON.stringify(expected,null,2)+'\n',{flag:'wx'});
const packages={run:'full13-20261115-01',step03:{name:'R13-step03-tools-01.zip',files:21,entries:22,sha256:sha(z),bytes:z.length,manifestSha256:sha(m)},helpers:{files:helpers.members.length,entries:helpers.members.length+1,sha256:sha(h),bytes:h.length},businessStarted:false,productStarted:false,earlierEmptyZip:'R13-step03-tools.zip retained; failed local packaging, never transferred'};
fs.writeFileSync(path.join(a,'packages.json'),JSON.stringify(packages,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(packages));
