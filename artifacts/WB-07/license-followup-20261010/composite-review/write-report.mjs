import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const base=path.resolve('artifacts/WB-07/license-followup-20261010/composite-review');
const load=f=>JSON.parse(fs.readFileSync(path.join(base,f)));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const actual=load('actual-evidence.json'),wheels=load('wheel-comparison.json'),builds=load('build-match-analysis.json').rows;
const verified=[];
for(const e of actual.entries){const b=fs.readFileSync(path.join(base,e.localFile));if(b.length!==e.bytes||sha(b)!==e.sha256)throw new Error('actual evidence changed '+e.localFile);verified.push(e.localFile);}
for(const e of [...load('upstream-evidence.json'),...load('build-source-evidence.json'),...load('setup-source-evidence.json')]){const b=fs.readFileSync(path.join(base,e.localFile));if(b.length!==e.bytes||sha(b)!==e.sha256)throw new Error('source evidence changed '+e.localFile);verified.push(e.localFile);}
for(const w of wheels){const b=fs.readFileSync(path.join(base,w.localFile));if(b.length!==w.bytes||sha(b)!==w.sha256)throw new Error('wheel changed');if(w.entries.some(e=>e.agreesWithActual!==true))throw new Error('wheel scope missing actual match');verified.push(w.localFile);}
for(const b of builds){const data=fs.readFileSync(path.join(base,b.localFile));if(sha(data)!==b.sha256||data.length!==b.bytes)throw new Error('build tar changed');for(const e of b.entries){const d=fs.readFileSync(path.join(base,e.localFile));if(sha(d)!==e.sha256||d.length!==e.bytes)throw new Error('build selected member changed');verified.push(e.localFile);}if(!b.entries.find(e=>e.name==='bin/pdfium.dll')?.agreesWithActual)throw new Error('DLL does not match build');verified.push(b.localFile);}
for(const e of load('header-evidence.json')){const b=fs.readFileSync(path.join(base,e.localFile));if(b.length!==e.bytes||sha(b)!==e.sha256||!e.agrees)throw new Error('source header changed');verified.push(e.localFile);}
const known={
 'abseil.txt':{expression:'Apache-2.0',ownership:'Abseil source/license'},
 'agg23.txt':{reference:'AGG-2.3',ownership:'Anti-Grain Geometry 2.3; full custom permissive text retained',knownIds:[]},
 'fast_float.txt':{expression:'MIT',ownership:'fast_float'},
 'freetype.txt':{expression:'FTL',ownership:'FreeType; binary documentation acknowledgement L116-119'},
 'icu.txt':{reference:'ICU',ownership:'ICU Unicode V3 and complete third-party notice bundle; file-specific historical/data/build-script terms preserved',knownIds:['Unicode-3.0','ICU','BSD-3-Clause','MIT']},
 'lcms.txt':{expression:'MIT',ownership:'Little CMS'},
 'libjpeg_turbo.ijg':{reference:'IJG-README',ownership:'Independent JPEG Group full README/LEGAL ISSUES; binary credit L143-145',knownIds:['IJG']},
 'libjpeg_turbo.md':{reference:'libjpeg-turbo',ownership:'libjpeg-turbo full license discussion and modified BSD text; API-specific IJG/BSD and SIMD Zlib terms preserved',knownIds:['IJG','BSD-3-Clause','Zlib']},
 'libopenjpeg.txt':{expression:'BSD-2-Clause',ownership:'OpenJPEG'},
 'libpng.txt':{reference:'libpng',ownership:'PNG reference license v2 plus complete historical v1 notices',knownIds:['libpng-2.0','libpng-1.6.35']},
 'libtiff.txt':{expression:'libtiff',ownership:'libtiff: Sam Leffler/Silicon Graphics'},
 'llvm-libc.txt':{reference:'LLVM',ownership:'LLVM full Apache v2+LLVM exceptions, third-party qualification and legacy UIUC text retained',knownIds:['Apache-2.0 WITH LLVM-exception','NCSA']},
 'pdfium-binaries.txt':{expression:'MIT',ownership:'Benoit Blanchon PDFium binary builder'},
 'pdfium.txt':{expression:'BSD-3-Clause AND Apache-2.0',ownership:'PDFium original notice contains both full BSD and Apache texts; conservative AND follows upstream REUSE comment, not an OR conclusion'},
 'simdutf.txt':{expression:'MIT',ownership:'simdutf; included in official regular Windows tar even though 5.10.1 files it under v8_xfa/'},
 'zlib.txt':{expression:'Zlib',ownership:'zlib'},
};
const refs=[];
const pypdf=actual.components.filter(c=>c.name==='pypdfium2').map(c=>{
 const b=builds.find(b=>b.version===c.version),w=wheels.find(w=>w.version===c.version);
 const buildText=b.entries.filter(e=>e.name==='LICENSE'||e.name.startsWith('licenses/'));
 const texts=c.licenseTexts.map(t=>{
   const basename=t.path.split('/').pop(),a=actual.entries.find(a=>a.archiveMember.endsWith('/'+t.path));
   const matched=buildText.find(e=>(e.name==='LICENSE'?'pdfium-binaries.txt':e.name.split('/').pop())===basename);
   const self=t.path.includes('/LICENSES/');
   const information=self?{expression:basename.replace('.txt',''),ownership:basename==='CC-BY-4.0.txt'?'pypdfium documentation/examples, including bundled METADATA description':'pypdfium own dual-license source; these two originals support Apache-2.0 OR BSD-3-Clause'}:matched?known[basename]:{ownership:'cross-platform/feature notice shipped by broad upstream glob; absent from matched regular Windows build notice manifest'};
   return {...t,actualLocalFile:a.localFile,sourceWheelUrl:w.sourceUrl,sourceWheelMember:t.path.split(`/pypdfium2-${c.version}.dist-info/`)[1]?`pypdfium2-${c.version}.dist-info/`+t.path.split(`/pypdfium2-${c.version}.dist-info/`)[1]:null,applicability:self?'self-original':matched?'declared-by-matched-Windows-build':'not-declared-by-matched-Windows-build',...information,buildOriginal:matched?{sourceUrl:b.sourceUrl,tarMember:matched.name,localFile:matched.localFile,bytes:matched.bytes,sha256:matched.sha256,rawAgrees:matched.agreesWithActual,newlineNormalizedAgrees:matched.newlineNormalizedAgreement}:null};
 });
 const buildLedger=buildText.map(t=>{
   const key=t.name==='LICENSE'?'pdfium-binaries.txt':t.name.split('/').pop(),k=known[key];
   const licenseRef=k.reference?`LicenseRef-WB07-${k.reference}-${b.build}`:null;
   if(licenseRef)refs.push({licenseRef,component:c.id,scope:k.ownership,originalPath:t.localFile,bytes:t.bytes,sha256:t.sha256,sourceUrl:b.sourceUrl,tarMember:t.name,knownIds:k.knownIds,interpretation:'Full original is authoritative; identifiers are descriptive, not a declaration that every named sub-file is compiled into the DLL.'});
   return {...t,...k,licenseRef,expression:k.expression??licenseRef};
 });
 const ids=[...new Set(buildLedger.map(t=>t.expression))];
 const expression='(Apache-2.0 OR BSD-3-Clause) AND CC-BY-4.0 AND '+ids.map(x=>x.includes(' AND ')?'('+x+')':x).join(' AND ');
 return {id:c.id,version:c.version,pdfiumBuild:b.build,wheel:{url:w.sourceUrl,sha256:w.sha256,bytes:w.bytes},binary:{...b.entries.find(e=>e.name==='bin/pdfium.dll')},target:'Windows x64, pdf_enable_v8=false, pdf_enable_xfa=false',actualTextCount:texts.length,buildNoticeCount:buildLedger.length,actualWindowsNoticeCount:texts.filter(t=>t.applicability!=='not-declared-by-matched-Windows-build').length,nonWindowsNoticeCount:texts.filter(t=>t.applicability==='not-declared-by-matched-Windows-build').length,noticeInventoryExact:c.version==='5.13.0',originalCompletenessClosed:c.version==='5.13.0',standardOnlyExpressionClosed:false,licenseGateStatus:'unknown-blocked',distributionAllowed:false,recordingExpressionWithDefinedRefs:expression,recordingExpressionPurpose:'Evidence inventory only; LicenseRef never clears the distribution gate',expressionScope:c.version==='5.13.0'?'Current archive notice inventory, represented without dropping complex original terms':'Matched official Windows build notice inventory, conditional on supplementing originals into a future candidate; current frozen archive not closed',texts,buildLedger,remaining:[...(c.version==='5.10.1'?['Actual wheel snapshot lacks newer same-DLL ICU notice sections and exact current copyrights/versions; preserve originals and add full official chromium/7891 notice evidence before original-completeness gate can close.']:[]),'ICU source/data/build-script inner mapping and LLVM legacy applicability are not proven per object; full notice LicenseRefs preserve these terms instead of inferring every inner license applies to binary code.','FreeType and IJG binary documentation credits must be checked in final NOTICE; this review does not mark that publishing gate passed.','No conclusion that libgcc/GPL is linked merely because musl or ICU build-script texts are present.']};
});
const report={schemaVersion:1,task:'WB-07',generatedAt:new Date().toISOString(),reviewScope:'Read-only official originals, exact-version wheels, matching Windows PDFium build archives and selected current fullzip members; no installation/execution of fetched contents',archive:actual.archive,pypdfium2:pypdf,licenseReferences:refs,sympy:{report:'sympy/sympy-composite-license-report.json',expression:'BSD-3-Clause AND MIT',standardExpressionClosed:true,limitation:'Diofant patch-by-file map is not claimed; aggregate remains BSD-3-Clause AND MIT because Diofant uses same BSD-3-Clause original'},verification:{status:'passed-scoped-evidence-integrity',verifiedFiles:verified.length,wheelActualScopeMembers:wheels.reduce((n,w)=>n+w.entries.length,0),matchingDlls:2},limitations:['LicenseRef expression records exact full originals and applicability scope; it is not a legal opinion or a statement that binary distribution obligations have all been satisfied.','No frozen product source, contract or accepted ZIP was changed; no acceptance run, Git commit or push.'],distributionAllowed:false,formalAcceptance:false,productionReady:false,closed:false};
fs.writeFileSync(path.join(base,'composite-license-review.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.verification.status,verifiedFiles:verified.length,matchingDlls:2,wheelActualScopeMembers:report.verification.wheelActualScopeMembers,pypdfium2:pypdf.map(p=>({version:p.version,build:p.pdfiumBuild,actualTextCount:p.actualTextCount,nonWindowsNoticeCount:p.nonWindowsNoticeCount,originalCompletenessClosed:p.originalCompletenessClosed})),sympy:report.sympy.expression,distributionAllowed:false},null,2));
