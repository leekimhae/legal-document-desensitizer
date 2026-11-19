# Definitions only. Source preparation is outside the measured native invocation.
function New-P2TimingNativePlan([string]$ProviderPath) {
 $tokens=$null;$errors=$null
 $text=[IO.File]::ReadAllText($ProviderPath,[Text.UTF8Encoding]::new($false,$true))
 $ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw 'P2_TIMING_READER_SOURCE'}
 $functions=@($ast.FindAll({param($node)$node-is[Management.Automation.Language.FunctionDefinitionAst]-and$node.Name-ceq'Read-P2NativeMetadata'},$true))
 if($functions.Count-ne1){throw 'P2_TIMING_READER_SOURCE'}
 $definition=$functions[0].Extent.Text
 $calls=[regex]::Matches($definition,'\$window=\[Wb08\.P2Recorder\.WindowMetadataReader\]::Read\((?<api>\$Dependencies\.WindowApi|\$windowApi),\$ProcessId\)')
 if($calls.Count-ne1){throw 'P2_TIMING_READER_SOURCE'}
 $definition=$definition.Replace($calls[0].Value,('$window=& $Dependencies.TimingWindow '+$calls[0].Groups['api'].Value+' $ProcessId'))
 . ([scriptblock]::Create($definition))
 $reader=(Get-Command Read-P2NativeMetadata -CommandType Function).ScriptBlock
 $recorder=Join-Path ([IO.Path]::GetDirectoryName($ProviderPath)) 'recorder.ps1'
 $helperAst=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($recorder,[Text.UTF8Encoding]::new($false,$true)),[ref]$tokens,[ref]$errors)
 if($errors.Count){throw 'P2_TIMING_READER_SOURCE'}
 foreach($name in @('Get-P2MetadataClrType','Add-P2MetadataFailure','Get-P2MetadataFailure')) {
  $match=@($helperAst.FindAll({param($node)$node-is[Management.Automation.Language.FunctionDefinitionAst]-and$node.Name-ceq$name},$true))
  if($match.Count-ne1){throw 'P2_TIMING_READER_SOURCE'}
  . ([scriptblock]::Create($match[0].Extent.Text))
 }
 $projection=@{TypeOf=(Get-Command Get-P2MetadataClrType -CommandType Function).ScriptBlock;Annotate=(Get-Command Add-P2MetadataFailure -CommandType Function).ScriptBlock;Lookup=(Get-Command Get-P2MetadataFailure -CommandType Function).ScriptBlock;Store=@{}}
 @{Reader=$reader;Projection=$projection}
}
function Read-P2TimingClock($Context) {
 try {$value=& $Context.Clock} catch {if(!$Context.errorCode){$Context.errorCode='P2_TIMING_CLOCK_ERROR'};throw}
 if(($value-isnot[int]-and$value-isnot[long])-or$value-lt0-or($null-ne$Context.lastClock-and$value-lt$Context.lastClock)) {
  if(!$Context.errorCode){$Context.errorCode='P2_TIMING_CLOCK_INVALID'}
  throw 'P2_TIMING_CLOCK_INVALID'
 }
 $Context.lastClock=[long]$value;return [long]$value
}
function Invoke-P2TimingSegment {
 [CmdletBinding()]
 param($Context,[string]$Name,[object[]]$Arguments)
 if($Context.calls[$Name]-ge1-or$null-ne$Context.active) {
  if(!$Context.errorCode){$Context.errorCode='P2_TIMING_REPEATED_SOURCE'}
  throw 'P2_TIMING_REPEATED_SOURCE'
 }
 $before=& $Context.ReadClock $Context
 $Context.active=$Name;$Context.calls[$Name]++;$record=$null;$values=@()
 try {$values=@(& $Context.sources[$Name] @Arguments)}
 catch {$record=$_;if(!$Context.errorCode){$Context.errorCode='P2_TIMING_'+$Name.ToUpperInvariant()+'_ERROR'}}
 try {$after=& $Context.ReadClock $Context;$Context.timing[$Name]=[long]($after-$before)}
 catch {$Context.timing[$Name]=$null;if($null-eq$record){$record=$_}}
 $Context.active=$null
 if($null-ne$record){throw $record}
 # Preserve zero/one/many pipeline objects without inspecting or formatting them.
 foreach($value in $values){$PSCmdlet.WriteObject($value,$false)}
}
function Invoke-P2TimingAttempt {
 param([int]$ProcessId,[scriptblock]$Query,[scriptblock]$Owner,[scriptblock]$Window,[scriptblock]$Clock,[scriptblock]$NativeReader=$null,$WindowApi=$null,[string]$ProviderPath='')
 $ErrorActionPreference='Stop'
 $context=@{Clock=$Clock;lastClock=$null;active=$null;errorCode=$null;sources=@{query=$Query;owner=$Owner;window=$Window};calls=[ordered]@{nativeReader=0;query=0;owner=0;window=0};timing=@{query=[long]0;owner=[long]0;window=[long]0};ReadClock=${function:Read-P2TimingClock};Segment=${function:Invoke-P2TimingSegment}}
 $total=$null;$other=$null;$started=$null;$returned=$false
 $projection=@{TypeOf={param($value)$null};Annotate={param($record,$detail,$store)};Lookup={param($record,$store)$null};Store=@{}}
 try {
  if($ProcessId-le0-or$null-eq$Query-or$null-eq$Owner-or$null-eq$Window-or$null-eq$Clock){$context.errorCode='P2_TIMING_ARGUMENT';throw 'P2_TIMING_ARGUMENT'}
  if($null-eq$NativeReader) {
   if(!$ProviderPath) {if(!$PSScriptRoot){throw 'P2_TIMING_READER_SOURCE'};$ProviderPath=Join-Path $PSScriptRoot '..\p2-recorder\provider.ps1'}
   try {$plan=New-P2TimingNativePlan $ProviderPath;$NativeReader=$plan.Reader;$projection=$plan.Projection}
   catch {$context.errorCode='P2_TIMING_READER_SOURCE';throw}
  }
  $dependencies=@{
   Query={param($id,$properties)& $context.Segment $context 'query' @($id,$properties)}.GetNewClosure()
   Owner={param($row)& $context.Segment $context 'owner' @($row)}.GetNewClosure()
   TimingWindow={param($api,$processId)& $context.Segment $context 'window' @($api,$processId)}.GetNewClosure()
   WindowApi=$WindowApi
  }
  $started=& $context.ReadClock $context
  $context.calls.nativeReader=1
  try {$null=& $NativeReader $ProcessId $dependencies $projection;$returned=$true}
  catch {
   if(!$context.errorCode) {
    $context.errorCode='P2_TIMING_NATIVE_READER_ERROR'
    try {
     $note=& $projection.Lookup $_ $projection.Store
     if($note-is[hashtable]-and$note.reasonCode-is[string]-and$note.reasonCode-cin@('P2_PROVIDER_METADATA_PID_INVALID','P2_PROVIDER_METADATA_DEPENDENCIES_INVALID','P2_PROVIDER_METADATA_UNAVAILABLE','P2_PROVIDER_OWNER_UNAVAILABLE','P2_PROVIDER_METADATA_TYPE','P2_PROVIDER_METADATA_PID_RACED')){$context.errorCode=$note.reasonCode}
    } catch {} # An optional safe note cannot replace the source failure.
   }
  }
 } catch {if(!$context.errorCode){$context.errorCode='P2_TIMING_NATIVE_READER_ERROR'}}
 if($null-ne$started) {
  try {$ended=& $context.ReadClock $context;$total=[long]($ended-$started)}catch{}
 }
 if($null-ne$total-and$null-ne$context.timing.query-and$null-ne$context.timing.owner-and$null-ne$context.timing.window) {
  $other=[long]($total-$context.timing.query-$context.timing.owner-$context.timing.window)
  if($other-lt0){$other=$null;if(!$context.errorCode){$context.errorCode='P2_TIMING_SEGMENTS_INVALID'}}
 }
 if(!$context.errorCode-and(!$returned-or$context.calls.nativeReader-ne1-or$context.calls.query-ne1-or$context.calls.owner-ne1-or$context.calls.window-ne1)){$context.errorCode='P2_TIMING_CALL_COUNTS'}
 $status=if($context.errorCode){'ERROR'}elseif($total-gt100){'METADATA_TIMEOUT'}else{'OK'}
 [pscustomobject]@{schemaVersion=1;scope='READ_P2_NATIVE_METADATA_ONLY';status=$status;timing=[pscustomobject][ordered]@{totalMs=$total;queryMs=$context.timing.query;ownerMs=$context.timing.owner;windowMs=$context.timing.window;otherMs=$other};calls=[pscustomobject]$context.calls;errorCode=$context.errorCode}
}
