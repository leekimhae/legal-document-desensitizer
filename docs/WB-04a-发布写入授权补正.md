# WB-04a 发布写入授权补正（待审阅）

## 发现的边界

`atomic_release.begin()` 在 `publishRoot` 的父目录建立 `.CaseRedactor.publish-staging-*`，并通过同级的 `.CaseRedactor.publish-state.json` 记录进度；发布台账也在该父目录。版本和指针则写在 `publishRoot` 内。这个布局是 T07.4 已钉定的发布事实，WB-04 设计 §3.1 明确沿用。

目前 `PathGrantService.grantModule()` 只给案件内的作业目录 `output` 权限、案件根 `anchor` 权限和具名输入文件读取权限；`grantAgent()` 只给发布根 `read` 权限。`PathBroker.cs` 的现有 `output` ACL 向整个目录树继承 `Write | Delete`。用户选择的发布根父目录可能还有其他文件，因此把 `output` 加到这个父目录会使发布 worker 能改动本任务外的文件，不是可接受的接线方式。

## 建议的实施边界

1. 新增**发布专用作业授权**，与 `module`／`agent` 分开。它只在 Main 已取得案件锁、已重算发布就绪与计划后签发，并绑定 `workspaceId`、`jobId`、发布根及其父目录的原生身份。授予前验证发布根与案件内根分离、父目录仍是建案时钉定的目录。
2. 原生代理新增**不继承的父目录创建权限**：只允许遍历、枚举和创建子条目；不给父目录自身及既有子条目通用写入或删除权限。发布根单独给 `output`；现存发布日志和台账按**确切身份**逐文件授予本次必需的写入／替换权限。新建暂存和 `.next` 只能由本次作业创建并收回。恢复时需要清理的旧暂存／`.next` 先逐项核验身份，再逐项授权；不能把父目录整树作为恢复授权。
3. 授权由 `PathGrantService` 的同一 ACL 日志、超时、撤权及崩溃恢复机制管理。每次作业只有一个 ACL 所有者；撤权失败按 `PATH_RECOVERY` 关闭后续发布。worker 只获得本次需要的安全输入、作业目录、发布根和上一步列明的父目录操作，原件及映射不进入发布授权。
4. `SidecarHost`／worker 按独立的发布方法表验证方法、参数、结果和进度阶段。引擎继续持有 `begin → prepare → commit → switch → recover` 的写入顺序；Main 不复制该顺序，也不直接执行 Python。`adopt=true` 仍必须先通过设计 §3.9 的 H1–H6。

## 必须先证实的 Windows 性质

在只含合成文件的真实 Windows 目录上，使用实际 AppContainer SID 与 `PathBroker` ACL 测试：worker 可以创建暂存、更新具名日志、完成原子改名和指针切换；同时无法读取、覆盖、删除父目录中预存的无关文件，也无法写案件原件或映射。撤权后同一 SID 不可继续访问；故障、取消与重启后 ACL 日志和临时目录按设计收敛。测试须逐个覆盖 T07.4 的八个检查点，并断言失败时旧发布指针仍可用、`versions/` 不减少。

如果 Windows ACL 无法同时满足这些正反例，就停止写入接线并回到设计裁定；**不得**以父目录 `output`、非隔离 Python 进程或 Main 重写发布顺序作为静默替代。现有设计矩阵保持原样，本文件只记录其实施所需但原稿未展开的权限边界。
