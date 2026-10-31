# G04 runtime 复制器准备交接

仅准备工具与纯测试；实际 `--check`、`--copy` 均未执行，新物理场景尚未被本工具读取或修改。最终 `TARGET_HEAD` 当前是明确不可执行的 `UNBOUND_FINAL_HEAD`，须 Root 完成 regression-membership 提交后钉死并经非作者复审。

- 唯一实际 CLI：固定 Node24.19 执行 `scene-copy.mjs --check` 或 `scene-copy.mjs --copy`，不接受路径、重试等附加参数。入口按 realpath 识别 C/E 别名，冷导入不启动准备。
- donor：`E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件`，HEAD7b59e84c；target：`E:/CodexData/Projects/WB08G04-20261031`，最终 HEAD 待 Root。允许普通独立仓库，不要求 linked worktree；两边都必须 canonical/plain、完整真实 HEAD 且业务 scope clean。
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

原 `wb08-g04` managed 路线版本/测试/日志在 `scene-before-target-change/` 按原字节保留。新目标差异、fixture权限环境失败与所有红绿日志独立保留。当前25项纯测试已绿，包含真实sealed metadata消费者和临时合成文件的篡改/链接/碰撞/失败保留；没有真实runtime复制、Native、模型、G、UI、full或网络安装。

低层参数化函数用于纯测试；Root 的实际场景操作应只经固定CLI完整准入，不单独调用低层copy helper绕过全量prehash。Node无法提供Windows句柄相对目录遍历的完全原子性；本流程要求准备阶段排他，重复核验观察到的元数据变化即拒绝。

G准入仍另行要求正式G04控制器、授权/once、新root实际构建33、plain zod828、原G当前closure与四样本、path budget、进程清场和独立复审。runtime准备收据不代表G已运行或通过，不提升full/WB08/WB09。
