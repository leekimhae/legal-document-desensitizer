[CmdletBinding()]
param([string]$OutputPath='export.json',[ValidatePattern('^$|^[a-f0-9]{64}$')][string]$ExpectedContextDigest='')
$ErrorActionPreference='Stop'
# Loading defines a read-only artifact reader. It invokes no product or worker.
function Get-R17SafeArtifactCapture {
    [CmdletBinding()]
    param()
    $Phase='preview'
    $ErrorActionPreference='Stop'
    $scopePath=Join-Path $RunDir 'step01-materials.json'
    $proof=[IO.File]::ReadAllText($scopePath)|ConvertFrom-Json
    $expectedId=$proof.workspace.workspaceId
    if($proof.status -cne 'PASS' -or $expectedId -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$' -or $proof.workspace.caseLabel -cne 'WB08-VM-R4-20261113-正例'){throw 'R17_RENDER_SCOPE_PROOF_INVALID'}
    $caseRoot=Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $expectedId
    if($proof.workspace.caseRoot -and [IO.Path]::GetFullPath($proof.workspace.caseRoot) -ine [IO.Path]::GetFullPath($caseRoot)){throw 'R17_RENDER_CASE_ROOT_DIFFERS'}
    $publishRoot=$proof.workspace.publishRoot
    if(!$publishRoot.EndsWith('\WB08虚拟机输出-R4-20261113-第17次\正例\02_Agent脱敏材料',[StringComparison]::OrdinalIgnoreCase)){throw 'R17_RENDER_OUTPUT_NOT_ROUND_SEVENTEEN'}
    $utf8=[Text.UTF8Encoding]::new($false,$true)
    $sources=[ordered]@{}
    $snapshot=[ordered]@{schemaVersion=1;run='full17-20261116-01';workspaceId=$expectedId;phase=$Phase;
        caseRoot=$caseRoot;publishRoot=$publishRoot;capturedAt=$null;productExecuted=$false;sourceModified=$false;
        materials=@();scanMaterialId=$null;registeredStorageContext=$null;heads=[ordered]@{};previewLedger=$null;missing=@();errors=@();sources=$sources}

    function Hash-R17SafeBytes([byte[]]$Data) {
        $hasher=[Security.Cryptography.SHA256]::Create()
        try{[BitConverter]::ToString($hasher.ComputeHash($Data)).Replace('-','').ToLowerInvariant()}finally{$hasher.Dispose()}
    }
    function Get-R17SafePath([string]$Root,[string]$Relative) {
        if([IO.Path]::IsPathRooted($Relative) -or $Relative -match '(^|[\\/])\.\.([\\/]|$)|:'){throw 'ARTIFACT_RELATIVE_PATH_INVALID'}
        $path=[IO.Path]::GetFullPath((Join-Path $Root $Relative))
        $anchor=[IO.Path]::GetFullPath($Root).TrimEnd('\')
        if(!$path.StartsWith($anchor+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'ARTIFACT_PATH_OUTSIDE_SCOPE'}
        $cursor=$path
        while($cursor -and $cursor.Length -ge $anchor.Length){
            if([IO.File]::Exists($cursor) -or [IO.Directory]::Exists($cursor)){
                if((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'ARTIFACT_REPARSE_POINT'}
            }
            if($cursor -ieq $anchor){break};$cursor=[IO.Path]::GetDirectoryName($cursor)
        }
        $path
    }
    function Read-R17SafeBytes([string]$Path) {
        $info=Get-Item -LiteralPath $Path -Force
        if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'ARTIFACT_NOT_PLAIN_FILE'}
        if($info.Length -gt 16777216){throw 'ARTIFACT_CAPTURE_SIZE_LIMIT'}
        $beforeLength=$info.Length;$beforeWrite=$info.LastWriteTimeUtc
        $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
        $memory=[IO.MemoryStream]::new()
        try{$stream.CopyTo($memory);$data=$memory.ToArray();$afterLength=$stream.Length}finally{$memory.Dispose();$stream.Dispose()}
        $info.Refresh()
        [ordered]@{path=$Path;bytes=$data.Length;sha256=(Hash-R17SafeBytes $data);base64=[Convert]::ToBase64String($data);
            stable=($beforeLength -eq $afterLength -and $beforeLength -eq $data.Length -and $beforeWrite -eq $info.LastWriteTimeUtc)}
    }
    function Add-R17SafeSource([string]$Area,[string]$Relative) {
        if($Area -notin @('case','publication')){throw 'ARTIFACT_AREA_INVALID'}
        $key=$Area+'/'+$Relative.Replace('\','/')
        if($sources.Contains($key)){return $sources[$key]}
        $root=if($Area -eq 'case'){$caseRoot}else{$publishRoot}
        $path=Get-R17SafePath $root $Relative
        $entry=Read-R17SafeBytes $path;$sources[$key]=$entry;$entry
    }
    function Read-R17SafeJson($Entry) {
        $utf8.GetString([Convert]::FromBase64String($Entry.base64)).TrimStart([char]0xFEFF)|ConvertFrom-Json
    }
    function Read-R17SafeHead([string]$Resource,$Format) {
        if($Resource -notin @('region','preview-confirmation','publication')){throw 'ARTIFACT_RESOURCE_NOT_ALLOWED'}
        $area=if($Resource -eq 'publication'){'publication'}else{'case'}
        $base=if($Resource -eq 'publication'){'activation-v2/successors'}else{'04_审计与恢复/state-v2/'+$Resource+'/successors'}
        $root=if($area -eq 'case'){$caseRoot}else{$publishRoot}
        $formatKey=if($area -eq 'case'){'case/storage-format.v2.json'}else{'publication/publication-format.v2.json'}
        $headDigest=Hash-R17SafeBytes ($utf8.GetBytes("WB05-GENESIS`n"+$sources[$formatKey].sha256+"`n"+$Resource))
        $head=[ordered]@{resourceKey=$Resource;epochId=$Format.epochId;headDigest=$headDigest;sequence=0;chain=@();containerSourceKey=$null;object=$null}
        $last=$null
        while($true){
            $relative=$base+'/next-'+$head.headDigest+'.json'
            $path=Get-R17SafePath $root $relative
            if(![IO.File]::Exists($path)){break}
            if($head.sequence -ge 4096){throw 'ARTIFACT_CHAIN_LIMIT'}
            $entry=Add-R17SafeSource $area $relative;$record=Read-R17SafeJson $entry
            if($record.workspaceId -cne $expectedId -or $record.epochId -cne $Format.epochId -or $record.resourceKey -cne $Resource -or
                $record.predecessorDigest -cne $head.headDigest -or $record.sequence -ne $head.sequence+1){throw 'ARTIFACT_ACTIVATION_BINDING_MISMATCH'}
            $head.chain+=@($area+'/'+$relative);$head.headDigest=$entry.sha256;$head.sequence=$record.sequence;$last=$record
        }
        if($last){
            $head.object=$last.object
            if($Resource -ne 'publication'){
                if($last.object.kind -cne 'container' -or $last.object.generationId -notmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'ARTIFACT_CONTAINER_ID_INVALID'}
                $relative='04_审计与恢复/state-v2/'+$Resource+'/objects/'+$last.object.generationId+'/container.json'
                $entry=Add-R17SafeSource 'case' $relative
                if($entry.sha256 -cne $last.object.sha256 -or $entry.bytes -ne $last.object.bytes){throw 'ARTIFACT_CONTAINER_HASH_MISMATCH'}
                $head.containerSourceKey='case/'+$relative
            }
        }else{$snapshot.missing+=@($Resource+' committed head not present')}
        $head
    }

    try{
        if($proof.workspace.workspaceId -cne $expectedId -or $proof.workspace.publishRoot -ine $publishRoot){throw 'ARTIFACT_IMPORT_SCOPE_MISMATCH'}
        $snapshot.materials=@($proof.materials|ForEach-Object{[ordered]@{name=$_.name;materialId=$_.materialId}})
        $scan=@($snapshot.materials|Where-Object {$_.name -ceq '06-全新两页扫描-合成.pdf'})
        if($scan.Count -ne 1){throw 'ARTIFACT_SCAN_ID_NOT_UNIQUE'};$snapshot.scanMaterialId=$scan[0].materialId
        $pointer=Read-R17SafeJson (Add-R17SafeSource 'case' '00_任务配置/current.json')
        if($pointer.workspaceId -cne $expectedId -or $pointer.revision -lt 1 -or $pointer.revision -gt 99999999){throw 'ARTIFACT_WORKSPACE_POINTER_MISMATCH'}
        $manifestEntry=Add-R17SafeSource 'case' ('00_任务配置/versions/{0:D8}.json' -f [long]$pointer.revision)
        $manifest=Read-R17SafeJson $manifestEntry
        if($manifestEntry.sha256 -cne $pointer.manifestSha256 -or $manifest.workspaceId -cne $expectedId -or $manifest.publishRoot -ine $publishRoot -or $manifest.schemaVersion -ne 2){throw 'ARTIFACT_WORKSPACE_MANIFEST_MISMATCH'}
        $snapshot.registeredStorageContext=[ordered]@{caseRoot=$caseRoot;publishRoot=$publishRoot;workspaceId=$expectedId;
            case=$manifest.storage.case;publication=$manifest.storage.publication;manifestSha256=$manifestEntry.sha256;
            note='Projection of current registered v2 manifest. Native live directory identity, ACL and lease checks are separate evidence.'}
        $caseFormatEntry=Add-R17SafeSource 'case' 'storage-format.v2.json';$caseFormat=Read-R17SafeJson $caseFormatEntry
        if($caseFormatEntry.sha256 -cne $manifest.storage.case.formatSha256 -or $caseFormat.workspaceId -cne $expectedId -or $caseFormat.epochId -cne $manifest.storage.case.epochId){throw 'ARTIFACT_CASE_FORMAT_MISMATCH'}
        foreach($resource in @('region','preview-confirmation')){
            try{$snapshot.heads[$resource]=Read-R17SafeHead $resource $caseFormat}catch{$snapshot.errors+=@([ordered]@{section=$resource;message=$_.Exception.Message})}
        }
        $region=$snapshot.heads['region']
        if($region -and $region.containerSourceKey){
            $container=Read-R17SafeJson $sources[$region.containerSourceKey]
            foreach($page in @($container.payload.pages)){
                if($page.sha256 -notmatch '^[a-f0-9]{64}$'){throw 'ARTIFACT_REGION_PNG_HASH_INVALID'}
                $null=Add-R17SafeSource 'case' ('05_发布暂存/regions/pages/'+$page.sha256+'.png')
            }
        }
        $ledgerPath=Get-R17SafePath $caseRoot '04_审计与恢复/state-v2/.idempotency.v2.jsonl'
        if([IO.File]::Exists($ledgerPath)){
            $entry=Read-R17SafeBytes $ledgerPath
            $rows=@($utf8.GetString([Convert]::FromBase64String($entry.base64)).TrimEnd([char]10).Split([char]10)|Where-Object {$_}|ForEach-Object {$_|ConvertFrom-Json}|Where-Object {$_.action -ceq 'review.confirm-preview'})
            $snapshot.previewLedger=[ordered]@{path=$ledgerPath;sha256=$entry.sha256;bytes=$entry.bytes;stable=$entry.stable;rows=$rows;projection='only review.confirm-preview rows; other payloads are not exported'}
            $allRows=@($utf8.GetString([Convert]::FromBase64String($entry.base64)).TrimEnd([char]10).Split([char]10)|Where-Object {$_}|ForEach-Object {$_|ConvertFrom-Json})
            $contextActions=@('policy.set','scan.run','resolve.run','resolve.decide','review.decide','batch.apply','manual.apply','manual.revoke')
            $snapshot.contextTimeline=@($allRows|Where-Object {$_.state -ceq 'committed' -and ($_.action -cin $contextActions -or $_.action -ceq 'region.render')}|ForEach-Object {[ordered]@{seq=$_.seq;action=$_.action;operationId=$_.operationId;state=$_.state}})

        }else{$snapshot.missing+=@('preview confirmation ledger not present')}
        if($region -and $region.containerSourceKey){
            $payload=$container.payload
            $snapshot.renderMetadata=[ordered]@{operationId=$container.operationId;sourceKey=$region.containerSourceKey;
                planDigest=$payload.planDigest;contextDigest=$payload.contextDigest;renderDigest=$payload.renderDigest;
                fullPlanReceipt='NOT_SEPARATELY_PERSISTED_BY_PRODUCT';planMetadataSource='Original committed render payload and matching worker receipt'}
            $scanPages=@($payload.pages|Where-Object {$_.documentId -ceq $snapshot.scanMaterialId})
            if($scanPages.Count -ne 2 -or (@($scanPages.page|Sort-Object) -join ',') -cne '1,2'){throw 'R17_RENDER_SCAN_PAGES_NOT_ONE_AND_TWO'}
            $snapshot.safePages=@(foreach($page in $scanPages){
                $key='case/05_发布暂存/regions/pages/'+$page.sha256+'.png'
                $raw=$sources[$key]
                if(!$raw -or $raw.sha256 -cne $page.sha256 -or $raw.bytes -ne $page.bytes){throw 'R17_RENDER_PAGE_DIGEST_OR_SIZE_DIFFERS'}
                $png=[Convert]::FromBase64String($raw.base64)
                if($png.Length -lt 33 -or [BitConverter]::ToString($png,0,8) -cne '89-50-4E-47-0D-0A-1A-0A'){throw 'R17_RENDER_PAGE_NOT_PNG'}
                $width=([long]$png[16]*16777216)+([long]$png[17]*65536)+([long]$png[18]*256)+$png[19]
                $height=([long]$png[20]*16777216)+([long]$png[21]*65536)+([long]$png[22]*256)+$png[23]
                if($width -ne $page.width -or $height -ne $page.height){throw 'R17_RENDER_PAGE_DIMENSIONS_DIFFER'}
                [ordered]@{page=$page.page;documentId=$page.documentId;sourceKey=$key;width=$width;height=$height;
                    bytes=$raw.bytes;sha256=$raw.sha256;boxCount=$page.boxCount;sourceSha256=$page.sourceSha256}
            })
            # Read only region-output/receipt.json under this case's direct UUID jobs.
            # No region-input, mapping envelope, arbitrary job file or other case is read.
            $jobsRoot=Get-R17SafePath $caseRoot '02_解析中间产物'
            $snapshot.workerReceipts=@()
            if([IO.Directory]::Exists($jobsRoot)){
                $jobDirs=@(Get-ChildItem -LiteralPath $jobsRoot -Directory|Where-Object {$_.Name -cmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'})
                if($jobDirs.Count -gt 4096){throw 'R17_RENDER_CASE_JOB_COUNT_LIMIT'}
                foreach($job in $jobDirs){
                    $relative='02_解析中间产物/'+$job.Name+'/region-output/receipt.json'
                    $receiptPath=Get-R17SafePath $caseRoot $relative
                    if(![IO.File]::Exists($receiptPath)){continue}
                    $candidate=Read-R17SafeBytes $receiptPath
                    $receipt=Read-R17SafeJson $candidate
                    if($receipt.planDigest -cne $payload.planDigest -or $receipt.contextDigest -cne $payload.contextDigest){continue}
                    $same=@($receipt.pages|Where-Object {
                        $entry=$_;@($scanPages|Where-Object {$_.documentId -ceq $entry.documentId -and $_.page -eq $entry.page -and $_.sha256 -ceq $entry.sha256 -and $_.bytes -eq $entry.bytes}).Count -eq 1
                    })
                    if($same.Count -ne 2 -or @($receipt.pages).Count -ne 2){throw 'R17_RENDER_WORKER_RECEIPT_PAGE_BINDING_DIFFERS'}
                    $sources['case/'+$relative]=$candidate
                    $snapshot.workerReceipts+=@([ordered]@{jobId=$job.Name;sourceKey=('case/'+$relative);planDigest=$receipt.planDigest;contextDigest=$receipt.contextDigest})
                }
            }
            if(!$snapshot.workerReceipts.Count){$snapshot.missing+=@('Matching region-output/receipt.json not present; committed region container remains original render metadata')}
        }else{throw 'R17_RENDER_COMMITTED_REGION_HEAD_NOT_PRESENT'}
    }catch{$snapshot.errors+=@([ordered]@{section='capture';message=$_.Exception.Message;line=$_.InvocationInfo.ScriptLineNumber})}
    # Rehash the exact captured sources; no case directory is enumerated or changed.
    foreach($entry in $sources.Values){
        try{if((Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash.ToLowerInvariant() -cne $entry.sha256){$entry.stable=$false}}catch{$entry.stable=$false}
    }
    if($snapshot.previewLedger){
        try{if((Get-FileHash -LiteralPath $snapshot.previewLedger.path -Algorithm SHA256).Hash.ToLowerInvariant() -cne $snapshot.previewLedger.sha256){$snapshot.previewLedger.stable=$false}}catch{$snapshot.previewLedger.stable=$false}
    }

    $snapshot.scopeProof=[ordered]@{path=$scopePath;bytes=(Get-Item -LiteralPath $scopePath).Length;sha256=(Get-FileHash -LiteralPath $scopePath -Algorithm SHA256).Hash.ToLowerInvariant()}
    if($snapshot.renderMetadata){
        $renderRows=@($snapshot.contextTimeline|Where-Object {$_.action -ceq 'region.render' -and $_.operationId -ceq $snapshot.renderMetadata.operationId})
        $snapshot.renderFreshness='UNKNOWN_NO_MATCHING_LEDGER_RECORD'
        if($renderRows.Count){
            $last=$renderRows[-1]
            $later=@($snapshot.contextTimeline|Where-Object {$_.action -cne 'region.render' -and $_.seq -gt $last.seq})
            $snapshot.renderFreshness=if($later.Count){'CONTEXT_WRITE_AFTER_RENDER'}else{'NO_LATER_CONTEXT_WRITE_OBSERVED'}
        }
    }
    $snapshot.status=if($snapshot.errors.Count){'CAPTURE_HAS_ERRORS'}elseif(@($sources.Values|Where-Object {!$_.stable}).Count){'CAPTURE_UNSTABLE'}else{'CAPTURED_ORIGINAL_RENDER_BYTES'}
    $snapshot.limits=@('No product/IPC, OCR or render is invoked. The helper reads only this round case and writes only its own RunDir export.','The original complete region.final-plan IPC reply is not separately persisted; export includes original committed render metadata, its plan/context digests and matching worker receipt bytes.','Context timeline is metadata, not a recomputed final plan. Compare the actual render/readiness UI for live freshness.','Image bytes and metadata are not a visual acceptance result; root must view both complete pages and later compare publication SHA.')
    $snapshot.capturedAt=[datetime]::UtcNow.ToString('o')
    $snapshot
}

$capture=Get-R17SafeArtifactCapture
if($ExpectedContextDigest -and $capture.renderMetadata.contextDigest -cne $ExpectedContextDigest){
    $capture.errors+=@([ordered]@{section='expected-context';message='R17_RENDER_EXPECTED_CONTEXT_DIFFERS'})
    $capture.status='CAPTURE_HAS_ERRORS'
}
$runFull=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$outputFull=if([IO.Path]::IsPathRooted($OutputPath)){[IO.Path]::GetFullPath($OutputPath)}else{[IO.Path]::GetFullPath((Join-Path $runFull $OutputPath))}
if(!$outputFull.StartsWith($runFull+'\',[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetExtension($outputFull) -ine '.json'){throw 'R17_RENDER_OUTPUT_MUST_BE_NEW_JSON_INSIDE_RUN_DIR'}
$cursor=[IO.Path]::GetDirectoryName($outputFull)
while($cursor -and $cursor.Length -ge $runFull.Length){
    if([IO.Directory]::Exists($cursor) -and ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'R17_RENDER_OUTPUT_REPARSE_POINT'}
    if($cursor -ieq $runFull){break};$cursor=[IO.Path]::GetDirectoryName($cursor)
}
if(![IO.Directory]::Exists([IO.Path]::GetDirectoryName($outputFull))){throw 'R17_RENDER_OUTPUT_PARENT_MUST_EXIST'}
$raw=[Text.UTF8Encoding]::new($false).GetBytes(($capture|ConvertTo-Json -Depth 50))
$stream=[IO.File]::Open($outputFull,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$stream.Write($raw,0,$raw.Length);$stream.Flush($true)}finally{$stream.Dispose()}
[ordered]@{path=$outputFull;status=$capture.status;workspaceId=$capture.workspaceId;scanMaterialId=$capture.scanMaterialId;
    renderMetadata=$capture.renderMetadata;renderFreshness=$capture.renderFreshness;pages=$capture.safePages;
    sourceCount=$capture.sources.Count;errors=$capture.errors;missing=$capture.missing;productExecuted=$false;sourceModified=$false}
