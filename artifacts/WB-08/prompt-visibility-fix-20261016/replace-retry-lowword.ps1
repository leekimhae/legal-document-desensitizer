function Invoke-RepairNativeReplace([string]$Source,[string]$Destination) {
 [IO.File]::Replace($Source,$Destination,[NullString]::Value)
}
function Replace-RepairFile([string]$Root,[string]$Source,[string]$Destination,$SourceFingerprint,$DestinationFingerprint) {
 for($attempt=1;$attempt-le4;$attempt++){
  Assert-RepairRoot $Root;Assert-RepairProcesses $Root
  foreach($path in @($Source,$Destination)){
   $full=[IO.Path]::GetFullPath($path)
   if(-not[StringComparer]::OrdinalIgnoreCase.Equals($full,$path)-or-not$full.StartsWith($Root+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'TARGET_SCOPE'}
   Assert-RepairPlain $path
  }
  Assert-RepairFile $Source $SourceFingerprint;Assert-RepairFile $Destination $DestinationFingerprint
  try{Invoke-RepairNativeReplace $Source $Destination;return}catch{
   $io=$_.Exception
   while($io-and$io-isnot[IO.IOException]){$io=$io.InnerException}
   if($null-eq$io-or($io.HResult-band65535)-ne1175-or$attempt-ge4){throw}
   Start-Sleep -Milliseconds (100*$attempt)
  }
 }
}
