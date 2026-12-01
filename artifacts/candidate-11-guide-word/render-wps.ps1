$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/samples").Path
$wps=New-Object -ComObject KWPS.Application
$wps.Visible=$false
$wps.DisplayAlerts=0
$rows=@()
try {
  foreach($file in Get-ChildItem $root -Filter '*复敏.docx' -File) {
    $document=$null
    try {
      $document=$wps.Documents.Open($file.FullName,$false,$true)
      $pdf=Join-Path $root ($file.BaseName+'.pdf')
      $document.ExportAsFixedFormat($pdf,17)
      $rows+=@{name=$file.Name;application='WPS Writer';version=$wps.Version;readOnlyOpened=$true;paragraphs=$document.Paragraphs.Count;tables=$document.Tables.Count;pages=$document.ComputeStatistics(2);text=$document.Content.Text;pdf=(Split-Path $pdf -Leaf);pdfBytes=(Get-Item $pdf).Length}
    } finally {if($null -ne $document){$document.Close(0)}}
  }
} finally {$wps.Quit()}
$rows | ConvertTo-Json -Depth 6 | Set-Content "$PSScriptRoot/wps-render.json" -Encoding utf8
Write-Output ('WPS opened and rendered '+$rows.Count+' DOCX documents')
