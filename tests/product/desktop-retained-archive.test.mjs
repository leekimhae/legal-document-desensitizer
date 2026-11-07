import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, win32 } from 'node:path';
import test from 'node:test';

const receipt=JSON.parse(readFileSync(new URL('../../docs/verification/DESKTOP-ARCHIVE-01-20261108.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const mtimeNs=stamp=>BigInt(Date.parse(stamp))*1000000n+BigInt((stamp.match(/\.(\d+)Z$/)?.[1]??'').padEnd(9,'0'))%1000000n;
const categories={
  '_wb02-backup-20260918':'01_历史备份与恢复',
  'WB01-证据保全-20260918':'01_历史备份与恢复',
  'git-destroyed-backup':'01_历史备份与恢复',
  '333':'02_测试资料',
  '最新文件':'02_测试资料',
  '法律文书脱敏工具-Windows便携版.zip':'03_程序与任务书',
  'WorkBuddy交付收口任务书.md':'03_程序与任务书',
};

test('retained desktop archive has exactly the seven authorized entries in three categories',()=>{
  assert.equal(receipt.Task,'DESKTOP-ARCHIVE-01');
  assert.equal(receipt.Date,'2026-11-08');
  assert.equal(receipt.Verified,true);
  assert.equal(receipt.Desktop,'C:\\Users\\29628\\Desktop');
  assert.equal(receipt.Archive,'E:\\CodexData\\Archives\\2026案件脱敏软件\\桌面保留资料_2026-11-08');
  assert.deepEqual(receipt.Entries.map(entry=>entry.Name).sort(),Object.keys(categories).sort());
  for(const entry of receipt.Entries){
    assert.equal(entry.Source,win32.join(receipt.Desktop,entry.Name));
    assert.equal(entry.Category,categories[entry.Name]);
    assert.equal(entry.Destination,win32.join(receipt.Archive,entry.Category,entry.Name));
    assert.equal(entry.SourceAbsent,true);
    assert.equal(entry.Verified,true);
  }
});

test('all retained file counts and bytes are accounted for in the archive receipt',()=>{
  assert.equal(receipt.Files,1836);
  assert.equal(receipt.Directories,508);
  assert.equal(receipt.Bytes,150367046);
  for(const [field,total] of [['Files',1836],['Directories',508],['Bytes',150367046]]){
    assert.equal(receipt.Entries.reduce((sum,entry)=>sum+entry[field],0),total);
  }
  assert.equal(receipt.Manifest,win32.join(receipt.Archive,'逐文件核验清单.json'));
  assert.match(receipt.ManifestSHA256,/^[a-f0-9]{64}$/);
});

test('formal project entries and existing uncommitted changes were preserved',()=>{
  assert.equal(receipt.Preservation.DirtyTrackedPaths,24);
  assert.equal(receipt.Preservation.ProjectEntries,6);
  assert.equal(receipt.Preservation.Failures,0);
  assert.equal(receipt.ShortcutVerified,true);
  assert.equal(receipt.Shortcut,win32.join(receipt.Desktop,'脱敏项目保留资料（E盘）.lnk'));
});

test('live archive matches every original file hash, directory and timestamp',{skip:process.env.DESKTOP_ARCHIVE_LIVE!=='1'},()=>{
  const bytes=readFileSync(receipt.Manifest);
  assert.equal(hash(bytes),receipt.ManifestSHA256);
  const manifest=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
  assert.equal(manifest.Complete,true);
  assert.deepEqual(manifest.Failures,[]);
  assert.deepEqual(manifest.ReparsePoints,[]);
  assert.equal(manifest.Roots.length,7);
  for(const root of manifest.Roots){
    const entry=receipt.Entries.find(item=>item.Name===root.RootName);
    assert.ok(entry);
    assert.equal(root.Source,entry.Source);
    assert.throws(()=>lstatSync(entry.Source),{code:'ENOENT'});
    const expected=new Map(root.Files.map(file=>[file.RelativePath,file]));
    const directories=[];
    const files=[];
    const walk=(path,relative)=>{
      const stat=lstatSync(path,{bigint:true});
      assert.equal(stat.isSymbolicLink(),false,path);
      if(stat.isDirectory()){
        directories.push(relative);
        for(const name of readdirSync(path))walk(join(path,name),relative==='.'?name:win32.join(relative,name));
      }else{
        const file=expected.get(relative);
        assert.ok(file,`Unexpected file: ${path}`);
        assert.equal(stat.size,BigInt(file.Bytes),path);
        assert.equal(hash(readFileSync(path)),file.SHA256.toLowerCase(),path);
        assert.equal(stat.mtimeNs,mtimeNs(file.LastWriteTimeUtc),`Timestamp drift: ${path}`);
        files.push(relative);
      }
    };
    walk(entry.Destination,'.');
    assert.deepEqual(files.sort(),[...expected.keys()].sort());
    assert.deepEqual(directories.sort(),[...root.Directories].sort());
  }
  assert.equal(existsSync(receipt.Shortcut),true);
  assert.equal(existsSync(join(receipt.Archive,'归档说明.txt')),true);
});
