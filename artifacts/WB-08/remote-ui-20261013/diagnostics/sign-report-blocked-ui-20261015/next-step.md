# T原案签署报告拒绝：只读取当前发布版本

当前发布版本17bfe905-f281-42bd-8c3a-c7badd2115ec，签署返回SENSITIVE_SIGN_REPORT_BLOCKED。保留当前窗口和发布版本，不重复签署、重新发布、重跑解析或修改报告。

在 **T电脑** 打开普通PowerShell，粘贴以下命令。命令只读取案件配置并打开已发布版本的文件夹，不修改案件或版本文件。

```powershell
$wb08Config = Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces\6c0b6283-3d31-4ec1-addc-cdc81b1176fc\00_任务配置'
$wb08Pointer = Get-Content -LiteralPath (Join-Path $wb08Config 'current.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$wb08ConfigFile = Join-Path $wb08Config ('versions\{0:D8}.json' -f [int]$wb08Pointer.revision)
$wb08Case = Get-Content -LiteralPath $wb08ConfigFile -Raw -Encoding UTF8 | ConvertFrom-Json
$wb08Published = Join-Path $wb08Case.publishRoot 'versions\17bfe905-f281-42bd-8c3a-c7badd2115ec'
Invoke-Item -LiteralPath $wb08Published
```

从打开的文件夹发送这两个原文件：

- `safety-report.json`
- `manifest.json`

若命令报错，保留并截图错误，不改路径、不搜索全部材料、不重建案件。无需发送映射、密钥、原件或整个案件。报告的reportDigest是移除该字段后规范化内容摘要，与文件原字节SHA-256不同；只发送原文件，不手工改字段或重新保存JSON。
