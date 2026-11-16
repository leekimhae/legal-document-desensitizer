# Deployment of the independent round-fourteen tool copy. This does not launch the product or a probe.
$target=Join-Path $RunDir 'external-tools'
if([IO.Directory]::Exists($target)){throw 'ROUND_FOURTEEN_TOOL_COPY_ALREADY_EXISTS'}
$archive=Join-Path $RunDir 'external-tools-v3.zip'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead($archive)
try{
    $entry=$zip.GetEntry('tool-manifest.json')
    if(!$entry){throw 'TOOL_MANIFEST_MISSING'}
    $reader=New-Object IO.StreamReader($entry.Open(),[Text.Encoding]::UTF8)
    try{$manifestText=$reader.ReadToEnd();$manifest=$manifestText|ConvertFrom-Json}finally{$reader.Dispose()}
    if($manifest.scope -cne 'WB08-R4-round14-independent-tools'){throw 'WRONG_TOOL_SCOPE'}
    if($zip.Entries.Count -ne $manifest.members.Count+1){throw 'TOOL_MEMBER_COUNT'}
    [void][IO.Directory]::CreateDirectory($target)
    $rows=@(foreach($item in $manifest.members){
        if($item.path -notmatch '^(工具/(授权负例|收集结果|应用禁网)/|元数据/|round-scope\.json$)' -or $item.path.Contains('..') -or $item.path.Contains('\')){throw 'TOOL_MEMBER_PATH'}
        $entry=$zip.GetEntry($item.path)
        if(!$entry -or $entry.Length -ne $item.bytes){throw 'TOOL_MEMBER_SIZE'}
        $destination=Join-Path $target $item.path
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$destination,$false)
        $hash=(Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
        if($hash -cne $item.sha256){throw 'TOOL_MEMBER_HASH'}
        [ordered]@{path=$item.path;bytes=(Get-Item -LiteralPath $destination).Length;sha256=$hash}
    })
    [IO.File]::WriteAllText((Join-Path $target 'tool-manifest.json'),$manifestText,[Text.UTF8Encoding]::new($false))
}finally{$zip.Dispose()}
[ordered]@{root=$target;productExecuted=$false;files=$rows;archiveSha256=(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant();probe=(Join-Path $target '工具\授权负例\01-启动授权诊断.cmd');collector=(Join-Path $target '工具\收集结果\collect-final-results.ps1');negativeWorkspaceIdRequiredAtCollection=$true}
