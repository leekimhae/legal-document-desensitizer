# WB08 五次上限与复测执行计划

> **For agentic workers:** Use superpowers:subagent-driven-development；Root 汇总验证、日志与本地提交。

**Goal:** 按用户“继续推进，两项阻塞是你自设的，限制次数太少，可以控制在5次”，解除自设的一次额度与空运行时目录误阻断，并继续实际VM测试。

**Spec:** 本文用户原指令及下述边界。解释为总计最多5次：旧d843计第1次，剩余最多4次。用户本次已授权继续，无须逐次重新询问；每次仍留证、先诊断失败再决定下一次。

**Architecture:** 保留legacy单次模式和旧消费文件；新manifest用attemptLimit=5、attemptNumber=2..5，单run attemptBudget仍为1。宿主按scan固定编号追加独占ledger并核前序，不覆盖旧账或用runId重置额度。Guest预留标记同步按编号分开。空根检查仅接纳已知普通非重解析且内容为空的runtime目录；未知/有内容/旧案件仍拒绝。

**Tech Stack:** 既有Node.js QA工具、PowerShell5、固定Electron44.1.1候选。

## Global Constraints

- 不改候选产品、七合成输入、生产超时、普通桌面权限、安全属性与离线验收状态。
- 旧d843/0466准备档案、旧once/ledger原字节保留；最多5次包含旧失败，不新增无限重试。
- 本地测试不消费真实预算；真实消费先Git封存，再唯一提交并观察原任务。
- 使用现有checkout；既有dirty保留。所有本轮改动经相关验证、更新操作日志并本地commit，不push。

## Review Focus

- 第6次/同run重复/并发占位/缺前序/账本漂移均拒绝。
- Legacy批准不升级5次；五次批准必须来自当前原始用户指令且绑定本次manifest。
- Guest固定编号marker不因新UUID绕开，旧marker不删除。
- preboot已知空runtime可用；非空、重解析、文件、未知目录不可用；postboot既有规则保持。
- 历史归档测试绑定历史字节；不以当前源码漂移篡改旧通过证据。

## Tasks

- [x] A：host-budget/host-adapter与相关测试，先RED后GREEN；预算连续编号与本地封存闭合。
- [x] B：policy/main的manifest、receipt、Guest marker与空runtime规则；先RED后GREEN。
- [x] C：合并相关验证、独审、文档/本地提交；生成新run与入口包，普通权限实际测试第2次。
- [x] D：观察自然终态并收回结果；通过则收口本阶段，失败则在余下额度内诊断后推进，保留未验门禁。

## Progress ledger

- 初始HEAD c50f9a8a；旧ledger SHA cceac7023d30a680da1f1d296a9f4baeeb1b4564ea651076a9681bcaceb291f5，旧run d8434752-3f46-4f49-828e-ca6ae05f81bb。
- Ruling：采用五次总额包含旧失败，用户授权继续已覆盖本轮动作；不给旧记录翻绿，不另加逐次确认。

- A/B完成：51 Guest + 26 Host + 39 integration + 4 navigation = 120相关测试通过；独审阻断0。新99e2包与清单已准备，尚未消费第2次。

- 第2次已消费/封存80572c64，原任务自然退出/清理完成，identity QA误报导致业务0。失败原字节保全，旧两账独审与Git一致。
- 第3次前修复严格productName/version和有界错误，移除QA运行中切页；页面返回未覆盖。57项Guest回归通过，新run d889111f等待部署执行，剩余3/5。

- 第3次d889实证文件启动跳过package元数据，0案/OCR，已3/5且收尾完成；51086658封存账a7af，原证据保留。
- wrapper目录启动修复经实际PS5计划与固定Electron双分支复现，产品Main根定位未变。新4号af522b62待部署，剩余2次，页面返回/整体验收未通过。

- 第4次实际越过入口、正案6件中5件成功；扫描在模型加载阶段1114，回退无文字层，负案未开始。自然终态及清理原证已收，已用4/5，仍未通过导入解析整阶段。
- 普通Torch依赖对照再现c10.dll/1114；预备但未安装微软签名VC14.52。第5次待系统前置变更与依赖对照恢复后使用，前序账c700，保留本次案件及失败证据。
