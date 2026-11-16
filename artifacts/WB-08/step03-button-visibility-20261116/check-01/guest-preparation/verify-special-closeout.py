import argparse,hashlib,json,re,stat,zipfile
from pathlib import Path,PurePosixPath
def digest(data): return hashlib.sha256(data).hexdigest()
def safe(name):
    p=PurePosixPath(name)
    if not name or '\\' in name or ':' in name or p.is_absolute() or any(x in ('','..','.') for x in name.split('/')): raise ValueError('ARCHIVE_PATH_FORBIDDEN')
    if p.name.casefold()=='recovered-mapping.json': raise ValueError('RAW_MAPPING_FORBIDDEN')
    return name
def verify(root,manifest_name):
    m=json.loads((root/manifest_name).read_text(encoding='utf-8-sig'))
    assert m['run']=='button-visibility-20261116-01' and m['workspaceId']=='a6c58330-7a8d-4ee1-be72-cef26ec76f4d'
    archive=root/PurePosixPath(m['archive'].replace('\\','/')).name
    data=archive.read_bytes();assert len(data)==m['bytes'] and digest(data)==m['sha256']
    expected={safe(row['path']):row for row in m['files']};assert len(expected)==len(m['files'])
    with zipfile.ZipFile(archive) as z:
        infos=z.infolist();names=[safe(i.filename) for i in infos]
        assert len(names)==len(set(n.casefold() for n in names))==len(expected) and set(names)==set(expected)
        assert z.testzip() is None
        for info in infos:
            assert not stat.S_ISLNK(info.external_attr>>16)
            raw=z.read(info);row=expected[info.filename]
            assert len(raw)==row['bytes'] and digest(raw)==row['sha256'] and row['sourceStable'] is True
        report=json.loads(z.read('capture-report.json'))
        assert report['closeProof']['status']=='CLOSED' and report['closeProof']['forceUsed'] is False
        assert report['product']['mainPid']==5180 and report['sourceCase'].endswith('\\a6c58330-7a8d-4ee1-be72-cef26ec76f4d')
        assert report['intentCounts']=={'import':1,'parse':1,'recognition':1} and len(report['submissionReceipts'])==1
        assert report['scan']['sha256']=='7a16daada1722ce4d4969e8fcff1c48f140a7521def8c6568a7d70ac9d005cfd'
        assert report['scan']['bytes']==6100 and report['scan']['operationId']=='d5b55464-57b2-49fc-83da-5a80a2b2d495'
        container=[r for n,r in expected.items() if n.startswith('new-case/') and n.endswith('/container.json') and r['sha256']==report['scan']['sha256']]
        assert len(container)==1 and container[0]['bytes']==6100
        assert not any('2eb5842e-6038-4ab4-9e29-1066d6477dcc/' in n for n in names)
    return {'status':'PASS','archiveSha256':m['sha256'],'members':len(expected),'crc':'PASS','allMembersSha256':'PASS','newCaseOnly':True,'old14CaseCopied':False,'rawMappingArchived':False}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--root',type=Path,required=True);p.add_argument('--manifest',default='special-closeout-manifest.json');a=p.parse_args()
    result=verify(a.root,a.manifest)
    with (a.root/'special-closeout-verification.json').open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
    print(json.dumps(result))
