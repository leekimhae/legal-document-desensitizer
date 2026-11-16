# WB08 宿主调用表与启动前预检

任务 `WB08-HOST-PREFLIGHT-20261116`。本次仅宿主工具修复，原R15证据/195件源码/once原样保留；没有第16次授权。

`planning.mjs` 为真实调用和空跑共用参数解析、UUID实际名称规划、大小写碰撞检查及完整清单/调用表守卫。`runtime.mjs` 的action及transport直接用规划名称；附带文件相互重名和占用实际UUID命名空间仍拒绝。

唯一首启为 `start.mjs`：整表预检 → 授权/轮次/摘要绑定 → 独占wx写once → 调度原普通启动脚本，替代历史会话内联once写法。普通bridge拒绝直接启动start.ps1；其他bridge及正常重开入口同样先验全表，原案件、PID、六材料、依赖/SHA与业务顺序守卫保留。

`build-repair.mjs` 先逐项核原195份源与快照，再复制15个checked包装、附件及canonical工具；只创建新目录，已存在即拒绝。库、原始受检leaf、历史样例及宿主准备脚本明确分类排除；旧bridge仅以 `.frozen.txt` 保留。stage-step03独立宿主准备脚本未作为业务调用，也未执行。

最终副本 `.task-work/wb08-host-tool-fix-20261116-03/` 含218文件清单、302固定调用（149传送调用）和19受限回读格式。fetch拒绝任意路径覆盖；时间戳标签取小写，由Windows大小写不敏感匹配原文件。最终收集ZIP/报告按同轮成功回执推导精确路径，核ZIP大小/SHA和报告内容后独占复制。

项目根命令：

```powershell
node .task-work/wb08-host-tool-fix-20261116-03/bridge.mjs --preflight
node .task-work/wb08-host-tool-fix-20261116-03/bridge.mjs --dry-run ui create-positive .task-work/wb08-host-tool-fix-20261116-03/r15-control/resume-create.ps1 .task-work/wb08-host-tool-fix-20261116-03/r4-full15/action-create-positive.ps1
node .task-work/wb08-host-tool-fix-20261116-03/start.mjs --dry-run
```

空跑在binding/会话/凭据、mkdir、stage、input、claim、once、RPC或进程前结束，仅输出JSON。当前副本固定 `HOST_ONLY` binding + `HOST_REPAIR_ONLY` table，单改授权也不能执行冻结R15工具。获批新轮次须另作run、源码/客机路径/依赖及manifest完整重绑定和实际准入，本次未实现或验证该工作。字段一致性不证明重绑完成。

前两个修复副本及中间失败保留，不用于调度。证据、ZIP和回滚范围见[报告](../../../docs/verification/WB08-宿主名称与启动前预检修复-20261116.md)。
