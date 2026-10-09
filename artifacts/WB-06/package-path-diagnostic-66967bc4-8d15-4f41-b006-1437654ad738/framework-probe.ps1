param([string]$InputPath,[string]$OutputPath)
$ErrorActionPreference='Stop'
if($PSVersionTable.PSVersion.Major -ne 5 -or [Environment]::Version.Major -ne 4){throw 'Framework runtime required'}
$inputRows=[IO.File]::ReadAllText($InputPath,[Text.Encoding]::UTF8)|ConvertFrom-Json
$rows=@(foreach($target in $inputRows.paths){
  $row=[ordered]@{path=$target;length=$target.Length;attributes=$null;attributesError=$null;acl=$null;aclError=$null}
  try{$row.attributes=[string][IO.File]::GetAttributes($target)}catch{
    $probeException=$_.Exception;while($probeException.InnerException){$probeException=$probeException.InnerException}
    $row.attributesError=[ordered]@{type=$probeException.GetType().FullName;hresult=$probeException.HResult;message=$probeException.Message}
  }
  try{$probeAcl=[IO.File]::GetAccessControl($target);$row.acl='read'}catch{
    $probeException=$_.Exception;while($probeException.InnerException){$probeException=$probeException.InnerException}
    $row.aclError=[ordered]@{type=$probeException.GetType().FullName;hresult=$probeException.HResult;message=$probeException.Message}
  }
  [pscustomobject]$row
})
$receipt=[ordered]@{at=[DateTime]::UtcNow.ToString('o');formalAcceptance=$false;readOnly=$true;powershellVersion=[string]$PSVersionTable.PSVersion;clrVersion=[string]$PSVersionTable.CLRVersion;environmentVersion=[string][Environment]::Version;probe=$rows}
$result=$receipt|ConvertTo-Json -Depth 5
[IO.File]::WriteAllText($OutputPath,$result,[Text.UTF8Encoding]::new($false))
$result
