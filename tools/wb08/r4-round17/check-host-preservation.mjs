// Host-only old-evidence comparison. No VM, product, shell or transport imports.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import crypto from 'node:crypto';

const RUN='full17-20261116-01';
const ROOTS=['artifacts/WB-08/r4-full-candidate-20261113','artifacts/WB-08/step03-chain-20261116','artifacts/WB-08/step03-button-visibility-20261116'];
const BASELINE_SHA='c0df10b8b49a89f4ee75e7e00c88ff942e151a2688952e73742bb0bc1d0f0f3a';
const COUNTS={roots:3,directories:422,files:5545,links:0};
const repoDefault=fileURLToPath(new URL('../../../',import.meta.url));
const need=(ok,code)=>{if(!ok)throw Error(code);};
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const identity=stat=>({ino:String(stat.ino),dev:String(stat.dev),birthtimeNs:String(stat.birthtimeNs)});
const same=(left,right,fields)=>fields.every(key=>left[key]===right[key]);
const fileIdentity=stat=>({bytes:Number(stat.size),mtimeNs:String(stat.mtimeNs),ino:String(stat.ino),dev:String(stat.dev)});
function safeRelative(relative){return typeof relative==='string'&&relative.length>0&&!relative.includes('\0')&&!/[\\:]/u.test(relative)&&!path.posix.isAbsolute(relative)&&path.posix.normalize(relative)===relative&&relative.split('/').every(part=>part&&part!=='.'&&part!=='..');}
function underRoots(relative,roots){return roots.some(root=>relative===root||relative.startsWith(root+'/'));}
function plainParents(repo,relative){
 let cursor=repo;
 for(const part of relative.split('/')){cursor=path.join(cursor,part);const stat=fs.lstatSync(cursor);need(!stat.isSymbolicLink()&&stat.isDirectory(),'HOST_PARENT_NOT_PLAIN_DIRECTORY '+cursor);}
}
function validateBaseline(bytes,expectedSha256,expectedCounts){
 need(Buffer.isBuffer(bytes)&&sha(bytes)===expectedSha256,'HOST_BASELINE_SHA_DIFFERS');
 const baseline=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 need(baseline.status==='FROZEN_NOT_EXECUTED'&&baseline.run===RUN&&baseline.excluded==='current full17 directories only'&&baseline.noMoveRenameArchive===true,'HOST_BASELINE_SCHEMA');
 need(JSON.stringify(baseline.roots)===JSON.stringify(ROOTS)&&['directories','files','links'].every(key=>Array.isArray(baseline[key])),'HOST_BASELINE_ROOTS');
 need(Object.entries(expectedCounts).every(([key,count])=>Array.isArray(baseline[key])&&baseline[key].length===count),'HOST_BASELINE_COUNTS');
 const seen=new Set();
 for(const [kind,rows]of [['directory',baseline.directories],['file',baseline.files],['link',baseline.links]])for(const row of rows){
  need(safeRelative(row.path)&&underRoots(row.path,baseline.roots),'HOST_BASELINE_PATH');
  const key=row.path.toLowerCase();need(!seen.has(key),'HOST_BASELINE_DUPLICATE_PATH');seen.add(key);
  if(kind==='directory')need(['ino','dev','birthtimeNs'].every(field=>typeof row[field]==='string'&&/^\d+$/u.test(row[field])),'HOST_BASELINE_DIRECTORY_METADATA');
  if(kind==='file')need(Number.isSafeInteger(row.bytes)&&row.bytes>=0&&/^[a-f0-9]{64}$/u.test(row.sha256)&&['ino','dev','mtimeNs'].every(field=>typeof row[field]==='string'&&/^\d+$/u.test(row[field])),'HOST_BASELINE_FILE_METADATA');
 }
 need(baseline.roots.every(root=>baseline.directories.some(row=>row.path===root)),'HOST_BASELINE_ROOT_DIRECTORY_MISSING');
 return baseline;
}

export function compareHostBaseline({repo=repoDefault,baselineBytes,expectedSha256=BASELINE_SHA,expectedCounts=COUNTS}={}){
 const startedUtc=new Date().toISOString(),baseline=validateBaseline(baselineBytes,expectedSha256,expectedCounts);
 repo=fs.realpathSync(repo);const actual={directories:new Map(),files:new Map(),links:new Map()},excludedDirectories=[],differences=[];
 const issue=(kind,relative,detail={})=>differences.push({kind,path:relative,...detail});
 function walk(relative){
  const absolute=path.join(repo,relative);
  try{
   const before=fs.lstatSync(absolute,{bigint:true});
   if(before.isSymbolicLink()){actual.links.set(relative,{path:relative});return;}
   if(before.isDirectory()){
    const directory=identity(before);actual.directories.set(relative,{path:relative,...directory});
    for(const name of fs.readdirSync(absolute).sort()){
     const child=relative+'/'+name,stat=fs.lstatSync(path.join(repo,child),{bigint:true});
     // Only real direct directories below the full-R4 root are current-run exclusions.
     // A same-prefix file or junction is always included in the old-tree comparison.
     if(relative===ROOTS[0]&&name.startsWith('full17')&&stat.isDirectory()&&!stat.isSymbolicLink()){excludedDirectories.push(child);continue;}
     walk(child);
    }
    const after=fs.lstatSync(absolute,{bigint:true});
    if(!after.isDirectory()||after.isSymbolicLink()||!same(directory,identity(after),['ino','dev','birthtimeNs']))issue('DIRECTORY_CHANGED_DURING_READ',relative);
   }else if(before.isFile()){
    const metadata=fileIdentity(before),bytes=fs.readFileSync(absolute),after=fs.lstatSync(absolute,{bigint:true});
    actual.files.set(relative,{path:relative,...metadata,sha256:sha(bytes)});
    if(!after.isFile()||after.isSymbolicLink()||!same(metadata,fileIdentity(after),['bytes','mtimeNs','ino','dev'])||bytes.length!==metadata.bytes)issue('FILE_CHANGED_DURING_READ',relative);
   }else issue('UNSUPPORTED_FILESYSTEM_ENTRY',relative);
  }catch(error){issue('READ_ERROR',relative,{code:error.code??error.name,message:error.message});}
 }
 for(const root of baseline.roots){try{plainParents(repo,path.posix.dirname(root));walk(root);}catch(error){issue('READ_ERROR',root,{code:error.code??error.name,message:error.message});}}
 function compare(kind,rows,map,fields){
  const expected=new Map(rows.map(row=>[row.path,row]));
  for(const [relative,row]of expected){const observed=map.get(relative);if(!observed)issue(kind+'_MISSING',relative);else if(!same(row,observed,fields))issue(kind==='DIRECTORY'?'DIRECTORY_IDENTITY_CHANGED':kind+'_CHANGED',relative,{expected:row,observed});}
  for(const relative of map.keys())if(!expected.has(relative))issue(kind+'_ADDED',relative);
 }
 compare('DIRECTORY',baseline.directories,actual.directories,['ino','dev','birthtimeNs']);
 compare('FILE',baseline.files,actual.files,['bytes','sha256','mtimeNs','ino','dev']);
 compare('LINK',baseline.links,actual.links,[]);
 differences.sort((a,b)=>a.path.localeCompare(b.path)||a.kind.localeCompare(b.kind));
 return {schemaVersion:1,kind:'ROUND17_HOST_OLD_EVIDENCE_COMPARISON',run:RUN,status:differences.length?'FAIL':'PASS',startedUtc,finishedUtc:new Date().toISOString(),baseline:{sha256:sha(baselineBytes),bytes:baselineBytes.length,roots:baseline.roots,directories:baseline.directories.length,files:baseline.files.length,links:baseline.links.length},checkedDirectories:actual.directories.size,checkedFiles:actual.files.size,checkedLinks:actual.links.size,excludedDirectories,differences,readonlyOldRoots:true,noVmActions:true,noMoveRenameArchive:true,limits:['This bounded comparison does not hold an atomic filesystem lock.','Only current full17-prefixed real directories directly under the full-R4 artifact root are excluded.']};
}

export function writeHostComparison(result,output,{repo=repoDefault}={}){
 repo=fs.realpathSync(repo);const parent=path.join(repo,...ROOTS[0].split('/'),RUN,'host-preservation');
 output=path.resolve(output);need(path.dirname(output)===parent&&path.basename(output)==='final-host-comparison.json','HOST_OUTPUT_SCOPE');
 plainParents(repo,path.relative(repo,parent).split(path.sep).join('/'));
 const bytes=Buffer.from(JSON.stringify(result,null,2)+'\n'),fd=fs.openSync(output,'wx');
 try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 need(fs.readFileSync(output).equals(bytes),'HOST_OUTPUT_READBACK_DIFFERS');
 return {output,bytes:bytes.length,sha256:sha(bytes)};
}

export function runRound17HostComparison(){
 const repo=fs.realpathSync(repoDefault),baselineFile=path.join(repo,'.task-work/r17-host-freeze-01/host-baseline.json'),baselineStat=fs.lstatSync(baselineFile);
 need(baselineStat.isFile()&&!baselineStat.isSymbolicLink(),'HOST_BASELINE_NOT_PLAIN');
 const result=compareHostBaseline({repo,baselineBytes:fs.readFileSync(baselineFile)});
 result.tool={file:fileURLToPath(import.meta.url),sha256:sha(fs.readFileSync(fileURLToPath(import.meta.url)))};
 return {result,written:writeHostComparison(result,path.join(repo,...ROOTS[0].split('/'),RUN,'host-preservation','final-host-comparison.json'),{repo})};
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 need(process.argv.length===2,'HOST_COMPARISON_ACCEPTS_NO_ARGUMENTS');
 const {result,written}=runRound17HostComparison();console.log(JSON.stringify({status:result.status,run:RUN,directories:result.checkedDirectories,files:result.checkedFiles,differences:result.differences.length,...written}));if(result.status!=='PASS')process.exitCode=1;
}
