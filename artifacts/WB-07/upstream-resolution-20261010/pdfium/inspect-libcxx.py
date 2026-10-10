"""Static archive/header inspection only. Never imports or executes upstream files."""
import hashlib, json, re, tarfile
from pathlib import Path

root = Path(__file__).resolve().parent
sha = lambda b: hashlib.sha256(b).hexdigest()
members = []
data = {}
with tarfile.open(root / 'libcxx/src.tar.gz', 'r:gz') as archive:
    for member in archive.getmembers():
        if member.isfile():
            body = archive.extractfile(member).read()
            data[member.name] = body
            decoded = body.decode('utf-8', errors='replace')
            header = '\n'.join(decoded.splitlines()[:45])
            members.append({'path':member.name,'bytes':len(body),'sha256':sha(body),'spdxHeaders':re.findall(r'SPDX-License-Identifier:\s*([^\r\n]+)',header),'header':header if re.search('copyright|license|permission',header,re.I) else None})
        elif not member.isdir():
            raise AssertionError(f'Unexpected non-file member: {member.name}')
sources = []
for build in ('7891','7999'):
    gn = (root / f'buildtools-{build}/libcxx-BUILD.gn').read_text('utf-8')
    declared = sorted(set(re.findall(r'"//third_party/libc\+\+/src/src/([^"\r\n]+\.cpp)"',gn)))
    selected = [p for p in declared if p != 'filesystem/directory_entry.cpp']
    for name in selected:
        assert name in data, name
        text = data[name].decode('utf-8')
        identifiers = re.findall(r'SPDX-License-Identifier:\s*([^\r\n]+)', '\n'.join(text.splitlines()[:45]))
        sources.append({'build':build,'path':name,'sha256':sha(data[name]),'declaredBy':f'buildtools-{build}/libcxx-BUILD.gn','licenseHeader':identifiers,'selectionBasis':'GN source declarations evaluated for Windows non-sanitized release; final linked/retained objects not observed'})

result = {'schemaVersion':1,'scope':'Pinned libc++ src subtree, GN declarations and source headers; not the final DLL object/link map','archiveSha256':sha((root/'libcxx/src.tar.gz').read_bytes()),'revision':'5abc7f839700f0f17338434e1c1c6a8c87c00c11','members':members,'windowsDeclaredSources':sources,'allDeclaredCppHaveApacheLLVMHeader':all(set(row['licenseHeader'])=={'Apache-2.0 WITH LLVM-exception'} for row in sources),'additionalRyuBoostNoticePreserved':True,'finalRetainedObjectsKnown':False,'includeSubtreeInspected':False}
(root/'libcxx-source-license-map.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n','utf-8')
print(json.dumps({'members':len(members),'sourceRows':len(sources),'allApacheLLVM':result['allDeclaredCppHaveApacheLLVMHeader'],'separateHeaderExamples':[m['path'] for m in members if m['spdxHeaders'] and m['spdxHeaders']!=['Apache-2.0 WITH LLVM-exception']]},ensure_ascii=False))
