# DEV-MIGRATION-E-20261029：E 盘迁移后环境检查

检查日期：2026-10-29（Asia/Shanghai）。检查起点：主目录提交 `30fe3e65`。

**结论：项目可读取、现有桌面编译产物可启动，但当前开发环境和普通文档解析通道不完整，不能确认软件全功能正常。** 本次只检查并记录，没有重装依赖、重建候选包或修改应用代码。缺少迁移前完整快照，不能据此断言每项缺失均由迁移造成。

## 路径与范围

- 实际主目录：`E:\CodexData\Projects\2026案件脱敏软件`。
- 原目录 `C:\Users\29628\Desktop\2026案件脱敏软件` 为 Junction，仍指向该 E 盘目录。
- `.codex` 与 Codex 运行时缓存旧位置也保留指向 E 盘的 Junction；Git 登记的 21 个工作目录均存在。这里只核对目录存在，不代表所有历史工作树都通过功能或 Git 完整性检查。
- 对活跃源码、启动配置和工具目录的定点搜索，未找到含原用户名或旧项目名的硬编码路径。历史文档、旧回执和模型载荷没有做全库替换。
- 根依赖目录 205 个、Demo 依赖目录 1,413 个链接均保留旧 C 盘绝对目标。当前依靠 Junction 兼容；删除或重命名旧入口会使这些链接失效。

## 已确认的问题

| 问题 | 当前证据 | 影响 |
| --- | --- | --- |
| 根依赖命令入口和安装元数据缺失 | `node_modules/.bin`、`node_modules/.modules.yaml` 不存在；pnpm 提示依赖与锁文件不同步 | `pnpm dev`、`pnpm start`、`pnpm typecheck`、`pnpm lint` 均退出 1，分别找不到 electron-vite、tsc 或 oxlint |
| 部分传递依赖不完整 | 根依赖 205 个链接中 13 个失效；涉及 Babel 包目标；直接导入 electron-vite 因缺少 `picocolors/index.js` 报 `ERR_MODULE_NOT_FOUND` | 仅恢复命令入口不足以恢复构建链，需要按锁文件核对和恢复依赖内容 |
| MarkItDown 独立运行时缺失 | `.runtime/markitdown-0.1.7` 不存在，锁定的 4,211 个文件均缺失；真实激活返回 `MARKITDOWN_RUNTIME_INTEGRITY`、退出 1 | 普通文档解析无法通过运行时完整性门禁 |
| 工具版本偏离项目固定值 | 当前 Node `24.22.1`、pnpm `11.25.0`；项目要求 Node `24.19.0`、pnpm `11.19.0` | pnpm 有 engine 警告，构建复现条件不同；本次没有证据证明该版本差异直接导致上述缺失 |

根目录 12 个、Demo 35 个直接依赖的包元数据均存在且版本匹配；这一检查不能证明传递依赖及包内文件完整。Demo 的 1,413 个链接本轮未发现失效。

## 本次验证

| 检查 | 结果 | 能证明的范围 |
| --- | --- | --- |
| 通过 E 盘路径直接运行两套嵌入式 Python | 通过，均为 3.12.10；基础自检通过 | Python 可执行文件和基础库可加载 |
| MinerU 锁定文件清单 | 25,764/25,764 存在且大小一致 | 未做全文件 SHA-256；不等于模型推理通过 |
| MinerU 关键库导入与小运算 | torch、pypdfium2、PIL、mineru、transformers 导入通过；CPU 张量求和为 6 | 未加载模型或执行完整 OCR |
| 现有 `out` 桌面启动烟测 | 退出 0，输出 `t01.1-ready`、production 模式 | 从 E 盘加载现有窗口；独立临时用户数据和工作区；没有重新构建或执行案件全流程 |
| 定向 Python 契约、导航、原生路径代理与 Sidecar 协议测试 | 原生 Windows 权限下 27/27，退出 0 | 仅所列定向范围 |
| Demo 测试 | 81/81，退出 0 | Demo 自动化测试 |
| 绕过缺失命令入口，直接调用已安装 TypeScript | Node/Web 两个配置均退出 0 | 当前源码可完成类型检查；正常 pnpm 入口仍失败 |
| 直接调用已安装 oxlint | 退出 0；70 条既有告警 | 无 lint 错误，不表示无告警 |
| `pnpm schema:check` | 退出 0，15 份 IPC Schema 一致 | 契约导出一致 |
| 本次证据验证用例 | 8/8，退出 0；验证记录、原始输出和来源绑定 | 不会把已知失败或有限烟测提升为整体通过 |

首次受限环境定向测试为 16/27 通过、11 失败，原因包含 Junction/rename 的 `EPERM` 和 .NET `FileLoadException`。保留首次失败后，在原生 Windows 权限下复验同组用例，27/27 通过；这些失败不能算作已经确证的迁移缺陷。

## 后续处理顺序

1. 保留现有 C→E 兼容 Junction。对根依赖目录先备份，再使用项目固定 Node/pnpm 与现有锁文件恢复命令入口、元数据和缺失依赖，不升级版本。
2. 从受信任的现有离线制品或完整工作树恢复 MarkItDown 独立运行时，逐文件按 `references/markitdown/runtime-lock.json` 核验。`wb08-rg64-current-14` 中同名运行时目录存在，但本次没有核验它可以作为恢复来源。
3. 恢复后复验正常 pnpm 入口、真实普通文档解析与相关原生链，再建立新构建绑定并测试。不得沿用本次旧 `out` 烟测作为新包验收。
4. 若要取消旧 C 盘入口，先重建所有绝对依赖链接并检查 Git/Codex 工作树路径；确认无引用后另行处理。

## 证据、复验与限制

- [机器可读检查记录与原始输出](../../artifacts/DEV-MIGRATION-E-20261029/checks.json)。包含 8 份检查来源 SHA-256，以及检查前 24 个已有 tracked 改动/删除的字节绑定。
- 新增 [证据验证测试](../../artifacts/DEV-MIGRATION-E-20261029/verify-evidence.test.mjs)。在项目根运行 `node --test artifacts/DEV-MIGRATION-E-20261029/verify-evidence.test.mjs`；随后运行 `node --test tests/product/project-navigation.test.mjs` 校验文档入口。
- 本次原始日志与独立烟测现场保留在 `.task-work/migration-e-20261029/`；主要原始命令和测试输出同时写入机器可读记录。
- 未运行全量产品回归、完整 OCR、正式案件流程、离线重建或干净机验收；历史失败、WB08/WB09 和生产门禁保持原状态。未同步 GitHub。
