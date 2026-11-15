import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BASE,normalizeDelta,applyInventoryDelta,removeNativePlugin,requireChanges,updatePortable,allowedPayload} from './lib.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const a='a'.repeat(64),b='b'.repeat(64);
test('R10 only accepts explicit narrow reviewed desktop source delta',()=>{
 const d=[{path:'desktop/shared/final-text-preview.ts',before:a,after:b}];
 assert.deepEqual(normalizeDelta(d),d);
 for(const path of ['python-core/a.py','out/native/MineruHost.exe','desktop/../../x','desktop\\x','desktop/electron.vite.config.ts'])assert.throws(()=>normalizeDelta([{path,before:a,after:b}]));
 assert.throws(()=>normalizeDelta([]));
 assert.throws(()=>normalizeDelta([...d,...d]));
 assert.throws(()=>normalizeDelta([{...d[0],after:a}]));
});
test('post-R9 source inventory includes only attested generated changes',()=>{
 const before=[{path:'x',bytes:1,sha256:a},{path:'y',bytes:2,sha256:a}];
 const after=applyInventoryDelta(before,[{path:'x',before:before[0],after:{path:'x',bytes:3,sha256:b}}]);
 assert.equal(after[0].sha256,b);assert.equal(after[1].sha256,a);
 assert.throws(()=>applyInventoryDelta(before,[{path:'x',before:{...before[0],sha256:b},after:before[0]}]));
});
test('native plugin is removed while production compiler settings and other plugins stay',()=>{
 const config={plugins:[{name:'keep'},{name:'build-native-path-broker',buildStart(){throw Error('MUST_NOT_RUN');}}],build:{minify:false}};
 removeNativePlugin(config);assert.deepEqual(config.plugins.map(x=>x.name),['keep']);assert.equal(config.build.minify,false);
 assert.throws(()=>removeNativePlugin(config));
});
test('native, Python and preload are forbidden payload paths',()=>{
 for(const p of ['out/main/index.js','out/renderer/index.html','out/renderer/assets/index-x.js','out/renderer/assets/index-x.css'])assert.equal(allowedPayload(p),true,p);
 for(const p of ['out/native/MineruHost.exe','out/preload/index.js','python-core/a.py','out/main/extra.js','out/renderer/../native/x','out/renderer/assets/../../x'])assert.equal(allowedPayload(p),false,p);
});
test('source drift outside reviewed overlay is rejected',()=>{
 const before=[{path:'a',bytes:1,sha256:a}],after=[{path:'a',bytes:2,sha256:b}];
 assert.throws(()=>requireChanges(before,after,[]));assert.equal(requireChanges(before,after,['a'],['a']).length,1);
});
test('manifest replacement preserves old assets and reaches complete byte total',()=>{
 const base={entries:[{path:'out/main/index.js',role:'main',bytes:4,sha256:a},{path:'out/renderer/assets/old.js',role:'renderer',bytes:5,sha256:a}],declaredEntries:3,declaredBytes:0};
 const result=updatePortable(base,[{path:'out/main/index.js',bytes:7,sha256:b},{path:'out/renderer/assets/new.js',bytes:9,sha256:b}]);
 assert.equal(result.manifest.declaredEntries,4);assert.equal(result.manifest.entries.length,3);assert.equal(result.manifest.declaredBytes,21+Buffer.byteLength(result.text));assert.equal(base.entries.length,2);
 assert.equal(result.manifest.entries.find(x=>x.path.endsWith('old.js')).sha256,a);
});
test('R9 deployed manifest is the sole base',()=>{
 assert.equal(BASE.manifest,'93fe50d480b0d62ba7fc3592b21d32032e513182b6c4bf41c45365e4a7493ffa');
 assert.equal(BASE.MineruHost,'33cd86b4c3ab71c74d2486374ef6118bc9a7fa6ca456b45ba0ded3022bd7815b');
 assert.equal(BASE.SidecarHost,'d2a9f14ab97f4ff56c24023d13f5f92d619bf085cf9c9c479a1c8f6382a670df');
});
test('deployment is restricted to R10, backs up outside install and checks preserved identities',()=>{
 const text=readFileSync(join(here,'apply-repair.ps1'),'utf8');
 for(const s of ['ONLY_NEW_R10_INSTALL_ALLOWED','WB08-R4-10-overlap-diagnostic','EXPECTED_70_SOURCE_PINS','EVIDENCE_MUST_BE_OUTSIDE_INSTALL','PRESERVED_NATIVE_CHANGED','POST_COPY_SOURCE_PIN_COUNT','UNRELATED_MANIFEST_ENTRY_CHANGED','PRELOAD_CHANGED','NEW_INSTALL_HAS_RUNNING_PROCESS'])assert.ok(text.includes(s),s);
 assert.ok(!text.includes('WB08-R4-09-three-file-overlay'));
 assert.ok(text.indexOf('PAYLOAD_SHA256')<text.indexOf('# All identities'));
});
test('build runs neither native nor preload builds and accepts optional renderer build',()=>{
 const text=readFileSync(join(here,'build.mjs'),'utf8');
 assert.ok(text.includes('removeNativePlugin(config.main)'));
 assert.ok(!text.includes('build(config.preload)'));
 assert.ok(text.includes('freeze.buildTargets.includes(\'renderer\')'));
 assert.ok(text.includes('requireChanges(freeze.inputs,after,[])'));
});
