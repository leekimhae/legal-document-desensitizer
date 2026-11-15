import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const leaf=/^[a-z][a-z0-9-]*\.(?:ps1|json)$/u;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function scriptDependencies(text){
 const load=/\[scriptblock\]\s*::\s*Create\s*\(\s*\[IO\.File\]\s*::\s*ReadAllText\s*\(\s*\(\s*Join-Path\s+\$RunDir\s+'([a-z][a-z0-9-]*\.ps1)'\s*\)\s*\)\s*\)/giu;
 const refs=[...text.matchAll(load)].map(match=>match[1]);
 const executableReads=[...text.matchAll(/\[scriptblock\]\s*::\s*Create\s*\(\s*\[IO\.File\]\s*::\s*ReadAllText\s*\(/giu)];
 const runDirScripts=[...text.matchAll(/Join-Path\s+\$RunDir\s+'([^']+\.ps1)'/giu)].map(match=>match[1]);
 if(executableReads.length!==refs.length||runDirScripts.some(name=>!refs.includes(name))||/^\s*\.\s+(?!\(\s*\[scriptblock\]\s*::\s*Create)/imu.test(text))throw Error('UNRESOLVED_SCRIPT_LOAD');
 return [...new Set(refs)];
}
export function prepareTools(configFile,destination){
 if(fs.existsSync(destination))throw Error('DESTINATION_EXISTS_NO_OVERWRITE');
 const config=JSON.parse(fs.readFileSync(configFile,'utf8').replace(/^\uFEFF/,''));
 const base=path.resolve(path.dirname(configFile),config.baseDir??'.');
 const roots=config.sourceRoots.map(root=>path.resolve(base,root));
 if(!Array.isArray(config.entrypoints)||!config.entrypoints.length)throw Error('ENTRYPOINTS_REQUIRED');
 const rows=new Map();
 function add(name,explicit,declared){
  if(!leaf.test(name))throw Error('UNSAFE_TOOL_NAME '+name);
  if(rows.has(name))return;
  const source=explicit??roots.map(root=>path.join(root,name)).find(candidate=>fs.existsSync(candidate));
  if(!source||!fs.statSync(source).isFile())throw Error('SOURCE_DEPENDENCY_MISSING '+name);
  const bytes=fs.readFileSync(source),dependencies=declared??(name.endsWith('.ps1')?scriptDependencies(bytes.toString('utf8')):[]);
  rows.set(name,{name,bytes:bytes.length,sha256:sha(bytes),dependencies,source:path.resolve(source),buffer:bytes});
  for(const dependency of dependencies)add(dependency);
 }
 for(const entry of config.entrypoints)add(entry);
 for(const extra of config.extraFiles??[]){const source=path.resolve(base,extra.path);add(path.basename(source),source,extra.dependencies??[]);}
 if(config.gateEntrypoints){
  const checker=rows.get('verify-dependencies.ps1');if(!checker)throw Error('ENTRY_GATE_CHECKER_REQUIRED');
  for(const entry of config.entrypoints){
   const row=rows.get(entry);
   const prelude=`# Generated dependency gate: runs before any UI/helper/business script loads.\n$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\\')\n$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'\nif(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}\n$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)\n$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()\ntry{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}\nif($R4DependencyCheckerSha -cne '${checker.sha256}'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}\n$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile '${entry}')\nif($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}\n# Original tool follows only after the complete dependency check.\n`;
   row.sourceBytes=row.bytes;row.sourceSha256=row.sha256;row.entryGate='BEFORE_ANY_HELPER_LOAD';
   row.buffer=Buffer.concat([Buffer.from(prelude),row.buffer]);row.bytes=row.buffer.length;row.sha256=sha(row.buffer);
   row.dependencies=[...new Set([...row.dependencies,'verify-dependencies.ps1'])];
  }
 }
 const manifest={schemaVersion:1,kind:'WB08_STEP03_TOOL_DEPENDENCIES',entrypoints:config.entrypoints,files:[...rows.values()].map(({buffer,...row})=>row),runtimeData:config.runtimeData??[],businessStarted:false,round13Started:false};
 fs.mkdirSync(destination,{recursive:true});
 for(const row of rows.values())fs.writeFileSync(path.join(destination,row.name),row.buffer,{flag:'wx'});
 const manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
 fs.writeFileSync(path.join(destination,'manifest.json'),manifestBytes,{flag:'wx'});
 const result={status:'TRANSFER_SET_PREPARED',files:rows.size,entrypoints:config.entrypoints.length,manifestSha256:sha(manifestBytes),destination:path.resolve(destination),businessStarted:false};
 console.log(JSON.stringify(result));return result;
}
if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const [config,destination]=process.argv.slice(2);if(!config||!destination)throw Error('USAGE prepare-tools.mjs config.json fresh-destination');prepareTools(config,destination);
}
