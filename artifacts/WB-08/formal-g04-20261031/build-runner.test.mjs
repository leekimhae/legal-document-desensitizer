import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';

let api = {};
try { api = await import('./build-runner.mjs'); }
catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
const call = (name, ...args) => { assert.equal(typeof api[name], 'function', `${name} policy is not implemented`); return api[name](...args); };
const commit = 'a'.repeat(40);
const configSha = '194ccb6daa239a473b205f1a20304dc73abcebcb75a29a9f7fd91ea3e704b49c';
const source = 'E:/CodexData/Projects/WB08G04-20261031';
const main = 'E:/CodexData/Projects/2026案件脱敏软件';
function clean(overrides = {}) { return { expectedCommit: commit, head: commit, trackedDirty: '', stagedDirty: '', untracked: '', configSha, nodeVersion: '24.19.0', nodePath: `${main}/.task-work/RG64-20261024/dependency-repair-20261031-01/toolchain-preparation/toolchain/node/bin/node.exe`, nodeSha: '3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237', sourceRoot: source, mainRoot: main, fresh: true, ...overrides }; }
const map = (names, base) => Object.fromEntries(names.map(name => [name, `${source}/desktop/${base}/${name}.ts`]));
function fixture() {
  const mainNames = ['index','acceptance','security-acceptance','ipc-acceptance','shell-acceptance','workspace-acceptance','import-acceptance','recovery-acceptance','case-acceptance','case-ipc-acceptance','release-status-acceptance','release-ipc-acceptance','release-sign-recovery-acceptance'];
  const mainInput = map(mainNames, 'electron'); mainInput.index = `${source}/desktop/electron/main.ts`;
  return {
    main: { configFile: false, plugins: [{name:'vite:electron-main-config-preset'}, {name:'build-native-path-broker',buildStart(){throw Error('OLD_NATIVE_MUST_NOT_RUN');}}], define: {keep:'value'}, build: {rollupOptions:{input:mainInput}, minify:false} },
    preload: { configFile:false, plugins:[{name:'vite:electron-preload-config-preset'}], build:{externalizeDeps:{exclude:['zod']},rollupOptions:{input:{index:`${source}/desktop/electron/preload.ts`,'ipc-acceptance':`${source}/desktop/electron/ipc-acceptance-preload.ts`,'security-acceptance':`${source}/desktop/electron/security-acceptance-preload.ts`},output:{format:'cjs',entryFileNames:'[name].js'}}} },
    renderer:{configFile:false,root:`${source}/desktop/renderer`,plugins:[{name:'vite:react-babel'}],build:{rollupOptions:{input:{index:`${source}/desktop/renderer/index.html`,'error-boundary-acceptance':`${source}/desktop/renderer/error-boundary-acceptance.html`}}}},
  };
}
function builders(calls) { return Object.fromEntries(['buildSecretPrompt','buildPathBroker','buildSidecarHost','buildMineruHost'].map(name => [name, opts => calls.push({name,...opts})])); }

test('commit/node/config policy accepts only the fixed clean source', () => assert.equal(call('validatePolicy', clean()), true));
test('missing, abbreviated, mismatched expected commit and dirty state fail closed', () => {
  for (const bad of [{expectedCommit:undefined},{expectedCommit:'abc123'},{head:'b'.repeat(40)},{trackedDirty:' M desktop/a.ts'},{stagedDirty:'desktop/a.ts'},{untracked:'tests/new.test.mjs'}]) assert.throws(() => call('validatePolicy',clean(bad)));
});
test('wrong toolchain, source root, raw config hash and occupied target are rejected', () => {
  for (const bad of [{nodeVersion:'24.18.0'},{nodePath:'C:/node.exe'},{nodeSha:'0'.repeat(64)},{sourceRoot:main},{sourceRoot:'E:/CodexData/Home/worktrees/wb08-g04/2026案件脱敏软件'},{sourceRoot:'E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件'},{sourceRoot:'E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件'},{mainRoot:source},{configSha:'0'.repeat(64)},{fresh:false}]) assert.throws(() => call('validatePolicy',clean(bad)));
});
test('CLI is explicit and rejects implicit execution, repeated flags and unexpected arguments', () => {
  assert.deepEqual(call('parseArgs',['--plan','--expected-commit',commit]),{mode:'plan',expectedCommit:commit});
  assert.deepEqual(call('parseArgs',['--build','--expected-commit',commit]),{mode:'build',expectedCommit:commit});
  for (const args of [[],['--build'],['--build','--plan','--expected-commit',commit],['--plan','--expected-commit',commit,'--expected-commit',commit],['--plan','--expected-commit','abc'],['--plan','--expected-commit',commit,'--force']]) assert.throws(() => call('parseArgs',args));
});
test('fixed fresh paths are all inside the new main task directory', () => {
  const p = call('fixedPaths');
  assert.equal(p.out.replaceAll('\\','/'),`${main}/.task-work/WB08-G04-BUILD-20261031-01/candidate/out`);
  for (const name of ['main','preload','renderer','native','cacheMain','cachePreload','cacheRenderer','record','temp']) assert.ok(p[name].replaceAll('\\','/').startsWith(`${main}/.task-work/WB08-G04-BUILD-20261031-01/`));
});
test('config adaptation preserves all original entry maps, renderer root and preload policy', () => {
  const original=fixture(), calls=[], p=call('fixedPaths');
  const adapted=call('adaptConfig',original,{paths:p,builders:builders(calls),onGraph(){}});
  for (const target of ['main','preload','renderer']) {
    assert.deepEqual(adapted[target].build.rollupOptions.input,original[target].build.rollupOptions.input);
    assert.equal(adapted[target].build.outDir,p[target]);
    assert.equal(adapted[target].build.watch,null);
    assert.equal(adapted[target].configFile,false);
    assert.notEqual(adapted[target].cacheDir,undefined);
    assert.equal(original[target].build.outDir,undefined);
  }
  assert.deepEqual(adapted.preload.build.externalizeDeps,{exclude:['zod']});
  assert.deepEqual(adapted.preload.build.rollupOptions.output,{format:'cjs',entryFileNames:'[name].js'});
  assert.equal(adapted.renderer.root,original.renderer.root);
  assert.equal(adapted.main.define,original.main.define);
  assert.deepEqual(calls,[]);
});
test('each original input path and target shape is mandatory before any builder can run', () => {
  const changes=[c=>delete c.preload,c=>c.extra={},c=>delete c.main.build.rollupOptions.input.acceptance,c=>c.main.build.rollupOptions.input.index='E:/other/main.ts',c=>c.renderer.build.rollupOptions.input.extra='E:/extra.html',c=>c.renderer.root='E:/wrong',c=>c.preload.build.externalizeDeps=false,c=>c.preload.build.rollupOptions.output.format='es',c=>c.main.configFile='vite.config.ts'];
  for (const change of changes) { const c=fixture(),calls=[];change(c);assert.throws(()=>call('adaptConfig',c,{paths:call('fixedPaths'),builders:builders(calls),onGraph(){}}));assert.deepEqual(calls,[]); }
});
test('missing, duplicate or non-callable original native hook is rejected', () => {
  for (const change of [c=>c.main.plugins.pop(),c=>c.main.plugins.push(c.main.plugins.at(-1)),c=>c.main.plugins.at(-1).buildStart=null]) {
    const c=fixture();change(c);assert.throws(()=>call('adaptConfig',c,{paths:call('fixedPaths'),builders:builders([]),onGraph(){}}));
  }
});
test('native replacement calls exactly the original three builders with the new explicit directory', async () => {
  const calls=[],p=call('fixedPaths'),c=call('adaptConfig',fixture(),{paths:p,builders:builders(calls),onGraph(){}});
  await c.main.plugins.find(x=>x.name==='build-native-path-broker').buildStart();
  assert.deepEqual(calls,['buildPathBroker','buildSidecarHost','buildMineruHost'].map(name=>({name,outDir:p.native})));
});
test('native hook may execute only once; repeated invocation cannot rebuild or overwrite', async () => {
  const calls=[],c=call('adaptConfig',fixture(),{paths:call('fixedPaths'),builders:builders(calls),onGraph(){}}),hook=c.main.plugins.find(x=>x.name==='build-native-path-broker').buildStart;
  await hook();await assert.rejects(async()=>hook(),/NATIVE_HOOK_REPEATED/);assert.equal(calls.length,3);
});
test('SecretPrompt is explicit first and official main/preload/renderer order is preserved', async () => {
  const calls=[],p=call('fixedPaths'),b=builders(calls),c=call('adaptConfig',fixture(),{paths:p,builders:b,onGraph(){}});
  await call('buildInOrder',c,{builders:b,paths:p,build:async config=>{const name=['main','preload','renderer'].find(k=>c[k]===config);calls.push({target:name});if(name==='main')await config.plugins.find(x=>x.name==='build-native-path-broker').buildStart();}});
  assert.deepEqual(calls.map(x=>x.name??x.target),['buildSecretPrompt','main','buildPathBroker','buildSidecarHost','buildMineruHost','preload','renderer']);
});
test('build failure stops later targets and never retries', async () => {
  const calls=[],p=call('fixedPaths'),b=builders(calls),c=call('adaptConfig',fixture(),{paths:p,builders:b,onGraph(){}});
  await assert.rejects(()=>call('buildInOrder',c,{builders:b,paths:p,build:async()=>{calls.push({target:'main'});throw Error('FIRST_FAILURE');}}),/FIRST_FAILURE/);
  assert.deepEqual(calls.map(x=>x.name??x.target),['buildSecretPrompt','main']);
});
test('resolved output audit rejects a plugin redirect to old out or old cache', () => {
  const p=call('fixedPaths');
  const provenance={configFile:undefined,inlineConfig:{configFile:false},configFileDependencies:[]};
  assert.equal(call('assertResolvedPaths','main',{...provenance,build:{outDir:p.main,watch:null},cacheDir:p.cacheMain},p),true);
  for (const bad of [{build:{outDir:`${source}/out/main`,watch:null},cacheDir:p.cacheMain},{build:{outDir:p.main,watch:null},cacheDir:`${main}/node_modules/.vite`},{build:{outDir:p.main,watch:{}},cacheDir:p.cacheMain}]) assert.throws(()=>call('assertResolvedPaths','main',{...provenance,...bad},p));
});
test('generated member policy rejects traversal, links, shared files and unexpected output files', () => {
  for (const rel of ['../old.exe','/old.exe','native/evil.exe','main/../../old.js','renderer/a:stream','native/SecretPrompt.exe.bak']) assert.throws(()=>call('assertMember',rel,{isFile:true,isSymbolicLink:false,nlink:1}));
  for (const meta of [{isFile:true,isSymbolicLink:true,nlink:1},{isFile:true,isSymbolicLink:false,nlink:2},{isFile:false,isSymbolicLink:false,nlink:1}]) assert.throws(()=>call('assertMember','main/index.js',meta));
  for (const rel of ['native/SecretPrompt.exe','native/SidecarIntegrity.cs','main/chunks/a.js','preload/index.js','renderer/assets/a.css']) assert.equal(call('assertMember',rel,{isFile:true,isSymbolicLink:false,nlink:1}),true);
});
test('module graph proves the exact supervisor is in emitted main chunks, not only parsed', () => {
  const target=`${source}/desktop/electron/sidecar/supervisor.ts`;
  assert.equal(call('assertSupervisorGraph',{parsed:[target],emitted:[target]}),true);
  for(const g of [{parsed:[target],emitted:[]},{parsed:[],emitted:[target]},{parsed:['E:/other/supervisor.ts'],emitted:['E:/other/supervisor.ts']}])assert.throws(()=>call('assertSupervisorGraph',g));
});
test('transitive esbuild resolves from electron-vite ownership instead of an undeclared top-level dependency', () => {
  const top=[];const req={resolve(name){top.push(name);if(name==='esbuild')throw Error('NOT_A_DIRECT_DEPENDENCY');return `E:/deps/${name}/entry.js`;}};
  const tools=call('resolveToolEntries',req,owner=>({resolve(name){
    if(owner==='E:/deps/electron-vite/entry.js'){assert.equal(name,'esbuild');return 'E:/nested/esbuild/lib/main.js';}
    assert.equal(owner,'E:/nested/esbuild/lib/main.js');assert.equal(name,'@esbuild/win32-x64/esbuild.exe');return 'E:/nested/@esbuild/win32-x64/esbuild.exe';
  }}));
  assert.equal(tools.esbuild,'E:/nested/esbuild/lib/main.js');assert(!top.includes('esbuild'));
  assert.equal(tools['@esbuild/win32-x64'],'E:/nested/@esbuild/win32-x64/esbuild.exe');
});
test('tool versions reject drift before records or builds can be created', () => {
  const versions={'electron-vite':'5.0.0',vite:'7.2.6',typescript:'5.9.3',oxlint:'1.76.0','@vitejs/plugin-react':'5.1.1',esbuild:'0.25.12','@esbuild/win32-x64':'0.25.12'};
  assert.equal(call('validateToolVersions',versions),true);
  for(const name of Object.keys(versions))assert.throws(()=>call('validateToolVersions',{...versions,[name]:'99.0.0'}));
});
test('caller cannot redirect even one fixed output or record path', () => {
  const p=call('fixedPaths');p.native=`${source}/out/native`;
  assert.throws(()=>call('adaptConfig',fixture(),{paths:p,builders:builders([]),onGraph(){}}),/FIXED_OUTPUT_PATHS/);
});
test('graph evidence excludes parsed modules whose entire code was removed from the emitted chunk', () => {
  const seen=[],p=call('fixedPaths'),c=call('adaptConfig',fixture(),{paths:p,builders:builders([]),onGraph:(...entry)=>seen.push(entry)});
  const audit=c.main.plugins.find(p=>p.name==='wb08-candidate-bind-main');
  audit.generateBundle({}, {'a.js':{type:'chunk',modules:{'E:/removed.ts':{renderedLength:0},'E:/used.ts':{renderedLength:42}}}});
  assert.deepEqual(seen,[['main','emitted','E:/used.ts']]);
});
test('locked main build-donor tools resolve without candidate admission or execution', () => {
  const req=createRequire(`${main}/package.json`),entries=call('resolveToolEntries',req);
  for(const name of ['electron-vite','vite','@vitejs/plugin-react','typescript','oxlint','esbuild','@esbuild/win32-x64'])assert(fs.statSync(entries[name]).isFile(),`${name} entry exists`);
  assert.equal(JSON.parse(fs.readFileSync(req.resolve('electron-vite/package.json'),'utf8')).version,'5.0.0');
  assert.equal(JSON.parse(fs.readFileSync(req.resolve('vite/package.json'),'utf8')).version,'7.2.6');
});
test('import guard treats missing or unrelated caller paths as inert instead of starting a build', () => {
  const resolver=p=>{if(p==='missing')throw Error('ENOENT');return p;};
  assert.equal(call('isDirectExecution',undefined,'E:/runner.mjs',resolver),false);
  assert.equal(call('isDirectExecution','missing','E:/runner.mjs',resolver),false);
  assert.equal(call('isDirectExecution','E:/other.mjs','E:/runner.mjs',resolver),false);
  assert.equal(call('isDirectExecution','E:/runner.mjs','E:/runner.mjs',resolver),true);
});
function binaryFixture() {
  return {systemRoot:'C:/Windows',esbuildBinaryOverride:undefined,
    csc:{path:'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe',bytes:2569832,rawSha256:'46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00'},
    esbuild:{path:`${main}/node_modules/.pnpm/esbuild@0.25.12/node_modules/esbuild/lib/main.js`,bytes:88706,rawSha256:'0d1241812c443111d39475dfc66836003e9ef8b87e54d990dd67df29d20010e1'},
    platform:{path:`${main}/node_modules/.pnpm/@esbuild+win32-x64@0.25.12/node_modules/@esbuild/win32-x64/esbuild.exe`,bytes:10617344,rawSha256:'cae1bbc86f4df800b01d99e28aea0a154b02243de6797e98f48a9b88a64a7be0'}};
}
test('only exact Windows CSC and locked esbuild entry/platform raw pins are accepted',()=>assert.equal(call('validateBinaryPins',binaryFixture()),true));
test('SystemRoot and esbuild executable override cannot redirect a verified tool',()=>{
  for(const change of [p=>p.systemRoot='E:/Windows',p=>p.systemRoot=undefined,p=>p.esbuildBinaryOverride='E:/other/esbuild.exe']){const p=binaryFixture();change(p);assert.throws(()=>call('validateBinaryPins',p));}
  const p=binaryFixture();p.esbuildBinaryOverride=p.platform.path;assert.equal(call('validateBinaryPins',p),true);
});
test('compiler and esbuild path, byte size or SHA drift each fail closed',()=>{
  for(const name of ['csc','esbuild','platform'])for(const [key,value] of [['path','E:/replaced.exe'],['bytes',1],['rawSha256','0'.repeat(64)]]){const p=binaryFixture();p[name][key]=value;assert.throws(()=>call('validateBinaryPins',p));}
});
test('clean fixed-Node invocation has no ambient options, loaders, module paths or external caches',()=>assert.equal(call('validateInvocation',{env:{},execArgv:[]}),true));
test('ambient Node preload/import/loader and cache settings prevent any build admission',()=>{
  for(const key of ['NODE_OPTIONS','NODE_PATH','NODE_REPL_EXTERNAL_MODULE','NODE_V8_COVERAGE','NODE_COMPILE_CACHE'])assert.throws(()=>call('validateInvocation',{env:{[key]:'anything'},execArgv:[]}));
  for(const execArgv of [['--import','E:/hook.mjs'],['--loader','E:/hook.mjs'],['--require','E:/hook.cjs'],['-r','E:/hook.cjs'],['--eval','code'],['--import=E:/hook.mjs']])assert.throws(()=>call('validateInvocation',{env:{},execArgv}));
});
test('current CSC and esbuild files match the frozen real-path byte pins without executing them',()=>{
  const evidence=binaryFixture();evidence.systemRoot=process.env.SystemRoot;evidence.esbuildBinaryOverride=process.env.ESBUILD_BINARY_PATH;
  for(const name of ['csc','esbuild','platform']){const p=fs.realpathSync(evidence[name].path),bytes=fs.readFileSync(p);evidence[name]={path:p,bytes:bytes.length,rawSha256:createHash('sha256').update(bytes).digest('hex')};}
  assert.equal(call('validateBinaryPins',evidence),true);
});
test('Vite7 resolved no-reload shape requires undefined path, false inline input and empty dependency list for all targets',()=>{
  const p=call('fixedPaths');for(const target of ['main','preload','renderer']){
    const cache=p['cache'+target[0].toUpperCase()+target.slice(1)];
    assert.equal(call('assertResolvedPaths',target,{configFile:undefined,inlineConfig:{configFile:false},configFileDependencies:[],build:{outDir:p[target],watch:null},cacheDir:cache},p),true);
  }
});
test('resolved reload provenance rejects loaded paths, raw false, absent inline evidence or any file dependencies',()=>{
  const p=call('fixedPaths'),base={configFile:undefined,inlineConfig:{configFile:false},configFileDependencies:[],build:{outDir:p.main,watch:null},cacheDir:p.cacheMain};
  for(const change of [{configFile:'E:/loaded/vite.config.ts'},{configFile:false},{configFile:null},{inlineConfig:undefined},{inlineConfig:{}},{inlineConfig:{configFile:undefined}},{inlineConfig:{configFile:true}},{inlineConfig:{configFile:'E:/loaded/vite.config.ts'}},{configFileDependencies:undefined},{configFileDependencies:['E:/loaded/vite.config.ts']}])assert.throws(()=>call('assertResolvedPaths','main',{...base,...change},p));
});
test('raw adapter input still rejects normalized/implicit config-file values before build admission',()=>{
  for(const value of [undefined,null,true,'E:/config.ts']){const c=fixture();c.main.configFile=value;assert.throws(()=>call('adaptConfig',c,{paths:call('fixedPaths'),builders:builders([]),onGraph(){}}),/CONFIG_RELOAD_FORBIDDEN:main/);}
});
test('01 and 02 runner/test/failure bytes remain sealed during this private metadata fix',()=>{
  const pins={'build-runner.mjs':'fb5957131bdf6863be727dd5607b6141b68a828007b1538f36e992645336c4a3','build-runner-02.mjs':'c738705b6399d945ec68aa57af1c969b01991018ec5b288943107ec9ebad74d4','build-runner-02.test.mjs':'4633748755b6913683f2497e9ab8bcda2a42faff37e3e4916e2b89122548382b','actual-build-02.stderr.log':'dbf19904771834aabb68aeb9edcb153bbfdf7931302e55c575c93f276ac04963'};
  for(const [name,pin]of Object.entries(pins))assert.equal(createHash('sha256').update(fs.readFileSync(new URL('../isolation-required-fix-20261031/'+name,import.meta.url))).digest('hex'),pin,name);
});
