import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {analyseArchive,buildLicenseIndex,buildManifest,buildNotice} from '../../tools/release/build-release-manifest.mjs';
import {ARCHIVE_ROOT} from '../../tools/portable/profile.mjs';
import {digestHex,measureBuffer,writeArchive} from '../../tools/portable/zip-write.mjs';
import {TASK_BOOK,taskBookRow} from '../../tools/release/manifest.mjs';

const declaration=JSON.parse(readFileSync(new URL('../../references/mineru/supplemental-licenses.json',import.meta.url)));
const taskRow=taskBookRow(readFileSync(TASK_BOOK,'utf8'));
const original=name=>{const rows=declaration.filter(r=>r.package===name&&/\/LICEN[CS]E(?:\.[^/]+)?$/i.test(r.path));const row=rows.find(r=>r.path.endsWith('/LICENCE.rst'))??rows[0];return {...row,text:readFileSync(new URL('../../references/mineru/'+row.path,import.meta.url),'utf8')};};
async function fixture(t,options={}){
  const base=original(options.package??'loguru'),name=options.name??base.package,version=options.version??base.version;
  const text=options.text??base.text,path=options.path??base.path;
  const rows=options.rows??[{...base,path,sha256:digestHex(Buffer.from(text)),...options.declaration}];
  const files={'package.json':JSON.stringify({name:'legal-document-desensitizer',version:'0.1.0',main:'out/main/index.js'}),
    '便携清单.json':JSON.stringify({appVersion:'0.1.0',runtime:{electron:'44.1.1',python:'3.12.10'},entries:[],declaredEntries:0,declaredBytes:0,selfDigestExcluded:true}),
    '使用说明.txt':'fixture',
    [`.runtime/mineru-3.4.5-cpu/${name.replaceAll('-','_')}-${version}.dist-info/METADATA`]:`Metadata-Version: 2.1\nName: ${name}\nVersion: ${version}\n\n`,
    'references/mineru/supplemental-licenses.json':JSON.stringify(rows.map(({text,...r})=>r))};
  if(options.includeText!==false)files['references/mineru/'+path]=text;
  Object.assign(files,options.extraFiles??{});
  const folder=await mkdtemp(join(tmpdir(),'wb07-release-supplementary-'));t.after(()=>rm(folder,{recursive:true,force:true}));
  const archive=join(folder,'fixture.zip');await writeArchive(archive,Object.entries(files).map(([p,value])=>({name:ARCHIVE_ROOT+'/'+p,...measureBuffer(Buffer.from(value),'deflate')})));
  const analysis=analyseArchive('full',archive),component=analysis.components.find(c=>c.name===name&&c.version===version);
  assert.ok(component,'fixture distribution was discovered');return {analysis,component};
}
for(const [name,expected]of [['loguru','MIT'],['tokenizers','Apache-2.0']])test(`${name} same-version verified upstream original determines the delivered license`,async t=>{
  const {analysis,component}=await fixture(t,{package:name});assert.equal(component.license,expected);
  assert.equal(component.supplementary.length,1);const text=component.supplementary[0];assert.equal(text.agrees,true);assert.equal(text.package,name);assert.equal(text.version,component.version);
  assert.equal(text.sha256,text.declaredSha256);assert.equal(text.usableAsLicenseText,true);assert.equal(text.license,expected);
  const {index,carried}=buildLicenseIndex(analysis),notice=buildNotice(analysis,carried);
  const indexed=index.inArchive.find(r=>r.componentId===component.id&&r.path===text.path);assert.ok(indexed);assert.equal(indexed.supplementary,true);assert.equal(indexed.detected,expected);
  const manifest=buildManifest(analysis,{notice,licenseIndex:index,indexBytes:{bytes:0,sha256:'0'.repeat(64)},noticeBytes:{bytes:0,sha256:'0'.repeat(64)},carried,taskRow});
  assert.ok(!manifest.licenseSummary.withoutSpdxId.includes(component.id));assert.ok(!manifest.licenseSummary.withoutAnyLicenseEvidence.includes(component.id));
});
for(const [name,patch]of [
  ['different version',{declaration:{version:'0.7.2'}}],['different package',{declaration:{package:'tokenizers'}}],
  ['wrong digest',{declaration:{sha256:'0'.repeat(64)}}],['missing original',{includeText:false}],
  ['missing source URL',{declaration:{sourceUrl:null}}],['README instead of original',{path:'licenses/loguru/UPSTREAM-README.rst'}],
  ['generic copyright placeholders',{text:'Copyright (c) <year> <owner>\n'+original('loguru').text}],
  ['undeclared LICENSE',{rows:[]}],
])test(`supplementary evidence cannot resolve license with ${name}`,async t=>{
  const {component}=await fixture(t,patch);assert.equal(component.license,null);
});
test('normalised distribution spelling still requires the exact declared version',async t=>{
  const {component}=await fixture(t,{package:'et-xmlfile',name:'et_xmlfile'});assert.equal(component.license,'MIT');assert.equal(component.supplementary.length,1);
});
test('conflicting declarations for the same original cannot resolve license',async t=>{
  const base=original('loguru');const row={...base,sha256:digestHex(Buffer.from(base.text))};const {component}=await fixture(t,{rows:[row,{...row,sha256:'0'.repeat(64)}]});assert.equal(component.license,null);
});
test('cobble generic template and README remain evidence of a gap',async t=>{
  const rows=declaration.filter(r=>r.package==='cobble');const template=rows.find(r=>r.path.includes('template'));
  const {analysis,component}=await fixture(t,{name:'cobble',version:'0.1.4',path:template.path,text:readFileSync(new URL('../../references/mineru/'+template.path,import.meta.url),'utf8'),rows:[template]});
  assert.equal(component.license,null);const {index,carried}=buildLicenseIndex(analysis),notice=buildNotice(analysis,carried);
  const manifest=buildManifest(analysis,{notice,licenseIndex:index,indexBytes:{bytes:0,sha256:'0'.repeat(64)},noticeBytes:{bytes:0,sha256:'0'.repeat(64)},carried,taskRow});
  assert.ok(manifest.licenseSummary.withoutSpdxId.includes(component.id));assert.ok(manifest.licenseSummary.withoutAnyLicenseEvidence.includes(component.id));
});

const sympyMain=readFileSync(new URL('../../references/release-licenses/sympy/1.14.0/LICENSE',import.meta.url),'utf8');
const sympyLatex=readFileSync(new URL('../../references/release-licenses/sympy/1.14.0/LICENSE-latex.txt',import.meta.url),'utf8');
async function sympyFixture(t,options={}){
  const version=options.version??'1.14.0',root='.runtime/mineru-3.4.5-cpu',dir=`${root}/sympy-${version}.dist-info`;
  const files={[`${dir}/licenses/LICENSE`]:options.main??sympyMain};
  if(options.includeLatex!==false)files[`${root}/sympy/parsing/latex/LICENSE.txt`]=options.latex??sympyLatex;
  if(options.secondRuntime){const second='.runtime/markitdown-0.1.7';files[`${second}/sympy-${version}.dist-info/METADATA`]=`Name: sympy\nVersion: ${version}\n\n`;files[`${second}/sympy-${version}.dist-info/licenses/LICENSE`]=sympyMain;files[`${second}/sympy/parsing/latex/LICENSE.txt`]=options.secondLatex??sympyLatex;}
  return fixture(t,{name:'sympy',version,rows:[],includeText:false,extraFiles:files});
}
test('SymPy exact original bundle expresses simultaneously shipped BSD and MIT with AND',async t=>{
  const {analysis,component}=await sympyFixture(t,{secondRuntime:true});assert.equal(component.license,'BSD-3-Clause AND MIT');assert.equal(component.licenseReading,'reviewed-composite-originals');
  assert.equal(component.reviewedCompositeLicense.originals.length,4);assert.equal(component.agrees,null,'upstream free-text metadata is not a verified SPDX agreement');
  const {index,carried}=buildLicenseIndex(analysis),notice=buildNotice(analysis,carried);assert.match(notice,/BSD-3-Clause AND MIT/);
  for(const text of component.reviewedCompositeLicense.originals){assert.equal(index.inArchive.find(r=>r.componentId===component.id&&r.path===text.path)?.sha256,text.sha256);}
});
for(const [label,patch]of [
  ['another version',{version:'1.14.1'}],['changed main original',{main:sympyMain+'\n'}],
  ['missing LaTeX original',{includeLatex:false}],['changed LaTeX original',{latex:sympyLatex+'\n'}],
  ['one invalid runtime copy',{secondRuntime:true,secondLatex:sympyLatex+'\n'}],
])test(`SymPy reviewed aggregate is not inherited with ${label}`,async t=>{
  const {component}=await sympyFixture(t,patch);assert.notEqual(component.license,'BSD-3-Clause AND MIT');assert.equal(component.reviewedCompositeLicense??null,null);
});
