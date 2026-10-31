# WB08 收尾执行记录（2026-10-31）

- 用户顺序：最终集成审查 → 唯一顶部按钮真实批次 → 独审 G → G 正式通过才同版完整回归 → DESKTOP-86A9ATK/干净机/WB08/WB09。
- 主目录起点：06c3ddf5；保留原 25 项 tracked 改动/删除，不推送。
- 最新观测工具：W2 `E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件`，af0f776d。
- 业务源码：已创建的独立 `wb08-batch-observation-01/2026案件脱敏软件`，7b59e84c，禁止重建现场清空预算。
- 初始配置 SHA：960d7e8daef07f3c9c5b39acd1c03608b4e32a65fe568749275dacc8c27054d0。
- 当前历史 G：目标机及 E-QUAL-02 均 NOT_REPRODUCED；本诊断集合为一 PDF 加三 TXT，不能自动替代原 G 四格式。
- 初审：配置中的 out、runtime、node_modules、Electron 实物缺失；marker/materials/run 未创建。旧收据不作为当前可执行证明。
- 验证：原控制纯测 119/119。首次从主目录运行有 cwd 依赖失败，原日志保留；改在原 W2 运行后通过，不改测试。
- 独审 P2：UI executeJavaScript 和封存截图的悬空等待缺收束；另外需补真正关闭后的 journal/lease 快照。
- 必要恢复：五 runtime 按旧闭包全量 raw 核验；29 非 exe out 按原 hash 复制、三 Python 精确 Git 原件、四 Native 在独立根重建；Electron 74 文件已找到原清单；裸依赖仅 zod。
- Ruling：保留缺失现场的审查原件和所有旧收据；恢复同一既有工作树，不换根重置一次标记；仅恢复绑定的可信资产，未实跑前重新形成配置/源码/构建/工具闭包。
- 三项并行准备：gate_audit 编写 runtime 恢复守卫；binding_audit 编写最小产物/Electron/zod 恢复守卫；ui_deadline_fix 编写 UI 有界失败和关闭后检修复。各自独立文件；Root 独占配置、Git 和唯一实跑。
- 状态：最终集成审查尚未通过；真实批次 0；不运行原 G、不跑完整回归、不冻结。
