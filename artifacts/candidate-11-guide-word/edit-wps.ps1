$ErrorActionPreference='Stop'
$source=(Resolve-Path "$PSScriptRoot/window/粘贴复敏.docx").Path
$target=Join-Path $PSScriptRoot 'samples/实窗粘贴复敏-可编辑核验.docx'
$target=[System.IO.Path]::GetFullPath($target)
if(Test-Path $target){throw 'Proof target already exists; do not overwrite'}
$wps=New-Object -ComObject KWPS.Application
$wps.Visible=$false
$wps.DisplayAlerts=0
$doc=$null
try{
 $doc=$wps.Documents.Open($source,$false,$false)
 if($doc.Tables.Count -ne 1){throw 'Expected one editable table'}
 $before=$doc.Content.Text
 $doc.Tables.Item(1).Cell(2,2).Range.Text='合成姓名甲（可编辑核验）'
 $range=$doc.Content
 $range.Collapse(0)
 $range.InsertAfter("`rWPS 独立编辑并另存成功。")
 $doc.SaveAs2($target,16)
 $doc.Close(0);$doc=$null
 $doc=$wps.Documents.Open($target,$false,$true)
 if(-not $doc.Content.Text.Contains('可编辑核验') -or -not $doc.Content.Text.Contains('独立编辑并另存成功')){throw 'Independent edit readback failed'}
 $doc.ExportAsFixedFormat((Join-Path $PSScriptRoot 'samples/实窗粘贴复敏-可编辑核验.pdf'),17)
 @{application='WPS Writer';version=$wps.Version;source='window/粘贴复敏.docx';readWriteOpened=$true;editedTableCell=$true;appendedParagraph=$true;reopenedReadback=$true;tables=$doc.Tables.Count;paragraphs=$doc.Paragraphs.Count;output='samples/实窗粘贴复敏-可编辑核验.docx';text=$doc.Content.Text}|ConvertTo-Json|Set-Content "$PSScriptRoot/wps-edit-proof.json" -Encoding utf8
}finally{if($null -ne $doc){$doc.Close(0)};$wps.Quit()}
Write-Output 'WPS-EDIT-SAVE-REOPEN-OK'
