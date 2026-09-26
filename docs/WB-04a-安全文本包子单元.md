# WB-04a 案内安全文本包子单元

状态：用户已批准「案内计算安全文本，再把具名安全产物交给发布作业」的两步边界；本文件限定第一步。它不是 `release.plan` 或 `release.publish` 的接线完成证明。

## 固定输入

`sensitive.publish-safe-text` 沿用 case sidecar 的 AppContainer、案件内作业目录与 `region-input-v1` 文件化输入。Main 必须在案件锁内从**当前已提交事实**形成 OCR 材料、识别回执、律师决定、人工规则及原页身份／摘要，使用现有 `stageRegionInput` 的分块写入和原生身份钉定。小帧 `params.input` 只载 `indexSha256`、`indexBytes`、`indexIdentity`、`releaseId`、`expectedContextDigest`，不载正文、路径或任意文件名；`params.sourceSha256` 必须等于索引摘要。

worker 以固定 `region-input/index.json` 读取同一已授权作业目录，按既有 `_region_index` 重验索引身份、长度、摘要，以及每一页原始 PNG 的身份、长度、摘要与尺寸。索引内的 OCR 文本、块坐标、决定和人工草稿再由 `plan_final_regions` 与 `derive_final_text` 依原文和坐标重算；要求 `publishable` 且 `contextDigest` 与帧中值相等，`sanitize_with_text` 最后清理 Markdown。仅比较调用方给的摘要不算事实验证；「当前」仍由 Main 的案件锁、盘上重读及本次作业绑定保证，worker 不额外读取案件树。

原始文书 ID 是案内 ID，发布文件名只能用 v4 UUID。发布文书 ID 由 `releaseId` 与案内文书 ID 的 UTF-8 长度定界输入计算 SHA-256，设置 UUID version／variant 位得到确定性的 v4 形状；同批碰撞拒绝。此映射只用于发布文件命名，不改变 OCR 决定的原始坐标。

## 固定产物

worker 先在内存算完并核对每个 Markdown 和报告的 UTF-8 字节数均不超过 `agent_index.MAX_FILE_BYTES`（1 MiB），再只写作业目录内的 `publish-safe-text.tmp/documents/<发布文书ID>.md` 与 `safety-report.json`。安全清洗后文书可以是 0 字节。全部文件写完、刷盘并逐文件读回核对摘要后，单次改名为 `publish-safe-text`；已存在目标具名拒绝，不覆盖。终端回执只含 `releaseId`、`contextDigest`、`reportDigest`、各文件固定相对名／字节数／SHA-256，不含正文、绝对路径、OCR 内容或原始文书 ID。未拿到完整终端回执的临时目录只能由 Main 的作业清理机制核验后回收，不能当作发布输入。

Main 通过 NativePathBroker 按回执逐文件复核原生身份、长度和摘要；发布作业授权只向这些**安全产物**与已提交的内容寻址安全 PNG 逐项授予只读 ACL。publisher worker 在实际读取时再次核对身份和摘要，并重算计划三摘要；它不读取 `region-input`、原件、映射或源 OCR 文本。发布作业的暂存名钉定为 `rootKey-jobId`，与撤权及重启恢复的定位规则一致。

## 当前实现边界

两步包的案内生成、Main 文件绑定、逐文件发布授权、publisher worker 读入与原子引擎调用均已落地。普通撤权对安全 PNG 有界扫描、逐对象清 SID 并复扫；原路径缺失或身份漂移时保留日志并具名报 `PATH_RECOVERY`。单文件超过 1 MiB 或总项数超过 512 由现有发布预算具名拒绝，不能截断安全页。

`release.plan` 仍返回 `PREVIEW_NOT_CONFIRMED`，`release.publish` 仍未接通。案内安全文本作业会写内部临时包，不能拿它直接冒充只读计划；律师预览确认见证、计划的一次性 releaseId 与三摘要重算、发布结果的独立指针观察须在同一案件锁内接入后才可开放写入。当前 `withPublicationLock` 缺少生产见证验证器时会关闭，且在调用 publisher 前会再次核对见证；现有原语及下层验收不构成 WB-04a 整体完成证明。
