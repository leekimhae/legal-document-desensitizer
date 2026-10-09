import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir,lstat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const install='C:/Users/29628/AppData/Local/Temp/wb05-final-temp-g6FkJJ/wb05-packaged-G7RHMq/package/法律文书脱敏助手-便携版';
const executable=join(install,'out/native/MineruHost.exe');
const recoveryRoot=join(here,'raw-native-recovery');
await assert.rejects(lstat(recoveryRoot),{code:'ENOENT'});await mkdir(recoveryRoot);
const jobId=randomUUID();const body=Buffer.from(JSON.stringify({protocolVersion:1,type:'host.prepare',jobId,installRoot:install,recoveryRoot}));
const size=Buffer.alloc(4);size.writeUInt32LE(body.length);
const startedAt=new Date().toISOString();
const child=spawnSync(executable,[],{cwd:install,windowsHide:true,timeout:120000,maxBuffer:1024*1024,
  env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR??process.env.SystemRoot},input:Buffer.concat([size,body])});
const events=[];let at=0;const output=child.stdout??Buffer.alloc(0);
while(at<output.length){assert.ok(at+4<=output.length,'truncated frame length');const n=output.readUInt32LE(at);at+=4;assert.ok(at+n<=output.length,'truncated frame body');events.push(JSON.parse(output.subarray(at,at+n).toString('utf8')));at+=n;}
await writeFile(join(here,'raw-prepare.stdout.bin'),output,{flag:'wx'});
await writeFile(join(here,'raw-prepare.stderr.log'),child.stderr??Buffer.alloc(0),{flag:'wx'});
const receipt={task:'WB-06',scope:'one-original-packaged-host-prepare-only-diagnostic',formalAcceptance:false,closed:false,
  startedAt,endedAt:new Date().toISOString(),jobId,installRoot:install,recoveryRoot,
  executableSha256:createHash('sha256').update(await readFile(executable)).digest('hex'),
  exitCode:child.status,signal:child.signal,error:child.error?.message??null,stderrBytes:child.stderr?.length??0,events,
  workerRequested:false,stdoutSha256:createHash('sha256').update(output).digest('hex')};
await writeFile(join(here,'raw-prepare.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({exitCode:child.status,signal:child.signal,error:receipt.error,jobId,workerRequested:false,events}));
