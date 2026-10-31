import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SOURCE = 'E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件';
export const MAIN = 'E:/CodexData/Projects/2026案件脱敏软件';
export const NODE = `${MAIN}/.task-work/RG64-20261024/dependency-repair-20261031-01/toolchain-preparation/toolchain/node/bin/node.exe`;
const GIT = 'E:/CodexData/Runtimes/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd/git.exe';
export const CONFIG_SHA = '194ccb6daa239a473b205f1a20304dc73abcebcb75a29a9f7fd91ea3e704b49c';
const NODE_SHA = '3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237';
const SYSTEM_ROOT = 'C:/Windows';
const BINARY_PINS = {
  csc:{path:`${SYSTEM_ROOT}/Microsoft.NET/Framework64/v4.0.30319/csc.exe`,bytes:2569832,rawSha256:'46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00'},
  esbuild:{path:`${MAIN}/node_modules/.pnpm/esbuild@0.25.12/node_modules/esbuild/lib/main.js`,bytes:88706,rawSha256:'0d1241812c443111d39475dfc66836003e9ef8b87e54d990dd67df29d20010e1'},
  platform:{path:`${MAIN}/node_modules/.pnpm/@esbuild+win32-x64@0.25.12/node_modules/@esbuild/win32-x64/esbuild.exe`,bytes:10617344,rawSha256:'cae1bbc86f4df800b01d99e28aea0a154b02243de6797e98f48a9b88a64a7be0'},
};
const SCOPE = ['desktop','python-core','tests','tools','contracts','references','templates','package.json','pnpm-lock.yaml'];
const TARGETS = ['main','preload','renderer'];
const NATIVE = ['SecretPrompt.exe','PathBroker.exe','SidecarHost.exe','MineruHost.exe','SidecarIntegrity.cs','MineruIntegrity.cs'];
const canon = p => path.win32.resolve(p).replaceAll('\\','/').toLowerCase();
const same = (a,b) => typeof a === 'string' && typeof b === 'string' && canon(a) === canon(b);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const ownFile = fileURLToPath(import.meta.url);
const fail = code => { throw Error(code); };

export function fixedPaths() {
  const task = path.win32.join(MAIN,'.task-work/ISOLATION-ROOT-20261031-03');
  const candidate = path.win32.join(task,'candidate'), out = path.win32.join(candidate,'out'), cache = path.win32.join(task,'cache');
  return {task,candidate,out,cache,record:path.win32.join(task,'build-record-01'),temp:path.win32.join(task,'temporary'),
    ...Object.fromEntries([...TARGETS,'native'].map(k=>[k,path.win32.join(out,k)])),
    cacheMain:path.win32.join(cache,'main'),cachePreload:path.win32.join(cache,'preload'),cacheRenderer:path.win32.join(cache,'renderer')};
}
function exactPaths(paths) { assert.deepEqual(paths,fixedPaths(),'FIXED_OUTPUT_PATHS'); }
export function validatePolicy(p) {
  assert.match(p.expectedCommit ?? '',/^[a-f0-9]{40}$/,'FULL_EXPECTED_COMMIT_REQUIRED');
  assert.equal(p.head,p.expectedCommit,'SOURCE_HEAD_MISMATCH');
  for (const name of ['trackedDirty','stagedDirty','untracked']) assert.equal(p[name],'',`SOURCE_${name.toUpperCase()}`);
  assert.equal(p.nodeVersion,'24.19.0','NODE_VERSION'); assert(same(p.nodePath,NODE),'NODE_PATH');
  assert.equal(p.nodeSha,NODE_SHA,'NODE_RAW_SHA'); assert.equal(p.configSha,CONFIG_SHA,'ORIGINAL_CONFIG_RAW_SHA');
  assert(same(p.sourceRoot,SOURCE),'FIXED_SOURCE_ROOT'); assert(same(p.mainRoot,MAIN),'FIXED_MAIN_ROOT');
  assert.equal(p.fresh,true,'OUTPUT_OR_RECORD_ALREADY_EXISTS'); return true;
}
export function parseArgs(args) {
  let mode,expectedCommit;
  for(let i=0;i<args.length;i++) {
    const arg=args[i];
    if(arg==='--plan'||arg==='--build') { assert(!mode,'EXACTLY_ONE_MODE');mode=arg.slice(2); }
    else if(arg==='--expected-commit') { assert.equal(expectedCommit,undefined,'DUPLICATE_COMMIT');expectedCommit=args[++i]; }
    else fail(`UNKNOWN_ARGUMENT:${arg}`);
  }
  assert(mode,'EXPLICIT_PLAN_OR_BUILD_REQUIRED');assert.match(expectedCommit??'',/^[a-f0-9]{40}$/,'FULL_EXPECTED_COMMIT_REQUIRED');
  return {mode,expectedCommit};
}
export function isDirectExecution(arg,own,realpath=fs.realpathSync) {
  if(!arg)return false;
  try{return same(realpath(arg),realpath(own));}catch{return false;}
}
export function resolveToolEntries(requireFromSource,requireForEntry=createRequire) {
  const electronVite=requireFromSource.resolve('electron-vite');
  const esbuild=requireForEntry(electronVite).resolve('esbuild');
  return { 'electron-vite':electronVite,vite:requireFromSource.resolve('vite'),'@vitejs/plugin-react':requireFromSource.resolve('@vitejs/plugin-react'),
    typescript:requireFromSource.resolve('typescript'),oxlint:requireFromSource.resolve('oxlint'),esbuild,
    '@esbuild/win32-x64':requireForEntry(esbuild).resolve('@esbuild/win32-x64/esbuild.exe') };
}
export function validateToolVersions(versions) {
  for(const [name,expected] of Object.entries({'electron-vite':'5.0.0',vite:'7.2.6',typescript:'5.9.3',oxlint:'1.76.0','@vitejs/plugin-react':'5.1.1',esbuild:'0.25.12','@esbuild/win32-x64':'0.25.12'}))assert.equal(versions[name],expected,`TOOL_VERSION:${name}`);
  return true;
}
export function validateBinaryPins(evidence) {
  assert(same(evidence.systemRoot,SYSTEM_ROOT),'FIXED_SYSTEM_ROOT');
  for(const [name,expected] of Object.entries(BINARY_PINS)) {
    const actual=evidence[name];assert(actual,`MISSING_TOOL_PIN:${name}`);
    assert(same(actual.path,expected.path),`TOOL_REALPATH:${name}`);
    assert.equal(actual.bytes,expected.bytes,`TOOL_BYTES:${name}`);assert.equal(actual.rawSha256,expected.rawSha256,`TOOL_RAW_SHA:${name}`);
  }
  assert(!evidence.esbuildBinaryOverride||same(evidence.esbuildBinaryOverride,BINARY_PINS.platform.path),'ESBUILD_BINARY_OVERRIDE');
  return true;
}
export function validateInvocation({env,execArgv}) {
  for(const [key,value] of Object.entries(env))if(/^(NODE_OPTIONS|NODE_PATH|NODE_REPL_EXTERNAL_MODULE|NODE_V8_COVERAGE|NODE_COMPILE_CACHE)$/i.test(key))assert.equal(value??'','',`AMBIENT_NODE_ENV_FORBIDDEN:${key}`);
  assert.deepEqual(execArgv,[],'UNEXPECTED_NODE_EXEC_ARGV');return true;
}
function toolMetadata(name,entry) {
  for(let dir=path.dirname(entry);;) {
    const p=path.join(dir,'package.json');
    if(fs.existsSync(p)) {const pkg=JSON.parse(fs.readFileSync(p,'utf8'));if(pkg.name===name)return {name,version:pkg.version,entry,packageJson:p};}
    const parent=path.dirname(dir);assert.notEqual(parent,dir,`TOOL_PACKAGE_METADATA:${name}`);dir=parent;
  }
}
function inputMaps() {
  const names=['index','acceptance','security-acceptance','ipc-acceptance','shell-acceptance','workspace-acceptance','import-acceptance','recovery-acceptance','case-acceptance','case-ipc-acceptance','release-status-acceptance','release-ipc-acceptance','release-sign-recovery-acceptance'];
  const main=Object.fromEntries(names.map(n=>[n,`${SOURCE}/desktop/electron/${n==='index'?'main':n}.ts`]));
  return {main,preload:{index:`${SOURCE}/desktop/electron/preload.ts`,'ipc-acceptance':`${SOURCE}/desktop/electron/ipc-acceptance-preload.ts`,'security-acceptance':`${SOURCE}/desktop/electron/security-acceptance-preload.ts`},
    renderer:{index:`${SOURCE}/desktop/renderer/index.html`,'error-boundary-acceptance':`${SOURCE}/desktop/renderer/error-boundary-acceptance.html`}};
}
function assertInputMaps(config) {
  assert.deepEqual(Object.keys(config).sort(),[...TARGETS].sort(),'EXACT_THREE_TARGETS');
  for(const [target,map] of Object.entries(inputMaps())) {
    const actual=config[target]?.build?.rollupOptions?.input;
    assert(actual && !Array.isArray(actual) && typeof actual==='object',`INPUT_MAP:${target}`);
    assert.deepEqual(Object.keys(actual).sort(),Object.keys(map).sort(),`INPUT_NAMES:${target}`);
    for(const [name,p] of Object.entries(map)) assert(same(actual[name],p),`INPUT_PATH:${target}:${name}`);
    assert.equal(config[target].configFile,false,`CONFIG_RELOAD_FORBIDDEN:${target}`);
  }
  assert(same(config.renderer.root,`${SOURCE}/desktop/renderer`),'ORIGINAL_RENDERER_ROOT');
  assert.deepEqual(config.preload.build.externalizeDeps,{exclude:['zod']},'PRELOAD_ZOD_POLICY');
  assert.deepEqual(config.preload.build.rollupOptions.output,{format:'cjs',entryFileNames:'[name].js'},'PRELOAD_OUTPUT_POLICY');
}
export function assertResolvedPaths(target,config,paths) {
  exactPaths(paths);
  assert(TARGETS.includes(target),'UNKNOWN_TARGET');
  assert(same(config.build?.outDir,paths[target]),`RESOLVED_OUTDIR:${target}`);
  assert(same(config.cacheDir,paths[`cache${target[0].toUpperCase()}${target.slice(1)}`]),`RESOLVED_CACHE:${target}`);
  assert.equal(config.build.watch,null,`WATCH_FORBIDDEN:${target}`);
  assert.equal(config.configFile,undefined,`CONFIG_RELOAD_FORBIDDEN:${target}`);
  assert.equal(config.inlineConfig?.configFile,false,`CONFIG_INLINE_RELOAD_FORBIDDEN:${target}`);
  assert.deepEqual(config.configFileDependencies,[],`CONFIG_FILE_DEPENDENCIES_FORBIDDEN:${target}`);
  const output=config.build.rollupOptions?.output;
  for(const item of (Array.isArray(output)?output:[output]).filter(Boolean)) {
    assert.equal(item.file,undefined,'ROLLUP_OUTPUT_FILE_FORBIDDEN');
    if(item.dir!==undefined) assert(same(item.dir,paths[target]),'ROLLUP_OUTPUT_DIR_ESCAPE');
  }
  return true;
}
export function adaptConfig(original,{paths,builders,onGraph}) {
  exactPaths(paths);assertInputMaps(original);
  for(const name of ['buildSecretPrompt','buildPathBroker','buildSidecarHost','buildMineruHost']) assert.equal(typeof builders[name],'function',`BUILDER:${name}`);
  assert.equal(typeof onGraph,'function','GRAPH_COLLECTOR');
  const plugins=original.main.plugins;
  assert(Array.isArray(plugins),'MAIN_PLUGINS_ARRAY');
  const native=plugins.filter(p=>p?.name==='build-native-path-broker');
  assert.equal(native.length,1,'EXACT_ONE_ORIGINAL_NATIVE_PLUGIN');assert.equal(typeof native[0].buildStart,'function','ORIGINAL_NATIVE_HOOK');
  let nativeCalled=false;
  const replacement={...native[0],buildStart() {
    assert.equal(nativeCalled,false,'NATIVE_HOOK_REPEATED');nativeCalled=true;
    for(const name of ['buildPathBroker','buildSidecarHost','buildMineruHost']) builders[name]({outDir:paths.native});
  }};
  return Object.fromEntries(TARGETS.map(target=> {
    const config=original[target];
    const audit={name:`wb08-candidate-bind-${target}`,enforce:'post',
      configResolved(resolved){assertResolvedPaths(target,resolved,paths);},
      moduleParsed(info){onGraph(target,'parsed',info.id);},
      generateBundle(_options,bundle){for(const member of Object.values(bundle))if(member.type==='chunk')for(const [id,info] of Object.entries(member.modules))if(info.renderedLength>0)onGraph(target,'emitted',id);}};
    return [target,{...config,cacheDir:paths[`cache${target[0].toUpperCase()}${target.slice(1)}`],
      build:{...config.build,outDir:paths[target],watch:null},
      plugins:[...(target==='main'?plugins.map(p=>p===native[0]?replacement:p):(config.plugins??[])),audit]}];
  }));
}
export async function buildInOrder(config,{builders,paths,build}) {
  exactPaths(paths);
  builders.buildSecretPrompt({outDir:paths.native});
  for(const target of TARGETS) await build(config[target]);
}
export function assertMember(relative,meta) {
  assert.equal(typeof relative,'string','MEMBER_STRING');
  assert(relative.length>0&&!relative.includes('\\')&&!/[:\0<>"|?*]/.test(relative),'MEMBER_CHARACTERS');
  const parts=relative.split('/');assert(parts.every(p=>p&&p!=='.'&&p!=='..'),'MEMBER_TRAVERSAL');
  assert(['main','preload','renderer','native'].includes(parts[0])&&parts.length>=2,'MEMBER_ROOT');
  if(parts[0]==='native') assert(parts.length===2&&NATIVE.includes(parts[1]),'UNEXPECTED_NATIVE_MEMBER');
  assert.equal(meta.isFile,true,'MEMBER_FILE');assert.equal(meta.isSymbolicLink,false,'MEMBER_LINK');assert.equal(meta.nlink,1,'MEMBER_SHARED');return true;
}
export function assertSupervisorGraph(graph) {
  const target=`${SOURCE}/desktop/electron/sidecar/supervisor.ts`;
  for(const stage of ['parsed','emitted']) assert(graph[stage]?.some(id=>same(id,target)),`SUPERVISOR_NOT_${stage.toUpperCase()}`);
  return true;
}

function plainAncestors(p) {
  let at=path.parse(path.resolve(p)).root;
  for(const part of path.relative(at,path.resolve(p)).split(path.sep).filter(Boolean)) {
    at=path.join(at,part);if(!fs.existsSync(at))break;
    const stat=fs.lstatSync(at);assert(!stat.isSymbolicLink(),`REPARSE_OR_LINK:${at}`);
  }
}
function pin(p) { const b=fs.readFileSync(p);return {path:p,bytes:b.length,rawSha256:sha(b)}; }
function sourcePins() {
  return git(['ls-files','-z','--',...SCOPE]).split('\0').filter(Boolean).sort().map(relative=> {
    const p=path.join(SOURCE,relative);plainAncestors(p);const st=fs.lstatSync(p);assert(st.isFile()&&st.nlink===1,`SOURCE_FILE_SHARED:${relative}`);
    const raw=pin(p);return {relative,bytes:raw.bytes,rawSha256:raw.rawSha256};
  });
}
function safeEnv() {
  const env={...process.env};for(const key of Object.keys(env))if(/^(GIT_|NODE_)/i.test(key))delete env[key];return env;
}
function git(args) {
  const result=spawnSync(GIT,['-c','maintenance.auto=false','-c','gc.auto=0','-C',SOURCE,'--no-optional-locks',...args],{env:safeEnv(),windowsHide:true,encoding:'utf8',maxBuffer:32*1024*1024});
  if(result.error||result.status!==0)throw Error(`READ_ONLY_GIT_FAILED:${args[0]}:${result.error?.message??result.stderr}`);
  return result.stdout;
}
function inspect(expectedCommit) {
  validateInvocation({env:process.env,execArgv:process.execArgv});
  const paths=fixedPaths();
  for(const p of [MAIN,SOURCE,paths.task])plainAncestors(p);
  assert(same(fs.realpathSync(MAIN),MAIN),'MAIN_REALPATH');assert(same(fs.realpathSync(SOURCE),SOURCE),'SOURCE_REALPATH');
  const dependencyRoot=fs.realpathSync(path.join(SOURCE,'node_modules'));
  assert(same(dependencyRoot,path.join(MAIN,'node_modules')),'EXACT_EXISTING_SHARED_DEPENDENCY_ROOT');
  const evidence={expectedCommit,head:git(['rev-parse','HEAD']).trim(),trackedDirty:git(['diff','--name-only','HEAD','--',...SCOPE]),
    stagedDirty:git(['diff','--cached','--name-only','--',...SCOPE]),untracked:git(['ls-files','--others','--exclude-standard','--',...SCOPE]),
    configSha:pin(path.join(SOURCE,'desktop/electron.vite.config.ts')).rawSha256,nodeVersion:process.versions.node,nodePath:fs.realpathSync(process.execPath),nodeSha:pin(process.execPath).rawSha256,
    sourceRoot:SOURCE,mainRoot:MAIN,fresh:[paths.candidate,paths.record,paths.cache,paths.temp].every(p=>!fs.existsSync(p))};
  validatePolicy(evidence);
  const entries=resolveToolEntries(createRequire(path.join(SOURCE,'package.json')));
  const packages=Object.entries(entries).map(([name,entry])=>toolMetadata(name,entry));
  const versions=Object.fromEntries(packages.map(p=>[p.name,p.version]));validateToolVersions(versions);
  const binaryPins={systemRoot:process.env.SystemRoot,esbuildBinaryOverride:process.env.ESBUILD_BINARY_PATH,
    csc:pin(fs.realpathSync(BINARY_PINS.csc.path)),esbuild:pin(fs.realpathSync(entries.esbuild)),platform:pin(fs.realpathSync(entries['@esbuild/win32-x64']))};
  validateBinaryPins(binaryPins);
  const electronViteEntry=entries['electron-vite'],viteEntry=entries.vite;
  const toolFiles=[ownFile,NODE,GIT,path.join(SOURCE,'desktop/electron.vite.config.ts'),...['build-path-broker.mjs','build-sidecar-host.mjs','build-mineru-host.mjs','build-secret-prompt.mjs','pin-pe-volatile.mjs'].map(n=>path.join(SOURCE,'tools/windows',n)),
    ...['PathBroker.cs','GenerationLeases.cs','PublicationGeneration.cs','SidecarHost.cs','SecretPrompt.cs'].map(n=>path.join(SOURCE,'desktop/native',n)),
    BINARY_PINS.csc.path,...Object.values(entries),...packages.map(p=>p.packageJson),
    ...['lib-q6ns0vZr.js','lib-BkLsMF4i.js'].map(n=>path.join(path.dirname(electronViteEntry),'chunks',n)),path.join(path.dirname(viteEntry),'chunks/config.js')];
  const toolPins=toolFiles.map(pin);
  return {paths,evidence,dependencyRoot,toolchain:{entries,packages,versions,binaryPins},toolPins};
}
const json=(p,value)=>fs.writeFileSync(p,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
function memberPins(root) {
  const out=[];
  function walk(dir) { for(const x of fs.readdirSync(dir,{withFileTypes:true})) {
    const p=path.join(dir,x.name),relative=path.relative(root,p).replaceAll(path.sep,'/'),st=fs.lstatSync(p);
    assert(!st.isSymbolicLink(),`OUTPUT_LINK:${relative}`);
    if(st.isDirectory())walk(p);else{assertMember(relative,{isFile:st.isFile(),isSymbolicLink:st.isSymbolicLink(),nlink:st.nlink});const raw=pin(p);out.push({relative,bytes:raw.bytes,rawSha256:raw.rawSha256});}
  }}walk(root);return out.sort((a,b)=>a.relative.localeCompare(b.relative));
}
function requireExpectedMembers(members) {
  const names=new Set(members.map(m=>m.relative));
  for(const target of TARGETS)for(const name of Object.keys(inputMaps()[target]))assert(names.has(`${target}/${name}.${target==='renderer'?'html':'js'}`),`MISSING_ENTRY:${target}:${name}`);
  for(const name of NATIVE)assert(names.has(`native/${name}`),`MISSING_NATIVE:${name}`);
}
function serializeConfig(config) {
  return Object.fromEntries(TARGETS.map(target=>[target,{root:config[target].root??null,outDir:config[target].build.outDir,cacheDir:config[target].cacheDir,
    inputs:config[target].build.rollupOptions.input,output:config[target].build.rollupOptions.output??null,externalizeDeps:config[target].build.externalizeDeps??null,
    pluginNames:config[target].plugins.map(p=>p?.name??null),watch:config[target].build.watch}]));
}
export async function main(args=process.argv.slice(2)) {
  const options=parseArgs(args),preflight=inspect(options.expectedCommit);
  if(options.mode==='plan') { console.log(JSON.stringify({status:'READ_ONLY_PLAN_READY',...preflight}));return; }
  const {paths}=preflight;
  fs.mkdirSync(paths.task,{recursive:true});fs.mkdirSync(paths.record);
  try {
    json(path.join(paths.record,'preflight.json'),preflight);
    const before=sourcePins();json(path.join(paths.record,'source-before.json'),before);
    const electronViteEntry=preflight.toolchain.entries['electron-vite'],viteEntry=preflight.toolchain.entries.vite;
    const tools=preflight.toolPins,toolFiles=tools.map(p=>p.path);json(path.join(paths.record,'tools-before.json'),tools);
    for(const dir of [paths.candidate,paths.cache,paths.temp])fs.mkdirSync(dir);
    const previous={cwd:process.cwd(),TEMP:process.env.TEMP,TMP:process.env.TMP,NODE_ENV:process.env.NODE_ENV,NODE_ENV_ELECTRON_VITE:process.env.NODE_ENV_ELECTRON_VITE,
      SystemRoot:process.env.SystemRoot,ESBUILD_BINARY_PATH:process.env.ESBUILD_BINARY_PATH};
    const graph=Object.fromEntries(TARGETS.map(t=>[t,{parsed:new Set(),emitted:new Set()}]));
    try {
      process.chdir(SOURCE);process.env.TEMP=paths.temp;process.env.TMP=paths.temp;process.env.NODE_ENV_ELECTRON_VITE='production';
      process.env.SystemRoot='C:\\Windows';process.env.ESBUILD_BINARY_PATH=BINARY_PINS.platform.path;
      const electronVite=await import(pathToFileURL(electronViteEntry).href),vite=await import(pathToFileURL(viteEntry).href);
      const builders={};for(const [file,name] of [['build-path-broker.mjs','buildPathBroker'],['build-sidecar-host.mjs','buildSidecarHost'],['build-mineru-host.mjs','buildMineruHost'],['build-secret-prompt.mjs','buildSecretPrompt']])builders[name]=(await import(pathToFileURL(path.join(SOURCE,'tools/windows',file)).href))[name];
      const resolved=await electronVite.resolveConfig({configFile:path.join(SOURCE,'desktop/electron.vite.config.ts')},'build','production');
      const config=adaptConfig(resolved.config,{paths,builders,onGraph:(target,stage,id)=>graph[target][stage].add(id)});
      json(path.join(paths.record,'config-binding.json'),{originalConfigRawSha256:CONFIG_SHA,configFile:resolved.configFile,configFileDependencies:resolved.configFileDependencies,targets:serializeConfig(config),
        nativeOrder:['buildSecretPrompt (explicit before main)','buildPathBroker','buildSidecarHost','buildMineruHost'],loaderTemporaryModule:'Official electron-vite loader creates and removes a timestamped module in W2 root; no old out/cache destination is used.'});
      await buildInOrder(config,{builders,paths,build:vite.build});
      const graphRecord=Object.fromEntries(TARGETS.map(t=>[t,Object.fromEntries(['parsed','emitted'].map(s=>[s,[...graph[t][s]].sort()]))]));
      json(path.join(paths.record,'module-graph.json'),graphRecord);assertSupervisorGraph(graphRecord.main);
      const modules=[...new Set(Object.values(graphRecord).flatMap(g=>[...g.parsed,...g.emitted]))].filter(id=>!id.startsWith('\0')&&path.isAbsolute(id)&&fs.existsSync(id)&&fs.statSync(id).isFile()).sort().map(pin);
      json(path.join(paths.record,'module-members.json'),modules);
    } finally {
      process.chdir(previous.cwd);for(const key of ['TEMP','TMP','NODE_ENV','NODE_ENV_ELECTRON_VITE','SystemRoot','ESBUILD_BINARY_PATH'])if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];
    }
    const after=sourcePins();json(path.join(paths.record,'source-after.json'),after);assert.deepEqual(after,before,'SOURCE_RAW_CHANGED_DURING_BUILD');
    assert.equal(git(['rev-parse','HEAD']).trim(),options.expectedCommit,'SOURCE_HEAD_CHANGED');
    for(const args of [['diff','--name-only','HEAD','--',...SCOPE],['diff','--cached','--name-only','--',...SCOPE],['ls-files','--others','--exclude-standard','--',...SCOPE]])assert.equal(git(args),'','SOURCE_NOT_CLEAN_AFTER_BUILD');
    const toolsAfter=toolFiles.map(pin);json(path.join(paths.record,'tools-after.json'),toolsAfter);assert.deepEqual(toolsAfter,tools,'TOOLS_RAW_CHANGED_DURING_BUILD');
    const members=memberPins(paths.out);requireExpectedMembers(members);json(path.join(paths.record,'members.json'),members);
    const receipt={schemaVersion:1,status:'CANDIDATE_BUILD_ONLY_NO_G_OR_UI_QUALIFICATION',sourceRoot:SOURCE,sourceCommit:options.expectedCommit,outputRoot:paths.out,recordRoot:paths.record,
      originalConfigRawSha256:CONFIG_SHA,adapter:pin(ownFile),node:pin(NODE),sourceFileCount:before.length,members,
      nativeCompilerOnly:true,nativeProductExecuted:false,appExecuted:false,actualBatchCount:0,GCount:0,fullCount:0,oldReceiptModified:false,
      records:fs.readdirSync(paths.record).filter(n=>n.endsWith('.json')).sort().map(n=>({name:n,...pin(path.join(paths.record,n))}))};
    json(path.join(paths.record,'receipt.json'),receipt);console.log(JSON.stringify({status:receipt.status,recordRoot:paths.record,members:members.length}));
  } catch(error) {
    json(path.join(paths.record,'failure.json'),{status:'FAILED_NO_RETRY',message:error.message,stack:error.stack,GCount:0,appExecuted:false,nativeProductExecuted:false});throw error;
  }
}
if(isDirectExecution(process.argv[1],ownFile))main().catch(error=>{console.error(error.stack??error);process.exitCode=1;});
