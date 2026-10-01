# WB-04a A-min 落地与验收

日期：2026-10-01。依据：[耗时诊断与优化方案](WB-04a-耗时诊断与优化方案.md) §3-A；用户本轮仅授权改动 1/2/3，A-full 留待单独评估。

## 实现范围

`case-controller.ts` 在每次 `withReleasePlanSnapshot`／`withPublicationLock` 内建立独立 Map，仅缓存经过 schema 与摘要校验的 `region.final-plan` 结果，键沿用 `region.payload` 的 canonical SHA-256。readiness、prepare 前段，以及 plan 路径准备阶段的独立 final-plan 读取透传同一 Map。

`manual.state`、`regionFinalInputInLock` 每次照常读取；`verifyReleasePlanJob` 的 after 回查与首次／锁末 `previewWitnessInLock` 均不接收 Map，继续重算。没有跨锁、跨请求或跨 plan/publish 缓存，没有改发布作业、拒绝码或摘要计算规则。

类型与方案等价修正：方案建议的 `Map<string, Awaited<ReturnType<typeof finalPlanInLock>>>` 与函数缓存参数形成 TypeScript 循环引用（TS4109／TS7023）。落地改为同一契约导出的 `Map<string, FinalRegionPlan>`，函数显式返回 `Promise<FinalRegionPlan>`。

## 作业数量与收益边界

| 每个无漂移动作 | 改前 final-plan | 改后 final-plan | manual/input 读取 | 按 22 秒/作业估算 |
| --- | ---: | ---: | ---: | ---: |
| release.plan | 6 | 4 | 6，未缓存 | 约 44 秒 |
| release.publish | 5 | 4 | 5，未缓存 | 约 22 秒 |

数量来自执行实际控制器函数的行为测试，改前先观察失败，再验证改后。当前 `withPublicationLock` 没有 plan 路径为设置 finalContextDigest 而增加的独立 final-plan 读取，因此发布路径实际为 5→4；不能把方案的统一“44 秒/动作”当成当前两条路径的实测墙钟收益。

## 已完成验证

- 新增 `release-locked-plan-cache.test.mjs`：改前 4/10 通过、6/10 预期失败；改后 10/10 通过。两条路径各重复两次，验证缓存不跨锁、canonical 同输入命中、任一 payload 字段变化不命中、异常／无效 schema／无效摘要不入缓存。安全文本作业中漂移仍拒 `SENSITIVE_RELEASE_PLAN_STALE`；锁末漂移仍含 `IMAGE_STALE`／`PREVIEW_STALE`，发布回调未进入且清理完成。
- 相关 12 文件检查：116/116，通过且无取消／跳过；包括上述10测、material-path、pointer-intent、publication-lock、plan-controller、plan-job-cleanup、cleanup-priority、IPC window report/budget、preview-witness、真实 manifest/readiness 边界及回归登记。
- 本机权限 `pnpm build`：exit 0，包含 Main／Renderer 两项类型检查；`pnpm build:native`：exit 0。
- `pnpm lint`：exit 0，有既有警告；`pnpm schema:check`：exit 0，15 份契约。未因依赖状态警告重装依赖。
- 并行改写后的现版本只读复验：两项 `pnpm typecheck` exit 0；上述相关文件加项目导航共 13 文件、119/119，无失败／取消／跳过。它不替代受源码绑定门禁阻断的正式窗口或 7 项原生复验。

## 正式窗口运行与未收口项

正式 `run-release-ipc-window.mjs`，runId `03e8887c-2aa9-47da-bf51-93ea25493518`：发布阶段 12/12、重启阶段 18/18，两个子进程业务检查通过；总生产器 **exit 1 / failed**，原因是运行期间以下五份其他源码发生变化，前后绑定不一致：

- `desktop/electron/release/release-discard-controller.ts`
- `desktop/electron/release/release-pointer-intent.ts`
- `desktop/electron/release/release-recover-engine-session.ts`
- `desktop/native/SidecarHost.cs`
- `desktop/shared/sidecar-contract.ts`

`case-controller.ts` 与本轮构建产物的前后绑定一致，但不能把业务子检查通过称为正式窗口通过。失败报告位于 `artifacts/WB-04/release-ipc-window-03e8887c-2aa9-47da-bf51-93ea25493518.json`；现场 `.wb04a-release-I9c4W2` 按官方失败规则保留，Native／案件权限日志均为 0，相关验收进程已退出。没有改写报告哈希，也没有回退上述其他改动。

额外发布边界 50 测中 43 通过、7 测在沙箱 native broker 返回 `PATH_IO`；在源码基线明确前暂不重建宿主或重跑这三份原生测试。沙箱 esbuild 读取项目目录拒绝已经通过本机权限构建解决。本轮正式验收尚未收口。

## 独立审查与限制

独立只读审查未发现 Critical／Important 问题。测试中的额外 `policy`／`scan` 字段仅证明完整 payload 参与哈希，不能证明真实 policy／scan 漂移；实际生产路径仍每次执行这些输入的校验。取消、真实图片文件身份和发布产物字节一致性不由10个缓存纯测试证明。

本轮仅收口 A-min 优化。旧 adoption/cancel、包内 IPC/UI、完整回归等报告绑定改前控制器或构建，保留为历史证据；不手改其哈希，不由本轮结果宣称 WB-04a 整体已完成。
