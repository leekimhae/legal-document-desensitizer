# G04 binding preparation — read-only review

结论：现有静态33件候选完整，但还不是原G可直接执行的安装根。建议由Root新建managed worktree，固定ref `dfe9f486feb7b93861dbcb953db14a9431309856`，然后在其物理canonical根独立准备运行时与全新out/gen01。旧W2、S、build01/02/03和G03记录均不改。

## 当前实物证据

- W2 HEAD dfe9f486、tracked status为空；现W2 `out/` 与 `artifacts/WB-08/RG64-20261024/generation-01/` 均已存在，因此不可原位覆盖。该ref的Git树在这两个路径均无tracked成员，新的干净checkout本身可提供fresh out与fresh gen01。
- 成功产物位于 `E:/CodexData/Projects/2026案件脱敏软件/.task-work/ISOLATION-ROOT-20261031-03/candidate/out`，本次只读逐件复核33项bytes/SHA256全部匹配收据。收据 `E:/CodexData/Projects/2026案件脱敏软件/.task-work/ISOLATION-ROOT-20261031-03/build-record-01/receipt.json` SHA256 `30ff5247ff38b4c11360682d1302c80216ecbf992de8c1e74ccf8d1b5ac87802`。其sourceRoot是W2，不是未来G04根。
- 两份Native完整性表的全部相对源pin已对当前W2逐件raw核过；未读运行时payload：SidecarIntegrity.cs 57条、SHA256 `61aa42f41627f757416329d08bf3cad818588a8a1de413d82933b7ff9d1e8c88`；MineruIntegrity.cs 13条、SHA256 `29048ff570012485ed84b418a1eff18d98ecf2bd01c21b6b5e3bb479bcbd6827`。它们要求安装根里的对应Python/reference/tool字节精确匹配，Git归一化clean不能替代raw相等。
- runtime旧验证收据 `E:/CodexData/Projects/2026案件脱敏软件/artifacts/WB-08/closeout-20261031/recovery/runtime-restored-01/validation.json`（SHA256 `85842149e3dec71edf3634e0cb868cf0e61296fe233c1be7a8bd4cbc712d36b1`）绑定旧S/7b：30144文件、6120074386B、5根、99 artifact pins。raw manifest为 `E:\CodexData\Projects\2026案件脱敏软件\artifacts\WB-08\closeout-20261031\recovery\runtime-restored-01\raw-manifest.json`，既有pin `88df8ace64ff10ba3b35aade281fc1ca85068bfdec94091cb745b5a5e9517056`。它是donor provenance，不是新根的target-identity收据。

## 原G真正入口与Native重编约束

- 原命令仍为 `tools/acceptance/generation-lifecycle-cli.mjs init --root <G04_ROOT>`，随后同一根/cwd以固定Node运行无flags的 `tools/acceptance/run-sidecar-contention.mjs`。此处只是接口说明，未执行。
- run-sidecar-contention.mjs:13–23 fork固定worker；worker:1–18调用capture；capture-sidecar-contention.mjs:10–17直接import TS的WorkspaceStore/SidecarService/MineruService/NativeHostTransport。原G没有位于33项内的独立out/main G入口，也不启动Electron UI。33产物中原G实际校验的是3个Native exe及2份完整性表；修复后的supervisor通过TS owning graph进入G。
- sidecar-contention-generation.mjs:68–85固定读 `<G04_ROOT>/out/native/`，并核其完整性表对应源raw；没有改输出目录或运行时根的CLI逃生参数。
- 同文件112–115在唯一G流程内用原3 builders向私有scratch编译，再逐字节比较当前out的5项Native成员。`pin-pe-volatile.mjs:94–108`的seed含绝对源identity。因此W2 Native直接搬到新根会与新根scratch编译不符。必须至少在新根重编原3Native；完整fresh33构建提供更直接、可审的版本闭合。SecretPrompt为33候选第四exe，需独立显式构建；原electron-vite插件默认只构建3个。

## 最小准备动作（Root另行实施）

1. 新managed worktree固定dfe9；选择足够短的物理实际路径，所有父链plain，不使用C盘映射/junction别名作为G sourceRoot。核HEAD、business tracked/cached clean、business untracked空，以及out/gen01/G04 once/temp/execution全fresh。contracts/acceptance/current-generation.json继续原generation-01、原allowlist和profile；不为重用旧目录修改这些原契约。
2. 构建阶段可临时把新根的构建依赖连接到已锁定的main构建依赖，但不得把它当最终生产依赖闭合。原配置SHA194ccb保持，固定Node24.19/3602、CSC、SystemRoot及esbuild pins；各缓存/TEMP/日志只到新任务路径。新root/out为空时，原native插件写其默认out是安全的；先显式构建SecretPrompt，再按原配置main→preload→renderer完成33项并出新root/newHEAD收据。不要复用runner03的固定W2/sourceRoot或固定task03目录。
3. 最终node_modules采用独立plain zod4.5.4的828件固定pins；原G03 admission要求node_modules精确只有zod。若用过临时构建junction，只撤销已确认的新alias本身，再独立复制生产zod；不删除共享依赖目标，不改W2。
4. 从已有raw验证donor独立复制5个runtime根，COPYFILE_EXCL并保全目录集、逐件bytes/SHA与新target身份/nlink证据。不能junction/symlink或hardlink runtime：SidecarHost.cs:135–143拒reparse、nlink!=1、最终路径不等，VerifyTree:147–155还拒额外文件/目录。旧S runtime不能移动、重命名或修改。
5. 为新G04写独立外部authorization/spec/admission/controller及一次marker。用新root、新dfe9 HEAD、新build receipt、新runtime target manifest/epoch、新zod provenance替换旧7b/S绑定。保留G03/C01旧pins为preservation inputs，绝不改旧once/授权/config。

## G03外部适配点

- qualification.mjs:8–9、24–57：EXPECTED.id/root/HEAD/record/temp/once/result/generation路径、授权pin、admission/spec/control pins与freshness；G04必须独立新文件，旧G03固定7b的控制器不能直接执行。
- admission-readonly.mjs:10–20、29、39–66：SOURCE_ROOT/HEAD/RECORD/config pin、source facts、build sourceRoot与33pins、runtime receipt/manifest/epoch identities、zod828路径和准确集、源闭包、PDF/3fixture、路径预算、CIM快照。旧runtimeChain明确要求targetRoot=S及7b，不能仅改header或把它冒充新target。
- G03 header的sourceClosure=131、maxUtf16=235来自旧场景。新G04按相同owning代码重算实际closure与纯路径projection并绑定，不盲抄235；最大允许259与原格式/阶段条件不变。全链统一一种canonical实际路径表示，避免先前E:/与E:\字面比较接缝。

## 实际admission仍待核的范围

- 新根实际HEAD/clean/独立父链；原profile、coordinator、capture、proof、ACL observer、fixtures/PDF generator、generation allowlist和原规格均保持，source闭包必须含修复supervisor。
- 新root当前33 raw产物与新build收据闭合；新Native两完整性表与新root所有相对源raw相符；G内scratch重编仍是原工具、无timeout/host/run/delay注入。
- donor的现状与既有raw proof/精确集相符；新复制runtime必须有独立bytes/hash/target身份与目录集证明。旧S的inode/ctime无法用于新根。既有donor可用stat/identity复核避免额外重读其6GB，但新target的复制验证不能仅靠旧收据改路径；具体copy-and-verify方案须Root另审。此审查未对6GB重新散列。
- fresh gen01与G04专属once/temp/result全不存在；启动前四Native进程CIM完整且空、无ambient Node hooks、固定Node/CSC。此审查没有运行CIM或任何Native探针。
- 唯一G仍须原四格式、prepared原60秒、同普通job两段>30且<120秒、时序重叠、双ACE、完整父子终态与清理；exit0后仍须原reader/inspector及独审正式接受。未接受前full不得启动，不能以新静态构建或TIMEOUT安全收束修复代替G。

本次只读文件/源码/收据复核；仅新建此review。没有创建worktree、复制依赖或运行时、编译、init、产品/Native/probe/G/UI/full执行。
