param([Parameter(Mandatory)][string]$TemplatePath)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$text=[IO.File]::ReadAllText($TemplatePath,[Text.Encoding]::UTF8)
$tokens=$null;$errors=$null
$null=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors)
if($errors.Count){throw (($errors|ForEach-Object{$_.Message})-join'; ')}
. ([scriptblock]::Create($text)) -DefinitionsOnly
$testRoot=Join-Path ([IO.Path]::GetTempPath()) ('wb08-closeout-fixture-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($testRoot)
try{
 $source=Join-Path $testRoot 'source.txt';$destination=Join-Path $testRoot 'copied.txt'
 [IO.File]::WriteAllText($source,'abc',[Text.UTF8Encoding]::new($false))
 $row=Copy-StableFile $source $destination 'runtime/source.txt' 'runtime'
 if(!$row.stable-or$row.before.sha256-cne'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'-or$row.before.sha256-cne$row.after.sha256-or$row.before.sha256-cne$row.copied.sha256){throw 'COPY_FIXTURE_FAILED'}
 $first=Get-PlainTree $testRoot;if($first.files.Count-ne2){throw 'TREE_FIXTURE_FAILED'}
 Initialize-CloseoutDirectoryId
 $id=[R16CloseoutDirectoryId]::Read($testRoot)
 if((Normalize-DirectoryId $id).Length-ne32){throw 'DIRECTORY_ID_FIXTURE_FAILED'}
 [IO.File]::WriteAllText((Join-Path $testRoot 'recovered-mapping.json'),'{}')
 $rejected=$false
 try{$null=Get-PlainTree $testRoot}catch{if($_.Exception.Message-cne'CLOSEOUT_RECOVERED_MAPPING_FORBIDDEN'){throw};$rejected=$true}
 if(!$rejected){throw 'RECOVERED_MAPPING_WAS_NOT_REJECTED'}
 [ordered]@{status='PASS';psVersion=$PSVersionTable.PSVersion.ToString();syntax='PASS';fixtures=4;directoryId=$id;businessActions=0;vmActions=0}|ConvertTo-Json -Compress
}finally{
 $resolved=[IO.Path]::GetFullPath($testRoot);$temporaryRoot=[IO.Path]::GetFullPath([IO.Path]::GetTempPath())
 if(!$resolved.StartsWith($temporaryRoot,[StringComparison]::OrdinalIgnoreCase)-or![IO.Path]::GetFileName($resolved).StartsWith('wb08-closeout-fixture-')){throw 'TEST_TEMP_SCOPE_DIFFERS'}
 Remove-Item -LiteralPath $resolved -Recurse -Force
}
