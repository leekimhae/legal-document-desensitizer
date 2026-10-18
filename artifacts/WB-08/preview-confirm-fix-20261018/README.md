# WB08 预览确认提示修复：补丁工具准备

已准备 Main 补丁构包工具与安装器回归脚本，并按已验证源码 `20b56243bff53b72ff29b73a6261448e18130cbd` 生成 `finalized=false` 草案。工具及草案纯测试 17/17 通过、无跳过；未运行安装器、未执行 native / OCR / 模型、未修改实际便携目录、未定稿、未生成交付 ZIP。

基线固定为 T 已安装 OCR 完整性修复后的 C3 清单：

- 清单 SHA-256：`4ccf966b7a0cb8fd927cfa49f8e19619be67815e8d64a10630486bb3a5199ae1`
- 保留 runtime 来源：`c3a96dd0770094fec36cf60e9a99ec94c4d29831`
- 本地基线视图：`C:\Users\29628\Desktop\2026案件脱敏软件\.task-work\WB08-OCR-PERF-01\base-patch-view-c3`
- 该视图只含补丁所需的 112 个文件，不是完整运行包。

工具将新构建的四个 Main 文件家族映射回 C3 既有路径，使用 JavaScript 语法树同步改写 import 引用。它拒绝缺失/重复/额外 chunk 家族、未闭合相对依赖、计算型动态 import 和新增外部模块。除四个 Main、使用说明及清单自身外，所有 C3 清单条目必须保持完全相同。Python、MineruHost 与性能试验源码均不在 payload 内。

使用说明会追加本次预览确认提示的修复范围，说明保留现有工作区及已发布版本、无需重新解析；不宣称 OCR 提速或图片遮挡精度已经修复。清单及说明的合计字节数通过固定点迭代重算。

准备回归脚本及 C3 基线 pins：

```powershell
& 'C:\Users\29628\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\build-repair.mjs' --scaffold
```

收到已验证且已提交的 Main 源码与冻结构建输出后，生成 `finalized=false` 草案：

```powershell
& 'C:\Users\29628\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\build-repair.mjs' --prepare --source-head '<40位已验证提交>' --source-root 'C:\Users\29628\.codex\worktrees\wb08-batch-ux-capacity\2026案件脱敏软件' --build-main-dir 'C:\Users\29628\.codex\worktrees\wb08-batch-ux-capacity\2026案件脱敏软件\.task-work\WB08-PREVIEW-CONFIRM-01\build\main'
```

`draft-receipt.json` 分别记录 Main 来源提交、构建文件指纹/路径映射及保留的 C3 runtime 清单和前置 pins。它不把最新源码提交中的未发货 Python 性能修改冒充为 T 安装目录。构建是否实际从这份冻结源码执行，仍须由主任务的真实构建日志独立绑定；本工具只做输入一致性与草案字节检查。

仅纯工具测试（不运行安装器）：

```powershell
& 'C:\Users\29628\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' --test 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\builder.test.mjs'
```

已生成草案后的实际字节/闭包/基线复算测试另见 `draft.test.mjs`，可与上述工具测试一并传给 `node --test`。当前草案有 6 个 payload、106 个 C3 前置文件，清单为 30,449 项 / 3,847,362,547 字节；Main 四文件映射后，仅 window chunk 的实际字节变化，两个 acceptance chunk 及 index.js 与 C3 相同。

安装器测试留给主任务允许的检查阶段，不能把“脚本已写好”记作“安装器验证通过”：

```powershell
& 'C:\Users\29628\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' --test --test-concurrency=1 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\repair-bundle\apply-repair.test.mjs' 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\replace-retry.test.mjs'
```

合成安装器测试目标只能在本任务 `.task-work\WB08-PREVIEW-CONFIRM-01\installer-tests` 内。运行时会进行真实 Windows 原子替换/junction 等操作，必须与主任务 native 作业串行调度。本轮尚未运行。

本工具没有 finalize / ZIP 发布入口。主任务仍须完成真实包流程、安装器回归、失败回滚、ZIP 成员与 CRC/大小/SHA 回读等针对性验证后单独定稿；整体功能、正式验收、分发及生产门禁保持未提升。
