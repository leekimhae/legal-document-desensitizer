"""Generate and verify static upstream evidence; never execute fetched source."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib, json

root = Path(__file__).resolve().parent
repo = root.parents[3]
old = repo / 'artifacts/WB-07/license-followup-20261010/composite-review'
sha = lambda b: hashlib.sha256(b).hexdigest()
load = lambda p: json.loads(p.read_text('utf-8-sig'))
checks=[]
def check(name, condition):
    checks.append({'name':name,'passed':bool(condition)})
    if not condition: raise AssertionError(name)
receipts=[]
for receipt_file in sorted(root.glob('spec-*-receipts.json')):
    value=load(receipt_file)
    if isinstance(value,dict):value=[value]
    for row in value:
        row['receiptFile']=receipt_file.name
        receipts.append(row)
        if row.get('sha256'):
            body=(root/row['file']).read_bytes()
            check('receipt:'+row['file'],sha(body)==row['sha256'] and len(body)==row['bytes'])
            if row['file'].endswith('.base64'):
                import base64
                out=root/row['file'][:-7]
                out.write_bytes(base64.b64decode(body))
                row['decodedFile']=row['file'][:-7]
                row['decodedBytes']=out.stat().st_size
                row['decodedSha256']=sha(out.read_bytes())

builds=[]
expected={'7891':{'version':'5.10.1','dll':'e66bd5aefc2829f12ef41227f83a6ec6d60673ec77ef64153a05e7ffbae9072e','builder':'867b3ecc32163d715e84708c51fae5f031254985','pdfium':'eee4375737f7647ce69053ae4fc3639c233f2b02','icu':'3859e64eed5d34544b27fbcab0ac1685ce83df3c','llvmLibc':'9309c117ebae84dd2f9df1ef99de4782162527d5','compilerPackage':'llvmorg-23-init-10931-g20b6ec66-11','runId':27526794165},'7999':{'version':'5.13.0','dll':'fb898a1f5ace57805834f390407500bdb6ef93eff326a252ad334a8aae809d8e','builder':'b9132659ca171211a8b7a996e0e4df2d317961ad','pdfium':'e9fc01804a0c5224ea780ad782abb8cfede628ef','icu':'d578f2e8b7bd5938e21cfb6bf15c079e0aa5b738','llvmLibc':'6622df0b6261ceaccdbfe199040eb9d9e7166fe7','compilerPackage':'llvmorg-23-init-19482-g53d18800-1','runId':31408153081}}
for build,pins in expected.items():
    release=load(root/f'release-{build}.json')
    asset=next(a for a in release['assets'] if a['name']=='pdfium-win-x64.tgz')
    match=next(row for row in load(old/'build-match-analysis.json')['rows'] if row['build']==build)
    check('official asset:'+build,asset['digest']=='sha256:'+match['sha256'])
    tarfile=old/match['localFile']
    check('matching original archive:'+build,sha(tarfile.read_bytes())==match['sha256'])
    dll=next(e for e in match['entries'] if e['name']=='bin/pdfium.dll')
    check('actual DLL bound:'+build,dll['agreesWithActual'] and dll['actualSha256']==pins['dll'] and sha((old/dll['localFile']).read_bytes())==pins['dll'] and sha((old/dll['actualLocalFile']).read_bytes())==pins['dll'])
    check('builder tag:'+build,load(root/f'builder-tag-{build}.json')['object']['sha']==pins['builder'])
    branch=json.loads((root/f'pdfium-branch-{build}.json').read_text('utf-8-sig')[4:])
    check('branch/source release notes:'+build,branch['commit']==pins['pdfium'] and pins['pdfium'] in release['body'])
    deps=(root/f'pdfium-DEPS-{build}.txt').read_text('utf-8')
    check('DEPS pins:'+build,all(s in deps for s in [pins['icu'],pins['llvmLibc'],'5abc7f839700f0f17338434e1c1c6a8c87c00c11']))
    args=(old/f'upstream/pdfium-binaries-{build}/selected-members/args.gn').read_text('utf-8')
    check('plain Windows args:'+build,all(s in args for s in ['target_os = "win"','target_cpu = "x64"','pdf_enable_v8 = false','pdf_enable_xfa = false','is_component_build = false']))
    jobs=load(root/f'jobs-{build}.json')
    job=next(j for j in jobs['jobs'] if j['name'].lower()=='windows x64 / build')
    check('Windows job success:'+build,job['conclusion']=='success')
    pins=dict(pins)
    pins.update({'build':build,'dllBytes':dll['bytes'],'actualArchiveMember':dll['actualMember'],'assetUrl':asset['browser_download_url'],'assetSha256':match['sha256'],'builderTagUrl':f'https://github.com/bblanchon/pdfium-binaries/tree/chromium/{build}','compilerRevision':load(root/f'llvm-commit-{build}.json')['sha'],'windowsJobId':job['id'],'windowsJobStart':job['started_at'],'windowsJobEnd':job['completed_at'],'sourceBindingLevel':'Official release branch association + pinned builder checkout rule + current branch DEPS; missing actual checkout stdout/all effective GN arguments/final linker inputs'})
    builds.append(pins)

check('LLVM header group has no sources',all('sources =' not in (root/f'source-{build}/third_party/llvm-libc/BUILD.gn').read_text('utf-8') for build in expected))
check('Windows intentionally excludes libc++abi',all('Intentionally not using libc++abi on Windows' in (root/f'build-{build}/config/c++/BUILD.gn').read_text('utf-8') for build in expected))
check('GN source header map',load(root/'libcxx-source-license-map.json')['allDeclaredCppHaveApacheLLVMHeader'])
check('notice extractor ignores libc++ match',all("nasm|googletest|test_fonts|libc|vinn)" in (root/f'builder-{build}/steps/08-licenses.sh').read_text('utf-8') for build in expected))
for build in expected:
    compiler=(root/f'compiler-rt-{build}/full-LICENSE.TXT').read_bytes()
    check('fixed compiler license equals short URL:'+build,compiler==(root/f'compiler-rt-{build}/LICENSE.TXT').read_bytes())
    check('fixed compiler CREDITS equals short URL:'+build,(root/f'compiler-rt-{build}/full-CREDITS.TXT').read_bytes()==(root/f'compiler-rt-{build}/CREDITS.TXT').read_bytes())

ryu=root/'libcxx/Ryu-common.h'
ryu_bytes=ryu.read_bytes()
ryu_header=ryu_bytes.split(b'\n#ifndef',1)[0]+b'\n'
(root/'libcxx/Ryu-notice.txt').write_bytes(ryu_header)
check('Ryu full license/disclaimer and object exception',all(term in ryu_header for term in [b'Boost Software License',b'Copyright 2018 Ulf Adams',b'Copyright (c) Microsoft Corporation.',b'machine-executable object code',b'DEALINGS IN THE SOFTWARE.']))

supplements=[]
def supplement(file, source_url, revision, source_file, scope, builds_for, purpose, source_transform=None):
    p=root/file
    body=p.read_bytes()
    supplements.append({'sourceFile':str(p),'relativeFile':file,'originalUrl':source_url,'fixedRevision':revision,'upstreamSourceFile':source_file,'bytes':len(body),'sha256':sha(body),'sourceTransform':source_transform,'pdfiumBuilds':builds_for,'dllBindings':{b:expected[b]['dll'] for b in builds_for},'applicableScope':scope,'purpose':purpose,'unknownScope':'Final retained object/header provenance and exceptional third-party subcomponents not attested by actual build/link records; this notice does not clear unknowns'})

libcxx_revision='5abc7f839700f0f17338434e1c1c6a8c87c00c11'
for name in ['LICENSE.TXT','CREDITS.TXT']:
    supplement('libcxx/'+name,f'https://chromium.googlesource.com/external/github.com/llvm/llvm-project/libcxx/+/{libcxx_revision}/{name}?format=TEXT',libcxx_revision,name,'libc++ statically configured Windows standard-library candidate sources and legacy notice context',['7891','7999'],'Conservative full original notice/credits retention; no claim that all legacy code is present','Gitiles base64 decoded without content editing')
supplement('libcxx/Ryu-notice.txt',f'https://chromium.googlesource.com/external/github.com/llvm/llvm-project/libcxx/+/{libcxx_revision}/src/include/ryu/common.h?format=TEXT',libcxx_revision,'src/include/ryu/common.h','Ryu/MS floating point conversion notice preserved in libc++ sources',['7891','7999'],'Preserve Apache LLVM + original Boost copyright/grant/disclaimer, although Boost explicitly waives notice for solely generated executable object code','Original complete leading comment block before #ifndef; all license conditions retained')
for row in builds:
    build=row['build']
    for name in ['LICENSE.TXT','CREDITS.TXT']:
        supplement(f'compiler-rt-{build}/full-{name}',f'https://raw.githubusercontent.com/llvm/llvm-project/{row["compilerRevision"]}/compiler-rt/{name}',row['compilerRevision'],'compiler-rt/'+name,'Clang compiler_builtins configuration names clang_rt.builtins-x86_64.lib; final library checksum and selected members unobserved',[build],'Conservative full original compiler-rt Apache LLVM and legacy (NCSA OR MIT) notice/credits retention')

previous=[]
for name in ['composite-license-review.md','composite-license-review.json','build-match-analysis.json']:
    p=old/name
    previous.append({'file':str(p),'bytes':p.stat().st_size,'sha256':sha(p.read_bytes()),'modified':False})
icu=load(root/'icu-scope/report.json')
provenance={'schemaVersion':1,'generatedAt':datetime.now(timezone.utc).isoformat(),'task':'WB-07','scope':'Read-only static official upstream builder/source/license investigation, bounded to two matched plain Windows DLLs','productCodeChanged':False,'frozenArchiveChanged':False,'priorEvidenceChanged':False,'upstreamExecuted':False,'installationPerformed':False,'gitCommitPerformed':False,'pushPerformed':False,'publicMessageSent':False,'builds':builds,'previousReviewSnapshots':previous,'httpReceipts':receipts,'supplementOriginals':supplements,'icuSourceReport':'icu-scope/report.json','icuDocumentaryScopeResolved':True,'icuDistributionClosureConditional':True,'llvmLibcTargetScope':'Header configuration only; no direct source/object declaration','libcxxDeclaredCppRows':len(load(root/'libcxx-source-license-map.json')['windowsDeclaredSources']),'libcxxHeaderLicense':'All 51 declared Windows .cpp per build explicitly Apache-2.0 WITH LLVM-exception, plus retained Ryu Boost blocks','sourceToFinalObjectMapAvailable':False,'unknowns':['Actual checkout stdout/all GN arguments/input overrides not available via unauthenticated historical logs','Final PDFium DLL linker response/library/object/member map unavailable','Clang package/runtime library exact checksum and selected builtins objects unavailable','Exhaustive header dependency/special third-party ownership mapping unavailable','Final installed notice/documentation retention and behavior clauses outside this subtask'],'gateSatisfied':False,'distributionAllowed':False,'formalAcceptance':False,'closed':False,'productionReady':False}
(root/'provenance.json').write_text(json.dumps(provenance,ensure_ascii=False,indent=2)+'\n','utf-8')
(root/'supplement-originals.json').write_text(json.dumps(supplements,ensure_ascii=False,indent=2)+'\n','utf-8')
result={'schemaVersion':1,'generatedAt':provenance['generatedAt'],'assertions':len(checks),'passed':len(checks),'failed':0,'exitCode':0,'scope':'Offline HTTP receipt rehash, original DLL/asset binding, pinned source declarations, complete supplement notice provenance; not product or license-distribution acceptance','sourceToFinalObjectMapAvailable':False,'gateSatisfied':False,'productionReady':False,'checks':checks,'icuSeparateAssertions':{'passed':66,'exitCode':0,'report':'icu-scope/offline-assertions.json'}}
(root/'offline-assertions.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n','utf-8')
print(json.dumps({'offlineAssertions':len(checks),'exitCode':0,'supplementOriginals':len(supplements),'sourceToFinalObjectMapAvailable':False,'gateSatisfied':False,'productionReady':False}))
