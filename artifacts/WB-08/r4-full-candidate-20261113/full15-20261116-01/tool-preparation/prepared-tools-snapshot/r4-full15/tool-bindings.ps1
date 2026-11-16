$files=@(foreach($name in @('out/main/index.js','out/preload/index.js','out/renderer/index.html','便携清单.json')){
 $file=Get-Item -LiteralPath (Join-Path $Install $name)
 [ordered]@{path=$name;bytes=$file.Length;sha256=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}
})
[ordered]@{install=$Install;files=$files;utc=[DateTime]::UtcNow.ToString('o')}
