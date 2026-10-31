# G04 控制器复用与最小适配独审（执行前）

结论：G03 的一次性控制结构可以复用，旧控制器与旧 facts 不能原样用于 G04。建议在绑定独审决定后，以修复提交 `dfe9f486feb7b93861dbcb953db14a9431309856` 建立新独立 source 场景，保持原 generation 配置和原 G/lifecycle/proof 不变，并在 G 前补齐下述单行 full 测试分类声明后提交，最终 scene HEAD 另行固定。本文不是准入或执行许可；未执行 admit、claim、init、G、UI、full、应用或 Native，未修改旧记录或产品代码。

当前只读事实：W2 HEAD 为上述 dfe9，tracked clean。对 7b59e84c 的 business scopes 精确 diff 只有 `M desktop/electron/sidecar/supervisor.ts` 与 `A tests/product/sidecar-prepare-drain.test.mjs`。两文件已审 raw SHA 分别为 `f9593ae1d9b488842beeb2ae2f4d88dedecae2d9261957b5d8ad9339830695dc`、`714236ade7a72b8f4d95faefbaf9746bdcac51bfab9e68ed5b7200ea38735309`。不能用主目录整体版本替代 W2：主分支另有历史业务差异。

补充分区审查：独立只读枚举原三 TEST_ROOTS 得到467个测试文件、MEMBERSHIP认领466个；唯一未认领项为新增 prepare-drain，missing=[]，overlap声明有效。`tools/regression/categories.mjs` 在单元类别增加这一项是最小且收紧覆盖的改动，无须改 TEST_ROOTS、KNOWN_RED_REGISTER、overlap 或 closing check。原 full runner 的 --plan 分支不启动测试，persist在plan模式直接返回、不写full产物。Root已另行保留原 --plan 的8/9红结果。正式 G 必须在该单行声明及必要操作日志提交之后，绑定最终 scene HEAD；最终7b→scene业务差异应恰为supervisor、新test、categories三项，不能硬钉dfe9为最终HEAD。外部控制守卫放在artifacts，不引入另一个未认领的product测试。

W2 的 `artifacts/WB-08/RG64-20261024/generation-01` 已存在，不能再次 init、清空或覆盖。旧 S 的 generation 和 G03 失败现场同样保留。`desktop/electron/acceptance-generation.ts:9-11,221-233` 与 `tools/acceptance/generation-lifecycle.mjs:8,58-61,108-113` 均硬绑定 generation-01；改 JSON 为 generation-02 会被原接口拒绝，并侵入验收契约。因此最小适配是**新物理 source root 内首次生成原逻辑 generation-01**。新 source root、record/temp/once 路径仍待 Root 固定，本文不生成含占位路径的 runnable spec。

## 1. 可保留的控制结构

- `qualification.mjs` 的显式 `--admit/--run --spec --spec-sha`、惰性 import、固定 Node/Git/CSC、parent execArgv/NODE_OPTIONS/test-context/SystemRoot 检查及 child environment 清理。
- `validateSpec` 的 exact keys、唯一控制 pin、固定原命令和预算；仍仅允许 init 与原无 flags G，不能增加 retry、profile/timeout/output override 或 UI/full 命令。
- `qualify:64-82` 的顺序：read-only preflight → 外部 once 的 `wx`/fsync/readback → prepare → 原 init 一次 → 原 G 一次 → 原 owning reader + assertCurrentContention → 外层结果。`--admit` 不 claim。
- once 被消费后，即使 prepare/init 失败也不能自动重试；init 失败时 G=0，G exit2 为 NOT_REPRODUCED，非0/signal/launch error/reader拒绝均失败保留。原失败不能通过改名状态、清 marker 或换输出重跑。
- `readPlain` 的稳定读、临时目录 ownership identity、日志 `wx`、child start/close 原始绑定、原件前后 pin 检查与成功仍等待独审的状态。

## 2. qualification.mjs 必需的最小替换

应复制为 G04 新文件，不编辑 G03 原件。重点接口：`EXPECTED:7-9`、`validateSpec:23-37`、`validateFacts:43-50`、`preflight:52-62`、`qualify:64-82`、`realIo.checkSource/prepare/launch/readProof:96-114`。

| 绑定 | 必需适配 |
| --- | --- |
| identity / paths | G04 id、recordRoot、sourceRoot、sourceCommit=上述分类声明提交后的最终scene HEAD、spec/once/execution/temp-owner/result 的新固定路径。所有实际路径先 canonical realpath 核对；不得指回旧 S/W2 输出或 G03 once。 |
| generation | 保留原 `generation-01` 和 `artifacts/WB-08/RG64-20261024/generation-01`，只在新 source root 解析；新物理目录必须不存在。 |
| authorization | 新授权原文/范围及新 raw pin，formalG=1、init=1、uiDiagnostic=0；旧 G03 授权只能作为历史保护证据，不能充当 G04 授权。 |
| commands | 仍为 `generation-lifecycle-cli.mjs init --root <SOURCE_G04>` 与 `run-sidecar-contention.mjs` 无 flags；固定 cwd=新 source root，两个 CLI 必须来自同一 source root。 |
| source / repair | 固定最终scene HEAD；保存dfe9修复基线、7b→scene的exact three-file business diff、两项已审raw SHA、仅一条新增分类声明及相关scope tree identity，拒绝任何第四项business变化或脏源码。 |
| facts / controls | 新 G04 facts/verifier/self-control pin，不能机械换 G03 SHA；资格日志与 once 同时绑定新 spec raw SHA。 |
| preservation | 保留原 C01/marker/config/ZIP；再增加 G03 once/spec/execution、原 generation/残留与封存 manifest/ZIP 的固定 pin。存在的旧标记是受保护证据，新 fresh 检查仅检查 G04 路径。 |
| budgets / result | 保留一次 G、UI=0、无 retry；结果继续 GPassed/full/WB08/WB09=false，直到另有真实独审决定。 |

## 3. admission-readonly.mjs 必需重建的事实链

该文件多数 helper 可复用，但 `SOURCE_ROOT/RECORD/HEAD`、profile identity、freshness 与 provenance 常量都和旧 S7b 场景耦合。

- `sourceFacts:38`：对新 canonical root 固定最终scene HEAD、exact scopes、tracked clean/untracked empty，并记录上述三项业务差异及dfe9修复基线；不是接受任意“修复分支”。所有 git 调用使用固定 Git 和清理后的 GIT_* 环境，避免 standalone collector 与 outer checkSource 的环境语义不同。
- `validateFactsHeader:29`、`expectedFreshness/fresh:39-40`：G04 kind/id、新 once/temp/execution、物理新 generation 与无 `.t04.2-contention-*`。逻辑 generation-01 不变。
- `runtimeChain/runtimeVerify:55-58`：旧 receipt 的 `targetRoot/sourceCommit/targetIdentity` 属于 S7b，不可直接改标签复用。新场景若独立复制相同 payload，需真实新 target stats/exact sets/independence 及新 copy/validation receipt。旧 manifest/epoch可作为明确标识的 payload来源证据，不能冒充新 target 验证；最终代码scene HEAD与payload来源7b分别说明。保留原五roots、30144文件、6120074386B、99 pins及锁约束，不以链接/硬链接共享旧现场来跳过隔离。
- `verifyCurrentAdmissionFacts:63`：新 source root 的 **owning `out/`** 必须精确33件且逐项绑定同 source/build/config。原 G/Native 读新 root/out；静态 candidate03 位于主 taskroot，旧 S/W2 out 或其旧 receipt 不能直接改 root 后视为新 build。新构建/经独立核验的恢复路线由 binding 审确定，不能修改旧 out 或旧 receipt。
- `zod:64`：若沿用“仅 zod/828”最小执行依赖，需新 plain independent target 与真实 provenance；旧 S target pins不能直接换路径。若新场景依赖布局不同，必须先明确、钉死与独审，不能放宽为任意 node_modules。
- `closure/readOwningBindings/verifyCurrentAdmissionFacts:42-54,65`：重新读取新 owning 126 sources + 5 binaries、source/binary/raw 三个 hash 域和当前完整性表；原 core G/proof/coordinator/Native/fixtures 应与 7b 完全相同，supervisor 的新 raw/LF SHA应体现在当前闭包。不能把旧 G03 `originalCurrentBindings` 原样挪入新 facts。
- `pathBudget:29,65-66` 以及 qualification.validateFacts：旧 `maxUtf16=235` 是旧绝对路径的结果。新 root 固定后用原 `assertContentionPathBudget` 重新投影并固定新结果；严格最大259不变。拒绝选用导致超限的长 root，不得抬上限或缩改原内部结构。
- `verifyPreserved:59`、collector:66：新授权与历史 G03 保护区分；新 runtime/build/zod receipt 路径和实际 pin 全部重绑定，不能保留指向旧 G03/S7b 的 owning target。无需重复约6GB hash时，沿用已证实 raw 来源 + 当前 identity/exact sets 的方式须保留明确限制。

固定工具可以继续沿用已审 Node24.19.0/Git/系统 CSC 的实际 pin（CSC系统硬链接例外仍仅原 path/size/hash）。CIM四名称空进程 guard要在真正 claim 前重新查；旧空快照和 ACCESS_DENIED 不能代替当前成功查询，不能擅自杀占用进程。父级 Node 注入、原配置 a75d pin、构建原配置194ccb pin、child cwd/argv/temp owner 与无 app/UI 预热的边界都应保留。

## 4. 保持原规格与 full 的阻断关系

原 `tools/acceptance/run-sidecar-contention.mjs`、worker/capture、`sidecar-contention-generation.mjs`、proof/coordinator/ACL observer、Native 与 lifecycle 接口不需业务改动。四格式、v4、60秒真实 prepared、双 ACE、同一普通 job 的两段严格 >30 且 <120 秒、重叠、业务与清理及 parent/worker 闭包都不变。新 supervisor 只改善超时安全收束，不能承诺 G04 会通过；新场景与准备读盘的缓存状态也不能改写成冷读性能结论。

旧 qualification **没有 full 启动接口，应继续保留这个边界**。只有 G04 原 CLI exit0、当前 owning reader/proof接受、原件封存绑定一致，并经过新的正式独审 PASS，才可进入用户已条件授权的同版本 full。`readerProofAccepted=true` 或 `QUALIFICATION_PASSED_PENDING_INDEPENDENT_REVIEW` 均不够。full 的后续入口另行绑定同一 source HEAD/business hashes、配置、产物与 generation，不能切到主分支版本或重新编译成另一版本。G失败、exit2、缺证、独审未通过均不启动 full；不消费 UI 预算。

## 5. 必需适配/复验的文件与反例

新建 G04 `qualification.mjs`、`qualification.test.mjs`、`admission-readonly.mjs`、`admission-readonly.test.mjs`、authorization/spec/facts 与相应真实 scene/runtime/build/zod provenance；旧四文件只作来源。不要求改原 G 或产品。

原资格测试的显式CLI/raw pin/固定source与profile/once先于prepare/init/G/admit无写/现存场景拒绝/init失败/exit2/失败不重试/reader拒绝/parent环境/temp owner/原件保护均需保留。新负例至少覆盖：旧S/W2 root或7b/dfe9冒用最终HEAD、静态candidate taskroot或旧out/旧receipt冒充owning out、超出三项允许business diff、非已审supervisor、缺失full分类声明、旧generation/once被复用、旧授权/旧facts/旧路径预算、配置或profile被改、runtime新target身份未验证、G非0或reader/独审未通过却试图full。

本次只读审查没有运行这些测试，也没有生成 operative spec、做准入或消费执行预算。Root确定新 scene 与 binding 路线后，应对最终固定路径/pins的控制器、tests和事实再做新鲜独审，然后才可 claim。

审阅来源 raw pins：G03 qualification.mjs 20811B / `56f8ec6b0b02a86bac73b1565106439274c00cbfa3b88c1785b92cb08bff68ec`；admission-readonly.mjs 25219B / `b94f14b4a10b79945c8717876e1cc6075c520003fe8ea5dda3b889c17879ecbc`；qualification.test.mjs 16667B / `f64ab42161958d277e97c0c9708ea00bf2e16b253dc85dae3eb33ece7e10a7a5`；admission-readonly.test.mjs 6343B / `68dc304a0dfe8b4061d3b1d2b45cb917290d818efcff6b6846aea753d05ea79d`。
