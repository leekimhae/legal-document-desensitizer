param([string]$Source,[string]$ProbeSource,[switch]$VerifyCloseWait)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
Add-Type -Path (Join-Path $Source 'native-dialog.cs')
foreach($name in 'create-dialog.ps1','native-path.ps1','multi-import.ps1'){
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $Source $name),[Text.Encoding]::UTF8)))
}

$prefix=Join-Path ([IO.Path]::GetTempPath()) 'wb08-multi-picker-'
$root=$prefix+[guid]::NewGuid().ToString('N')
$null=New-Item -ItemType Directory -Path $root
$child=$null
$picker=$null
$progress=@{phase='compile'}
try {
    $executable=Join-Path $root 'probe.exe'
    $compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    & $compiler /nologo /codepage:65001 /target:winexe /reference:System.Windows.Forms.dll "/out:$executable" $ProbeSource
    if($LASTEXITCODE){throw 'NATIVE_MULTI_PICKER_COMPILE'}
    $folder=Join-Path $root '合成材料 folder'
    $decoy=Join-Path $root 'decoy'
    foreach($directory in $folder,$decoy){$null=New-Item -ItemType Directory -Path $directory}
    $names=@('01-alpha.txt','02 文件 beta.txt','03 合成.docx','04-table.html','05-text.pdf','06 两页.pdf')
    $expected=@(foreach($name in $names){
        $file=Join-Path $folder $name
        [IO.File]::WriteAllText($file,'Synthetic target')
        [IO.File]::WriteAllText((Join-Path $decoy $name),'Wrong directory')
        $file
    })
    $title='WB08 native multi-picker '+[guid]::NewGuid().ToString('N')
    $arguments='"'+$root+'" "'+$title+'"'
    if($VerifyCloseWait){$arguments+=' wait-for-close-observation'}
    $child=Start-Process -FilePath $executable -ArgumentList $arguments -WindowStyle Hidden -PassThru
    $ownerFile=Join-Path $root 'owner.txt'
    $clock=[Diagnostics.Stopwatch]::StartNew()
    while(!(Test-Path -LiteralPath $ownerFile) -and !$child.HasExited -and $clock.ElapsedMilliseconds -lt 5000){
        Start-Sleep -Milliseconds 50
    }
    if($child.HasExited -or !(Test-Path -LiteralPath $ownerFile)){throw 'NATIVE_MULTI_PICKER_OWNER'}
    $owner=[intptr]([long][IO.File]::ReadAllText($ownerFile))
    $dialog=Wait-R18OwnedCreateDialog $title $child.Id $owner -BudgetMs 5000
    $picker=New-R18PickerBinding $title $dialog $child.Id $owner
    $confirm=Set-R18MultiImportSelection $picker $folder $names $progress
    if($confirm -isnot [R18Ui.Native+PickerControl] -or $confirm.Id -ne 1 -or $child.HasExited){
        throw 'NATIVE_MULTI_PICKER_CONFIRM_BINDING'
    }
    [IO.File]::WriteAllText((Join-Path $root 'intent.txt'),'intent before submit')
    if($VerifyCloseWait){
        if([R18Ui.Native]::IsOwnedDialogClosed($picker.pid,$picker.owner,$picker.title,$picker.handle)){throw 'NATIVE_PICKER_CLOSED_BEFORE_CONFIRM'}
        Invoke-R18PickerConfirm $picker $confirm $progress
        if($progress.phase -cne 'dialog-close' -or $child.HasExited -or
            ![R18Ui.Native]::IsOwnedDialogClosed($picker.pid,$picker.owner,$picker.title,$picker.handle)){
            throw 'NATIVE_PICKER_NOT_CLOSED_AFTER_CONFIRM'
        }
        [IO.File]::WriteAllText((Join-Path $root 'observed.txt'),'bound dialog closed')
        'CLOSED_BEFORE_OBSERVATION'
    }else{Invoke-R18PickerConfirm $picker $confirm}
    if(!$child.WaitForExit(8000) -or $child.ExitCode -ne 0){throw 'NATIVE_MULTI_PICKER_RESULT'}
    $actual=[IO.File]::ReadAllLines((Join-Path $root 'selected.txt'))
    if($actual.Length -ne 6 -or (Compare-Object $expected $actual -CaseSensitive)){
        throw 'NATIVE_MULTI_PICKER_SHELL_ARRAY_MISMATCH'
    }
    'PASS exactFiles=6 intentBeforeConfirm=True fileOkCount=1'
} catch {
    if($picker -and !$child.HasExited){$null=Invoke-R18CreateCancellation $picker}
    throw ('NATIVE_MULTI_PICKER_PHASE_'+$progress.phase+': '+$_.Exception.Message)
} finally {
    if($child){$null=$child.WaitForExit(21000);$child.Dispose()}
    if([IO.Path]::GetFullPath($root) -ceq $root -and $root.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}
