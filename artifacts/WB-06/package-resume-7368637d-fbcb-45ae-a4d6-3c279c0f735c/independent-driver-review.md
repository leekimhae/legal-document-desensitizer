# WB-06 独立驱动与检查器接口审查

- 审查时间：2026-10-10T08:42:58+08:00
- 审查者：独立子代理 `/root/short_package_driver/runtime_budget_review`
- 范围：本目录 13 个既有文件的静态审查，以及新 checker 的复用构建、步骤、检查点与历史文档接口。
- 结论：`ready-for-root-preflight`；未发现剩余确定阻断。
- 边界：`closed=false`、`formalAcceptance=false`、`productionReady=false`；本记录不是实际包通过收据或最终验收。

## 当前审查文件 SHA-256

| 文件（仓库相对路径） | SHA-256 |
| --- | --- |
| `artifacts/WB-06/package-resume-7368637d-fbcb-45ae-a4d6-3c279c0f735c/run-package-refresh.mjs` | `354853494825a21ef0ed2002f7e5f9d471b1d208122197dd84a4ac2e646a107e` |
| `artifacts/WB-06/package-resume-7368637d-fbcb-45ae-a4d6-3c279c0f735c/run-isolated-short.mjs` | `d164a405a0310d0aaa61012e6e37dc12efe70218644859b93d086a17ed1d8bcd` |
| `artifacts/WB-06/package-resume-7368637d-fbcb-45ae-a4d6-3c279c0f735c/runtime-path-budget.mjs` | `efd227655addba4e43cfecc09476dd5cc0520d1447b89491144873b47edee49a` |
| `artifacts/WB-06/closeout-resume-b067205c-b281-463e-bd18-3532ac71a223/verify-closeout.mjs` | `78d3253ebf5e2fb7dd8a5e5f746ad733befa1bbca6e9305758df9c0cafd19968` |

## 核对结果

1. 驱动 `184–247` 把复用构建绑定到旧 7fea candidate、完整前后源码清单、成功构建步骤、原始构建日志 SHA 和解析结果、固定 canonical ZIP 身份及 13 项旧 raw manifest。新 checker `146–188` 的 EXACT reuse 字段与驱动输出一致，并实际读取六个固定原构建锚。此次独立计算 status、build log、candidate、sources-before、sources-after、previous manifest 六个小文件的 SHA，均与 checker 固定常量相等；未计算 ZIP SHA。既存 candidate-source-proof 继续受旧 protected map 保护。
2. 驱动 `221–226` 要求原失败 owned Temp 和 package root 物理不存在，并保留原失败收据；本次仅审查门禁，未执行该实际检查或清理。`278–305` 对旧普通零字节日志保留原字节、大小与 SHA；JSON、PNG、ZIP 继续要求非空。
3. wrapper 保留既有 createOwnedTestRoot 对象和准确 cache ownership；仅在子进程 exit 0、signal null、根目录只剩准确 cache 时清理。非零、异常或残留保留失败状态与 receipt。驱动 cleanupObserved 默认 false，并要求两份成功收据的实际 absence，不能从正常进程基线推出清理通过。
4. runtime 锁实际为两个 files 数组，共 29,975 项；预算枚举全部路径，拒绝绝对路径、穿越和重复项。按实际 TMP parent、w- 六字符及 wb05-packaged 六字符构造完整路径，当前预测最长 254；260 拒绝。该预算仅覆盖锁定 runtime 文件路径，不证明原生或实际包验收。
5. 驱动 `308–324、371–399` 对 HEAD、完整源码、candidate、driver、wrapper、budget helper 和保护证据进行七个检查点核对。实际包退出 0 后才运行准确十个现有契约文件（并发 1、零失败/取消/跳过），之后调用 verifyCurrentV2Package 并核 selected payload 数量。
6. 最新 checker `328、351–361` 已对齐新 7368 runId 和 actual-package/ten-contracts 两步骤按名称取值；`137–144` 硬绑定全部七个检查点及时间顺序。初次审查发现的旧 runId、三步骤与旧索引阻断现已消除。
7. checker `58–75` 的历史文档例外只在明确允许时核 `54d6d2100edd8e2e8ba6bdefd2045b8157d46742` 的两个固定文档 Git blob 和固定 SHA；其余保护项仍核现地文件。旧 283 项 protected map 不包含这两个文档。新 candidate.protectedMap 保持其现地语义；文档维护的历史例外仅作用于 automatic protected map。
8. candidate.schema 定义提交后字段；驱动实际准入依赖 candidateInput、native 同源码与 reuse 证据断言。rootCandidateCommitted 布尔字段本身不证明这些 artifact 已提交，仍由 root 完成本地提交并生成提交后 candidate。

## 尚待 root 完成的实际门禁

- 完成本地提交，再按提交后 HEAD 和实际完整源码清单生成新 candidate；本记录不代替提交证据。
- root 运行最终纯检查与真实 preflight，实证原失败 Temp absence、原始证据保全、reparse/真实路径检查及实际 ZIP 身份。不得从本记录推断这些检查已通过。
- 依次执行实际包、十个契约和 current V2 验证，检查完整新 raw、两份隔离清理收据、七检查点及源码/HEAD 不变。
- 继续既定最终六门、最终独立证据审查和收口检查；保持 WB-06 本机合成验收与生产就绪边界。

本次未运行 CIM、native、ACL、GUI、实际包、完整验收或长测试，未计算 ZIP SHA，未修改实现或其他文件，未执行 Git 写操作。只读到既存 19/19 纯测试日志；该日志仅说明驱动纯逻辑检查，不能称实际验收通过。仅新增本审查记录，交由 root 纳入本地提交。
