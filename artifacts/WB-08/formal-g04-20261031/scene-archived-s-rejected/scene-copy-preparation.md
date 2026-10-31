# G04 runtime 复制器准备交接

仅准备工具与纯测试；本审查者没有执行实际 `--check`、`--copy`，没有读取或修改新物理场景。Root 已完成来源提交，最终 `TARGET_HEAD` 钉死为 `22642772a40daa7119657db4a26029c430c7acb0`；runtime 主体及该 HEAD 单行绑定已由非作者 binding_audit 复审 PASS，实际检查与复制由 Root 独占。

历史未绑定阶段明确使用 `UNBOUND_FINAL_HEAD` 拒绝执行，工具/测试/说明/准备JSON原字节在 `scene-before-head-bind/` 保留。早期 `scene-copy-preparation.json` 是该历史时点记录，不改写成最终状态。

- 唯一实际 CLI：固定 Node24.19 执行 `scene-copy.mjs --check` 或 `scene-copy.mjs --copy`，不接受路径、重试等附加参数。入口按 realpath 识别 C/E 别名，冷导入不启动准备。
- donor：`E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件`，HEAD7b59e84c；target：`E:/CodexData/Projects/WB08G04-20261031`，最终 HEAD22642772（dfe9 修复基线加 regression-membership 与操作日志提交）。允许普通独立仓库，不要求 linked worktree；两边都必须 canonical/plain、完整真实 HEAD 且业务 scope clean。
- 输入原件固定为旧 `runtime-restored-01/raw-manifest.json` 21553020B/SHA88df8ace...、`original-directories.json` 8034184B/SHAed3f5fa8...、`validation.json`3961B/SHA85842149...。实际manifest的 targetIdentity 是本次 donor S 的历史身份；不会错用 current14 的 sourceIdentity。历史ctime不强等同，但当前每次读取/复制及最后全体身份逐项稳定。
- 根集合与大小固定：python35/22501299、markitdown4211/189289963、wheelhouse35/71240144、mineru25764/3230830454、mineru-artifacts99/2606212526。总30144文件/6120074386B；目录原四根exact，最后根仅由99个原pin父路径推出 models/wheels 两目录，并同时验证原validation的2目录证明。648个0B文件验证真实空SHA。
- `--check` 只读闭合元数据、原件pins、两边Git/freshness、源树exact files/dirs、当前源身份与Windows ReparsePoint；**不重hash 6GB，不宣称payload已验证**，不创建任何目录或收据。
- `--copy` 内部先逐件stream SHA256验证完整source，源/目标freshness再次核后才建立独立output和fsync的wx claim；之后新建.runtime，COPYFILE_EXCL独立复制，每件source/target再次stream hash、singlelink和独立inode核验，最后exact files/dirs/Windows reparse/Git/pins/所有当前identity再核。无需事先执行一次重复payload哈希的外部plan。
- 所有runtime文件哈希按stream读取；COPYFILE_EXCL不共享文件，不跟随目标链接、不覆盖。检查到已存在.runtime或本次output即拒绝。失败保存claim、failure.json、partial target，不删除、不回滚、不自动重试。故障记录含最后尝试logical及已完整验证复制数。

输出仅在 `formal-g04-20261031/runtime-copy-01/`：

1. `claim.json`：来源、目标、HEAD、固定pins及完整source prehash身份摘要。
2. `raw-manifest.json`：`{schemaVersion:1,files:[{logical,bytes,rawSha256,sourceIdentity,targetIdentity}]}`，每个身份含bytes/dev/ino/mtimeNs/ctimeNs/nlink/kind。
3. 成功 `receipt.json`：新rawManifest pin，30144/6120074386/99、5roots及目录数量/来源，sourcePrehashVerified/sourcePosthashVerified/targetPosthashVerified/sourceBeforeAfterStable/targetPlainIndependent，全执行计数0。
4. 失败 `failure.json`：`FAILED_PARTIAL_NO_RETRY`；不会把失败收据改绿。

原 `wb08-g04` managed 路线版本/测试/日志在 `scene-before-target-change/` 按原字节保留。新目标差异、fixture权限环境失败与所有红绿日志独立保留。最终 runtime26项加 Zod9项，联合35/35纯测试已绿，两工具语法均0；包含真实sealed metadata消费者和临时合成文件的篡改/链接/碰撞/失败保留。首次受限环境的9项临时文件祖先权限失败原件保留，授权fixture环境中的完整套件已通过；没有真实runtime/Zod复制、Native、模型、G、UI、full或网络安装。

低层参数化函数用于纯测试；Root 的实际场景操作应只经固定CLI完整准入，不单独调用低层copy helper绕过全量prehash。Node无法提供Windows句柄相对目录遍历的完全原子性；本流程要求准备阶段排他，重复核验观察到的元数据变化即拒绝。

G准入仍另行要求正式G04控制器、授权/once、新root实际构建33、plain zod828、原G当前closure与四样本、path budget、进程清场和独立复审。runtime准备收据不代表G已运行或通过，不提升full/WB08/WB09。

## 独立 Zod 准备接口

`scene-zod-copy.mjs --check|--copy` 同样只用固定 donor/new target，继承 runtime 模块的最终 TARGET_HEAD，不接受路径或重试参数。闭合旧 proof：`executable-restore-01/continuation-01/zod-copy.json`781894B/SHA55257da6...；exact828文件/5797652B/29目录。目标是新场景 `node_modules/zod`，必须不存在；既有 `node_modules` 如为 junction 一律拒绝，工具不会删除或改写构建依赖链接。Root 须先完成构建并自行处理仅本次拥有的构建链接，再执行 plain Zod 准备。

输出 `formal-g04-20261031/zod-copy-01/receipt.json` 保留约定的828行 `files:[{relative,bytes,rawSha256,source:{path,bytes,rawSha256,identity},target:{...}}]`，另有 raw-manifest.json pin。identity 与runtime相同为Ns完整字段；`sourceRoot/sourceCommit` 成对记录donor项目根/7b，`targetSourceRoot/targetHead` 成对记录新scene/2264，`productSourceCommit` 明确记录目标产品2264。早期约定将sourceRoot与目标HEAD配对的未执行稿，经P2复审后在 `zod-before-source-identity-fix/` 按原字节保留；当前实现/consumer按实际双来源身份核验。该工具9/9纯测、语法0，实际check/copy仍0，最终非作者复审按新pin进行。
