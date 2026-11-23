. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'run-context.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'picker.ps1'))))
$CaseLabel='WB08-R18-20261123-29-正例'
$PublishParent=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08-R4-Round18-20261123-29\positive'
$ExpectedRoot=Join-Path $PublishParent '02_Agent脱敏材料'
$FolderTitle='选择发布父目录（将新建 02_Agent脱敏材料）'
$FileTitle='选择要安全导入的案件材料'
$Uuid='^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$'
function Read-StepJson([string]$Path){[IO.File]::ReadAllText($Path)|ConvertFrom-Json}
function Get-StepHash([string]$Path){(Get-FileHash -LiteralPath $Path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()}
function Save-StepEvidence([string]$Name,$Data) {
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Data|ConvertTo-Json -Depth 20))
    $stream=[IO.File]::Open((Join-Path $RunDir $Name),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Get-StepProcess {
    $proc=Get-Process -Id (Get-R18Main).Current.ProcessId
    $exe=Join-Path $Install 'runtime\electron\electron.exe'
    $digest=Get-StepHash (Join-Path $Install 'out\main\index.js')
    if($proc.Path -ine $exe -or $digest -cne $R18Config.digests.'out/main/index.js'){throw 'WINDOW_OR_FIXED_MAIN_MISMATCH'}
    if($proc.StartTime.ToUniversalTime() -lt (Get-Item -LiteralPath $RunDir).CreationTimeUtc){throw "PREVIOUS_PROCESS $($proc.Id) $($proc.StartTime)"}
    [ordered]@{mainPid=$proc.Id;startedUtc=$proc.StartTime.ToUniversalTime().ToString('o');exe=$proc.Path;mainSha256=$digest;entry=(Join-Path $Install 'start-portable.cmd');title=$proc.MainWindowTitle;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;session=$proc.SessionId}
}
function Invoke-StepElement($Element) {
    $Element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}
# Set-R18CaseLabel relies on this dispatcher to expand the form.
function Invoke-R18Control([string]$NamePattern,[string]$Type='Button') {
    $control=Find-R18Element (Get-R18Main) $NamePattern $Type
    if($control.Current.Name -match '^解析全部待处理'){throw 'STEP1_IMPORT_ONLY'}
    $patterns=@($control.GetSupportedPatterns()|ForEach-Object {$_.ProgrammaticName})
    if($patterns -contains 'ExpandCollapsePatternIdentifiers.Pattern'){$control.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern).Expand()}else{Invoke-StepElement $control}
}
function Get-StepDialog([string]$Title) {
    try {Get-R18Dialog $Title} catch {if ($_.Exception.Message -notmatch 'R4_DIALOG_COUNT=0'){throw}}
}
function Wait-StepDialog([string]$Title){
    $w=[Diagnostics.Stopwatch]::StartNew()
    do{$d=Get-StepDialog $Title;if($d){return $d};Start-Sleep -Milliseconds 150}while($w.Elapsed.TotalSeconds -lt 20)
    throw "DIALOG_NOT_OBSERVED $Title"
}
function Wait-StepControl([string]$Pattern,[string]$Type) {
    $w=[Diagnostics.Stopwatch]::StartNew()
    do{
        try{return Find-R18Element (Get-R18Main) $Pattern $Type}catch{if($_.Exception.Message -notmatch 'R4_CONTROL_COUNT=0'){throw}}
        $view=Get-R18Tree
        $errors=@($view.elements|Where-Object {$_.name -match '[（(][A-Z][A-Z_]+[）)]|已阻止继续处理'}|ForEach-Object {$_.name})
        if($errors.Count){throw ($errors -join ' | ')}
        Start-Sleep -Milliseconds 180
    }while($w.Elapsed.TotalSeconds -lt 28)
    throw "ENABLED_CONTROL_NOT_OBSERVED $Pattern"
}
function Find-StepCase {
    $tree=Get-R18Tree
    $names=@($tree.elements|ForEach-Object {$_.name})
    $id=[regex]::Match((($names -match '工作区编号[：:]') -join ' '),'[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}').Value
    if(!$id){return}
    $root=Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $id
    $cfg=Join-Path $root '00_任务配置'
    $ptr=Read-StepJson (Join-Path $cfg 'current.json')
    $path=Join-Path $cfg ('versions\{0:D8}.json' -f [int]$ptr.revision)
    $m=Read-StepJson $path
    if($m.caseLabel -cne $CaseLabel -or $m.publishRoot -ine $ExpectedRoot){return}
    if($m.workspaceId -cne $id -or $ptr.workspaceId -cne $id -or (Get-StepHash $path) -cne $ptr.manifestSha256){throw 'WORKSPACE_MANIFEST_BINDING_MISMATCH'}
    if([DateTimeOffset]::Parse($m.createdAt) -lt [DateTimeOffset]::Parse($Product.startedUtc)){throw 'CASE_PREDATES_CURRENT_PRODUCT'}
    [ordered]@{workspaceId=$id;caseLabel=$m.caseLabel;createdAt=$m.createdAt;caseRoot=$root;publishRoot=$m.publishRoot;manifestPath=$path;manifestSha256=$ptr.manifestSha256}
}
function Get-StepMaterials {
    $m=Read-StepJson (Join-Path $Bundle '版本与素材清单.json')
    $items=@($m.materials | Where-Object role -ceq 'positive')
    $expectedNames=@(Get-R18PositiveFiles|ForEach-Object {[IO.Path]::GetFileName($_)})
    if($items.Count -ne 6){throw 'MANIFEST_POSITIVE_COUNT_DIFFERENT'}
    $observed=@()
    foreach($i in $items) {
        $name=[IO.Path]::GetFileName($i.path)
        if($name -notin $expectedNames -or $name -in $observed -or $i.path -cne ('materials/positive/'+$name)){throw 'MANIFEST_POSITIVE_NAME_DIFFERENT'}
        $observed+=$name
        $file=Get-Item -LiteralPath (Join-Path $Bundle $i.path)
        $hash=Get-StepHash $file.FullName
        if($hash -cne $i.sha256 -or $file.Length -ne $i.bytes){throw "BUNDLE_MATERIAL_DIGEST_DIFFERENT $name"}
        [pscustomobject]@{name=$name;base=$file.BaseName;source=$file.FullName;bytes=$file.Length;sha256=$hash}
    }
}
