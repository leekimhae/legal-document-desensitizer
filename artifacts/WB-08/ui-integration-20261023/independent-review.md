# WB08-UI-INTEGRATION-20261023 独立只读复核

复核结论：在下述范围内未发现新的构包阻塞问题。本记录不代表全部测试通过、WB-08 功能验收、干净环境验收或 WB-09 冻结资格。

复核对象为 build-source-binding.json、staging-receipt.json、zip-receipt.json、package-probes/package-self-check-exit.json、production-window/receipt.json，以及其引用的实际源码、候选目录、ZIP 和四张截图。

- 候选目录：C:\Users\29628\Desktop\2026案件脱敏软件\releases\portable\WB08-UI-20261023\法律文书脱敏助手-便携版
- ZIP：C:\Users\29628\Desktop\2026案件脱敏软件\releases\portable\WB08-UI-20261023-software-only.zip
- 外部绑定源码提交：f5e6498a2c079ab46a7e9dd421ffe7ad0d48ef39；UI 提交：104a42ac1ff7e55b1fd317fe39ac96cd812482a6。

## 实查结果

1. 81 项构建输入的当前摘要和指定 Git 对象均与记录相符，提交与工作树换行差异按记录区分；7 项构建产物、7 份依赖 manifest、构建配置及构建日志摘要相符。依赖安装结构与锁的既有警告保留，不宣称重新安装或完整依赖代码认证。
2. 源包清单 SHA 与 staging 记录相符；候选清单 SHA 为 807585020a4f22b03a5cbfcdfb6f1f90fc8856bcdaafb71513b2d7db37e740be，与 staging、ZIP 回执及 ZIP 内清单原始字节一致。清单条目差异限定在 renderer 和使用说明；清单自身同时更新。30,442 项其他载荷条目不变。
3. 独立读取 ZIP 中央目录确认 30,449 个唯一成员、唯一正确根目录、成员集合与候选清单精确一致，解压总量 3,847,381,633 字节，ZIP 大小 2,446,628,590 字节。两个 renderer 验收入口未混入。
4. 下列 20 个关键成员由标准 zipfile 抽读，读取会校验成员 CRC，并另比较字节数/SHA 与候选清单；ZIP 内容与候选目录字节一致。Main、preload、native、Python 样本与旧源包字节相同。新命名 renderer 不要求在旧源包中存在；其中旧有 index-pw1gFk_b.css 字节不变。
5. 本审查未重做全 ZIP 哈希或全体 4 GB 载荷哈希。ZIP SHA-256 5a828e6dd4a7ab0ddfd882732e72a19e542ac213e9ee8c058cafc8c545706297 取自本轮已完成逐成员验证的 zip-receipt.json，不冒充独立第二次全哈希结果。

## 20 个抽读成员

- out/main/chunks/acceptance-material-DlOrjlWm.js
- out/main/chunks/acceptance-ocr-Bm_jXmpm.js
- out/main/chunks/window-CRgHVNod.js
- out/main/index.js
- out/preload/index.js
- out/renderer/assets/index-C96D3Qye.js
- out/renderer/assets/index-pw1gFk_b.css
- out/renderer/assets/styles-BOxm9Eay.css
- out/renderer/assets/styles-Dmp4pNmv.js
- out/renderer/index.html
- package.json
- 使用说明.txt
- out/native/SidecarHost.exe
- out/native/MineruHost.exe
- python-core/desensitizer_core/sidecar_worker.py
- python-core/desensitizer_core/mineru_worker.py
- python-core/desensitizer_core/markitdown_adapter.py
- python-core/desensitizer_core/publish/agent_access.py
- python-core/desensitizer_core/publish/agent_index.py
- .runtime/python/python.exe

## 真实窗口和自检范围

已查看 import.png、recognize.png、review.png、publish.png，确为候选新 UI 的四个空案页面；实际视口均为 1184×741，回执记录无横向溢出。生产脚本从候选包 Electron 启动实际包入口，清除开发 renderer 环境，使用独立 profile；Main/preload/index.html 摘要与当前候选匹配。窗口进程正常退出，退出码 0。

脚本通过 location.hash 切页，并调用真实 preload 的 workspace.status，返回 workspace=null。它没有完成点击导航按钮的人工旅程，也没有建案、导入、解析、复核、发布、签署、授权或恢复业务链。rendererResources=[] 不能作为独立资源加载证明。四张空案截图不算 WB-08 功能验收、全尺寸/DPI验收或干净机验收。

自检回执 exitCode=0、timedOut=false，原始日志含 PORTABLE-SELF-CHECK-OK；只证明本开发机候选的包内成员、运行时及固定扫描自检范围。

## 证据边界与审查方法失败

- sourceCommitVerification 明确为 caller-supplied-unverified-by-staging，源码与构建关系由外部 build-source-binding.json 单独提供；不将 staging 成功等同于自身验证源码提交。
- 使用说明已加新 UI 候选声明，明确下方旧 T09.3 验收/实测文字属于历史信息，不证明新候选通过。
- 候选仍为 software-only；未合并旧通知附件，旧 inflection 完整 ZIP 合成任务继续暂停。functionalAcceptance、formalAcceptance、cleanEnvironmentVerified、distributionAllowed、productionReady 沿各回执保持原未通过状态，不提升门禁。
- build-binding-initial-failure.json 保留 Git clean-filter/混合换行检查方法失败；未将其改写成产品结果。
- 本审查首次使用仓库旧 tools/portable/zip-read.mjs 抽读时，因该读取器只取 32 位 localOffset、不解析 ZIP64 偏移而出现 ERR_BUFFER_OUT_OF_BOUNDS。随后改用标准 zipfile；这是审查读取器兼容性限制，不是新包损坏证据。
- 首次 zipfile 抽读脚本误要求新命名 renderer 在旧源包存在，因旧包无 index-C96D3Qye.js 而退出。修正为区分新增成员与旧同名成员后完成上述抽读。这是审查比较方法错误，不是源包缺件或产品回归。
- 独立复核没有修改产品、候选、ZIP 或历史证据，没有运行 native 测试；本记录是本次复核的新增文档。

## 全量回归接续

保存本记录时全量仍在运行；上级最新通知进度为 case-engine integration 的 17 jobs recovery，尚无整套终态。本审查不高频轮询、不启动第二轮测试。

已见的 3 项失败已另行定点核对，分别是 T07.5 agent_access.py、T02.4 path-grant-service.ts、T06.4 decisions.py/decision-journal.ts 的历史来源绑定失配；上述源码按测试 LF 口径与 e918e709 基线相同。它们必须计入本轮实际结果，不能忽略或回填历史摘要。已知 MarkItDown 旧离线 manifest 与当前 markitdown_adapter.py 漂移也保留为预检事项，是否实际报错以本轮日志为准。

等待全量完成后，再按完整输出补充分组及当前结果；本记录不声称全量通过。
