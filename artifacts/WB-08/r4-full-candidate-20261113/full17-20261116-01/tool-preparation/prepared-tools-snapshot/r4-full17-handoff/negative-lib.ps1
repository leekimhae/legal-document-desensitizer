. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$CaseLabel='WB08-VM-R4-20261113-负例'
$PublishParent=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08虚拟机输出-R4-20261113-第17次\负例'
$ExpectedRoot=Join-Path $PublishParent '02_Agent脱敏材料'
function Get-R17NegativeMaterial {
 $manifest=Read-StepJson (Join-Path $Bundle '版本与素材清单.json')
 $items=@($manifest.materials|Where-Object {$_.role -ceq 'negative' -and $_.path -ceq 'materials/negative/07-损坏输入-负例.pdf'})
 if($items.Count -ne 1){throw 'R17_NEGATIVE_MANIFEST_ITEM_NOT_UNIQUE'}
 $file=Join-Path $Bundle $items[0].path
 $info=Get-Item -LiteralPath $file
 if($info.Length -ne $items[0].bytes -or (Get-StepHash $file) -cne $items[0].sha256){throw 'R17_NEGATIVE_SOURCE_DIGEST_DIFFERS'}
 [pscustomobject]@{name=$info.Name;source=$file;bytes=$info.Length;sourceSha256=$items[0].sha256}
}
