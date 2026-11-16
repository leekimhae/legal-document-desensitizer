# R16 宿主准入交接

任务 `WB08-VM-ACCEPTANCE-20261113`；新 run `full16-20261116-01`。当前用户授权第16次完整R4、桌面新输出 `WB08虚拟机输出-R4-20261113-第16次`，首错停、不自行开17。历史未开16记录保持原字节。授权来源另见 `approval-source.json`，属于父代理转达登记，未伪造用户逐字引文。

本准备不执行客机、VM/RPC、产品、OCR或业务，没有创建任何 once。原入口为 `C:\PaddleCandidate-05\CaseRedactor-Paddle\start-portable.cmd`；Paddle05五项文件pin及完整ZIP身份不变。普通小李session1、PS5.1/STA、Restricted/五scope Undefined/进程策略变量空、原完整flags、断网守卫保持。

本次已经完成：

- `test-preflight.mjs` 的本机纯函数、PS5.1按实际UTF-8 scriptblock路径解析、名称/目录/旧身份/策略/顺序守卫。日志 `host-preflight-unit-tests.log`。它不替代客机执行。
- `run-preflight.ps1 -PlanOnly` 对实际 `.task-work/r16-preparation/bridge.mjs --preflight` 整表预检及本轮scope/run/round/table/source-manifest绑定，见 `host-preflight-plan.json`。完整表预检在读取session/status、创建preflight-transport.once或任何RPC之前。
- `freeze-host-evidence.mjs before`：4315文件、74,818,122B；其中四个原R15根精确913文件。含R15结果、运行ZIP、旧once、工作源码、宿主修复归档/源码/测试。基线 `protected-host-evidence-before.json` SHA256 `5f1219bcdd861d6cc8f4e194b5a5f2a30deb4810b9ab250bb269c4e508326254`。

Root 后续须按实际连接状态执行：

1. 本轮新表最后冻结后再运行 `run-preflight.ps1 -PlanOnly`；若表或source manifest变动须重新读全表，不写旧once。正式专用准入入口是同目录 `run-preflight.ps1`，只能由Root在本轮已授权范围内调用。本agent没有调用它的live分支。
2. 客机准入将按SHA读旧R15 `preflight-binding.json` 的76项，以及旧 `tool-checks\r15-preflight-context-20261116\frozen-directories-annex.json` 的5项，逐项读回ID/SDDL。旧R15输出root/正例/负例三项ID/SDDL取自真实存档 `protection-before-case.json`，再与当前客机比较。
3. 所有旧标准输出根、正例/负例及发布根、UUID工作区动态发现后并入冻结集；旧15 results目录及context工具目录同样纳入。此前未存档的新发现目录ID只由当次客机读取；本机没有为它们填造ID，也不预写PASS。
4. 新R16输出必须尚不存在，产品/候选进程必须为0、所有网卡Disconnected、Paddle05五pins准确。普通prestart `prestart-offline.ps1` 已进入新表精确 `ui prestart-offline preflight/prestart-offline.ps1`；须真实普通PS5.1/STA/session1执行。管理员准入目录读取不能替代普通入口证明。
5. 保存真实 `preflight-binding.json` 和普通上下文原件后，才用 `node test-preflight.mjs --evidence`。该真实证据模式还要求 `preflight-connection/ordinary-context.json` 与既有context证据schema一致；不得仅为通过测试伪造适配记录。
6. 完整表、普通prestart、全部准入成功后由唯一新start入口独占产品once。按十步原顺序运行，首错停；结束后由Root运行 `node freeze-host-evidence.mjs after` 生成唯一后检，核原913精确成员与所有4315文件大小/SHA均未变。目录/证据不移动、改名或归档。

边界：本次未签业务/离线/正式G-full/WB09通过，也未执行任何真实客机验证。目录ID/SDDL覆盖明确枚举根，不声称穷尽所有历史后代文件或完整原生ACL/job清理。
