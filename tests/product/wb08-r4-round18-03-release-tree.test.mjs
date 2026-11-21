import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const source = fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261121-03/src/release-tree.cs', import.meta.url));
const pack = new URL('../../artifacts/WB-08/r4-round18-20261121-03/', import.meta.url);

test('PowerShell 5.1 release digest detects tree changes and hashes manifest bytes', {skip: process.platform!=='win32'}, () => {
  const script = `
    $ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    Add-Type -Path '${source.replaceAll("'", "''")}'
    $root=Join-Path ([IO.Path]::GetTempPath()) ('wb08-release-tree-'+[Guid]::NewGuid().ToString('N'))
    $candidate=Join-Path $root 'PaddleCandidate-01'
    $content=Join-Path $candidate 'CaseRedactor-Paddle'
    $null=[IO.Directory]::CreateDirectory($content)
    $manifest=Join-Path $content (([string][char]0x4fbf)+[char]0x643a+[char]0x6e05+[char]0x5355+'.json')
    $leaf=Join-Path $content 'payload.txt'
    $utf8=[Text.UTF8Encoding]::new($false)
    function Paint($p,$s){[IO.File]::WriteAllText($p,$s,$utf8)}
    function Snap{[Wb08.R18.ReleaseTrees]::Capture($root)[0]}
    function Same($a,$b){if($a -cne $b){throw "TEST_UNSTABLE [$a] [$b]"}}
    function Changed($a,$b){if($a -ceq $b){throw 'TEST_TAMPER_NOT_DETECTED'}}
    try {
      Paint $manifest '{}';Paint $leaf 'abc'
      $first=Snap;$repeat=Snap
      if($first.TreeSha256 -cne $repeat.TreeSha256){throw ("TREE_NONDETERMINISTIC "+($first|ConvertTo-Json -Compress)+" "+($repeat|ConvertTo-Json -Compress))}
      Same $first.TreeSha256 $repeat.TreeSha256
      Same $first.FileCount 2;Same $first.ByteLength 5
      Same $first.Manifests[0].Sha256 '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'
      $saved=[IO.File]::GetLastWriteTimeUtc($manifest)
      Paint $manifest '[]';[IO.File]::SetLastWriteTimeUtc($manifest,$saved)
      $rewritten=Snap;Changed $first.Manifests[0].Sha256 $rewritten.Manifests[0].Sha256
      $current=$rewritten.TreeSha256
      $attr=[IO.File]::GetAttributes($leaf);[IO.File]::SetAttributes($leaf,($attr -bor [IO.FileAttributes]::Hidden))
      Changed $current (Snap).TreeSha256
      [IO.File]::SetAttributes($leaf,$attr)
      $current=(Snap).TreeSha256
      [IO.File]::SetLastWriteTimeUtc($leaf,[IO.File]::GetLastWriteTimeUtc($leaf).AddMinutes(1))
      Changed $current (Snap).TreeSha256
      $current=(Snap).TreeSha256;Paint $leaf 'longer'
      Changed $current (Snap).TreeSha256
      $current=(Snap).TreeSha256;[IO.File]::Move($leaf,(Join-Path $content 'renamed.txt'))
      Changed $current (Snap).TreeSha256
      $link=Join-Path $content 'junction'
      $null=New-Item -ItemType Junction -Path $link -Target $root
      try {try{$null=Snap;throw 'TEST_REPARSE_ACCEPTED'}catch{if($_.Exception.ToString() -notmatch 'R18_RELEASE_REPARSE'){throw}}}
      finally{[IO.Directory]::Delete($link)}
      'PASS'
    } finally {
      if([IO.DirectoryInfo]::new($root).Parent.FullName -ne [IO.Path]::GetTempPath().TrimEnd([IO.Path]::DirectorySeparatorChar)){throw 'TEST_CLEANUP_SCOPE'}
      [IO.Directory]::Delete($root,$true)
    }
  `;
  const out=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8'});
  assert.match(out,/PASS/);
});

test('benchmark scans six synthetic release roots with 124449 files', {
  skip: process.platform!=='win32' || process.env.WB08_RELEASE_BENCHMARK!=='1',
}, () => {
  const script = `
    $ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    Add-Type -Path '${source.replaceAll("'", "''")}'
    Add-Type -AssemblyName System.Web.Extensions
    Add-Type -TypeDefinition @'
using System.IO;
public static class ReleaseFixture {
  public static void Write(string parent) {
    byte[] content = new byte[4096];
    byte[] manifest = new byte[5079546];
    for (int index = 0; index < 6; index++) {
      string release = Path.Combine(parent, "PaddleCandidate-" + index);
      string product = Path.Combine(release, "CaseRedactor-Paddle");
      Directory.CreateDirectory(product);
      File.WriteAllBytes(Path.Combine(product, "\u4fbf\u643a\u6e05\u5355.json"), manifest);
      int count = 20740 + (index >= 3 ? 1 : 0);
      int written = 0;
      for (int d = 0; d < 2895; d++) {
        string directory = Path.Combine(product, "path-" + d);
        Directory.CreateDirectory(directory);
        int end = count * (d + 1) / 2895;
        for (; written < end; written++)
          File.WriteAllBytes(Path.Combine(directory, "file-" + written + ".bin"), content);
      }
    }
  }
}
'@
    $root=Join-Path ([IO.Path]::GetTempPath()) ('wb08-release-benchmark-'+[Guid]::NewGuid().ToString('N'))
    try {
      $build=[Diagnostics.Stopwatch]::StartNew();[ReleaseFixture]::Write($root);$build.Stop()
      $watch=[Diagnostics.Stopwatch]::StartNew();$before=[Wb08.R18.ReleaseTrees]::Capture($root);$watch.Stop()
      $beforeMs=$watch.ElapsedMilliseconds
      $watch.Restart();$after=[Wb08.R18.ReleaseTrees]::Capture($root);$watch.Stop()
      $json=New-Object System.Web.Script.Serialization.JavaScriptSerializer
      $beforeBytes=[Text.Encoding]::UTF8.GetByteCount($json.Serialize($before))
      if(($before.TreeSha256 -join ',') -cne ($after.TreeSha256 -join ',')){throw 'BENCHMARK_DIGEST_UNSTABLE'}
      $files=0;$directories=0
      foreach($row in $before){$files+=$row.FileCount;$directories+=$row.DirectoryCount}
      "BENCHMARK $($before.Count) $files $directories $beforeMs $($watch.ElapsedMilliseconds) $beforeBytes $($build.ElapsedMilliseconds)"
    } finally {
      if([IO.DirectoryInfo]::new($root).Parent.FullName -ne [IO.Path]::GetTempPath().TrimEnd([IO.Path]::DirectorySeparatorChar)){throw 'BENCHMARK_CLEANUP_SCOPE'}
      [IO.Directory]::Delete($root,$true)
    }
  `;
  const out=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8'});
  const numbers=out.match(/BENCHMARK (\d+) (\d+) (\d+) (\d+) (\d+) (\d+) (\d+)/)?.slice(1).map(Number);
  assert(numbers,out);
  const [roots,files,directories,beforeMs,afterMs,bytes,fixtureMs]=numbers;
  assert.deepEqual([roots,files,directories],[6,124449,17382]);
  assert(beforeMs < 40000 && afterMs < 40000 && bytes < 10000);
  console.log(JSON.stringify({roots,files,directories,beforeMs,afterMs,bytes,fixtureMs}));
});

test('the new closure retains all 113 business stages and locks the fast scanner', () => {
  const read = name => readFileSync(new URL(name,pack));
  const m=JSON.parse(read('manifest.json'));
  const old=JSON.parse(read('../r4-round18-20261121-02/manifest.json'));
  assert.deepEqual(m.businessSteps,old.businessSteps);
  assert.equal(m.businessSteps.length,113);
  assert.equal(m.archive.run02.remaining,false);
  assert.equal(m.archive.run02.starts,0);
  assert.equal(m.releaseProtection.manifestPins.length,6);
  assert.equal(m.candidate.pins.length,15);
  const config=JSON.parse(read('payload/runner/runner-config.json'));
  assert.deepEqual(config.releaseProtection,m.releaseProtection);
  assert(config.protection.additionalRoots.includes(old.outputRoot));
  assert(config.protection.additionalRoots.includes(old.guestRoot));
  assert(config.protection.additionalRoots.includes(old.networkRoot));
  assert.equal(config.protection.flatEvidenceFiles.length,10);
  const runner=read('payload/runner/runner.ps1').toString('utf8');
  assert.match(runner,/existingCases.*Get-P3TreePins/u);
  assert.match(runner,/\$all=Get-P3Protection \$config/u);
  assert.match(runner,/Get-ReleaseProtection/u);
  assert.doesNotMatch(runner,/start-access|executeJavaScript/iu);
  assert(!Object.keys(m.files).some(name=>/payload\/runner\/(?:access\/|step07-probe)/u.test(name)));
  for(const name of ['src/release-tree.cs','payload/runner/release-tree.cs']){
    assert.equal(m.files[name].sha256,createHash('sha256').update(read(name)).digest('hex'));
  }
  const preflight=JSON.parse(read('local-preflight.json'));
  for (const rec of [preflight,preflight.main,preflight.network]) assert.equal(rec.vmActions,0);
  assert.equal(preflight.transportFactoryOrBrokerCalls,0);
  assert.equal(preflight.authorizationPresent,false);
  assert.equal(preflight.statePresent,false);
});

test('Windows PowerShell 5.1 parses the entire dispatched payload', {skip:process.platform!=='win32'}, () => {
  const path = fileURLToPath(new URL('payload/',pack)).replaceAll("'","''");
  const script = `
    $ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){exit 4}
    foreach($file in (Get-ChildItem -LiteralPath '${path}' -Filter '*.ps1' -File -Recurse)){
      $tokens=$null;$failures=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName),[ref]$tokens,[ref]$failures)
      if($failures){throw ($file.Name+': '+($failures.Message -join ', '))}
    }
  `;
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')]);
});
