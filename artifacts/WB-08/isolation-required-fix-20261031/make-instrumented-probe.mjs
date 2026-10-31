import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const S='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件',R='E:/CodexData/Projects/2026案件脱敏软件/artifacts/WB-08/isolation-required-fix-20261031';
let raw=fs.readFileSync(S+'/desktop/native/SidecarHost.cs','utf8');
const replacements=[
['    static string Digest(Stream stream) {', '    static long ProbeHashTicks, ProbeDirectoriesTicks, ProbeOpenTicks, ProbeFiles;\n    static string DigestOriginal(Stream stream) {'],
['    static string Relative(string value)', '    static string Digest(Stream stream) {var sw=System.Diagnostics.Stopwatch.StartNew();try{return DigestOriginal(stream);}finally{ProbeHashTicks+=sw.ElapsedTicks;}}\n    static string Relative(string value)'],
['static FileStream PinFile(string path) { PinDirectories(Path.GetDirectoryName(path));SafeFileHandle handle=PinOne(path,false);var stream=new FileStream(handle,FileAccess.Read);Pins.Add(stream);return stream; }','static FileStream PinFile(string path) {var sw=System.Diagnostics.Stopwatch.StartNew();PinDirectories(Path.GetDirectoryName(path));ProbeDirectoriesTicks+=sw.ElapsedTicks;sw.Restart();SafeFileHandle handle=PinOne(path,false);var stream=new FileStream(handle,FileAccess.Read);ProbeOpenTicks+=sw.ElapsedTicks;ProbeFiles++;Pins.Add(stream);return stream; }']
];
for(const [before,after] of replacements){assert.equal(raw.split(before).length,2,'exact original fragment');raw=raw.replace(before,after);}
fs.mkdirSync(R+'/instrumented-only');fs.writeFileSync(R+'/instrumented-only/SidecarHost.cs',raw,{flag:'wx'});
const original=fs.readFileSync(S+'/desktop/native/SidecarHost.cs');fs.writeFileSync(R+'/instrumentation.json',JSON.stringify({originalSourceSha256:createHash('sha256').update(original).digest('hex'),instrumentedOnly:true,algorithmChanged:false,productionChanged:false,onlyInvoked:['VerifyRuntime','ReleasePins'],noMain:true,noPrepare:true,noAcl:true,noProfile:true,noJob:true,replacements:replacements.map(([before])=>before)},null,2)+'\n',{flag:'wx'});