$ErrorActionPreference='Stop'
$source=(Resolve-Path "$PSScriptRoot/full-main/完整Main合成Word复敏.docx").Path
$pdf=Join-Path $PSScriptRoot 'full-main/完整Main合成Word复敏.pdf'
$wps=New-Object -ComObject KWPS.Application
$wps.Visible=$false;$wps.DisplayAlerts=0
$doc=$null
try{
 $doc=$wps.Documents.Open($source,$false,$true)
 $text=$doc.Content.Text
 if(-not $text.Contains('王五') -or -not $text.Contains('清原科技有限公司') -or $doc.Tables.Count -ne 1){throw 'Full Main restored Word content/table mismatch'}
 $doc.ExportAsFixedFormat($pdf,17)
 @{application='WPS Writer';version=$wps.Version;source='full-main/完整Main合成Word复敏.docx';normalOfficeParserOpened=$true;pages=$doc.ComputeStatistics(2);tables=$doc.Tables.Count;paragraphs=$doc.Paragraphs.Count;expectedRestoredContentVerified=$true;text=$text;pdfBytes=(Get-Item $pdf).Length}|ConvertTo-Json|Set-Content "$PSScriptRoot/wps-full-main.json" -Encoding utf8
}finally{if($null -ne $doc){$doc.Close(0)};$wps.Quit()}
Write-Output 'FULL-MAIN-WPS-RENDER-OK'
