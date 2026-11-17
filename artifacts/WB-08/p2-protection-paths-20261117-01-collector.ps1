# Definitions only. Default measurement reads item identity/attributes, never data.
function Read-P2ProtectionPathProperty($Object,[string]$Name) {
 if($null-eq$Object){throw 'P2_PROTECTION_PROPERTY_UNAVAILABLE'}
 if($Object-is[Collections.IDictionary]) {
  if(!$Object.Contains($Name)){throw 'P2_PROTECTION_PROPERTY_UNAVAILABLE'}
  return ,$Object[$Name]
 }
 $property=$Object.PSObject.Properties[$Name]
 if($null-eq$property){throw 'P2_PROTECTION_PROPERTY_UNAVAILABLE'}
 # Reflection propagates a failing ScriptProperty instead of swallowing it.
 return ,($property.GetType().GetProperty('Value').GetValue($property,$null))
}
function Copy-P2ProtectionPathRow($Row) {
 [pscustomobject]@{index=$Row.index;group=$Row.group;groupIndex=$Row.groupIndex;path=$Row.path;expectedType=$Row.expectedType}
}
function Copy-P2ProtectionPathRows($Rows) {
 try {
  if($Rows-isnot[array]-or$Rows.Count-ne865){throw 'ROWS'}
  $safe=[Collections.Generic.List[object]]::new();$offset=0
  foreach($spec in @(@('directory',197,'Directory'),@('file',651,'File'),@('installPin',5,'File'),@('additionalRoot',12,'Directory'))) {
   for($i=1;$i-le$spec[1];$i++) {
    $row=$Rows[$offset];$index=Read-P2ProtectionPathProperty $row 'index';$group=Read-P2ProtectionPathProperty $row 'group';$groupIndex=Read-P2ProtectionPathProperty $row 'groupIndex';$path=Read-P2ProtectionPathProperty $row 'path';$expected=Read-P2ProtectionPathProperty $row 'expectedType'
    if(($index-isnot[int]-and$index-isnot[long])-or$index-ne($offset+1)-or$group-isnot[string]-or$group-cne$spec[0]-or($groupIndex-isnot[int]-and$groupIndex-isnot[long])-or$groupIndex-ne$i-or$expected-isnot[string]-or$expected-cne$spec[2]){throw 'SEQUENCE'}
    if($path-isnot[string]-or$path.IndexOf([char]0)-ge0-or($path-cnotmatch'^[A-Za-z]:[\\/]' -and $path-cnotmatch'^\\\\[^\\/?:]+\\[^\\/:?]+(?:\\|$)')){throw 'PATH'}
    $safe.Add([pscustomobject]@{index=[int]$index;group=$group;groupIndex=[int]$groupIndex;path=$path;expectedType=$expected});$offset++
   }
  }
  return ,$safe.ToArray()
 } catch {throw 'P2_PROTECTION_PATH_SCHEMA_INVALID'}
}
function Get-P2ProtectionPathException($Record) {
 if($Record-is[Exception]){$errorValue=$Record}else{$errorValue=$Record.Exception}
 for($i=0;$i-lt16-and$null-ne$errorValue;$i++) {
  # Preserve denied/drive/provider provenance before peeling generic wrappers.
  if($errorValue-is[UnauthorizedAccessException]-or$errorValue-is[Management.Automation.DriveNotFoundException]-or$errorValue-is[Management.Automation.ProviderNotFoundException]){return $errorValue}
  if($null-eq$errorValue.InnerException){break};$errorValue=$errorValue.InnerException
 }
 return $errorValue
}
function Get-P2ProtectionPathError($Exception,[string]$Stage,[string]$Code) {
 $type=$null;$hresult=$null;$native=$null
 if($null-ne$Exception){$type=$Exception.GetType().FullName;$hresult=$Exception.HResult;if($Exception-is[ComponentModel.Win32Exception]){$native=$Exception.NativeErrorCode}}
 [pscustomobject]@{stage=$Stage;code=$Code;errorType=$type;hresult=$hresult;nativeErrorCode=$native}
}
function Invoke-P2ProtectionPathMeasurement($Rows,[scriptblock]$ReadItem=$null) {
 $ErrorActionPreference='Stop'
 # Validate and copy every scalar before allowing the first injected read.
 $frozen=Copy-P2ProtectionPathRows $Rows
 if($null-eq$ReadItem){$ReadItem={param($Row)Get-Item -LiteralPath $Row.path -Force -ErrorAction Stop}}
 $results=[Collections.Generic.List[object]]::new();$present=0;$missing=0;$unknown=0;$mismatches=0;$attempted=0
 foreach($row in $frozen) {
  $projection=[ordered]@{index=$row.index;group=$row.group;groupIndex=$row.groupIndex;path=$row.path;expectedType=$row.expectedType;exists=$null;actualType='UNKNOWN';actualClrType=$null;error=$null}
  $stage='READ_ITEM';$attempted++
  try {
   $item=& $ReadItem (Copy-P2ProtectionPathRow $row)
   $stage='CLASSIFY'
   if($null-eq$item){throw 'P2_PROTECTION_ITEM_UNAVAILABLE'}
   # Invoke CLR Object.GetType, without consulting provider ToString/getters.
   $clrType=[object].GetMethod('GetType').Invoke($item,$null);$projection.actualClrType=$clrType.FullName
   if($item-isnot[IO.DirectoryInfo]-and$item-isnot[IO.FileInfo]) {
    $projection.actualType='Other';$projection.error=Get-P2ProtectionPathError $null $stage 'ITEM_TYPE_UNPROVEN'
   } else {
    $stage='ATTRIBUTES';$attributes=Read-P2ProtectionPathProperty $item 'Attributes'
    if($attributes-isnot[IO.FileAttributes]-or[long]$attributes-lt0){throw 'P2_PROTECTION_ATTRIBUTES_UNAVAILABLE'}
    $type=if($item-is[IO.DirectoryInfo]){'Directory'}else{'File'}
    if(($attributes-band[IO.FileAttributes]::ReparsePoint)-ne0){$type='Reparse'+$type}
    $projection.exists=$true;$projection.actualType=$type
   }
  } catch {
   $exception=Get-P2ProtectionPathException $_
   # A failing attribute getter or drive is never proof that a path is missing.
   $isMissing=($stage-ceq'READ_ITEM'-and$exception-isnot[Management.Automation.DriveNotFoundException]-and$exception-isnot[Management.Automation.ProviderNotFoundException]-and($exception-is[Management.Automation.ItemNotFoundException]-or$exception-is[IO.FileNotFoundException]-or$exception-is[IO.DirectoryNotFoundException]))
   if($isMissing){$projection.exists=$false;$projection.actualType='MISSING';$projection.error=Get-P2ProtectionPathError $exception $stage 'PATH_NOT_FOUND'}
   else {$projection.exists=$null;$projection.actualType='UNKNOWN';$projection.error=Get-P2ProtectionPathError $exception $stage 'PATH_METADATA_UNAVAILABLE'}
  }
  if($projection.exists-eq$true){$present++;if($projection.actualType-cne$projection.expectedType){$mismatches++}}
  elseif($projection.exists-eq$false){$missing++}else{$unknown++}
  $results.Add([pscustomobject]$projection)
 }
 [pscustomobject]@{complete=($attempted-eq865-and$results.Count-eq865);attempted=$attempted;expectedRows=865;present=$present;missing=$missing;unknown=$unknown;typeMismatches=$mismatches;rows=$results.ToArray()}
}
