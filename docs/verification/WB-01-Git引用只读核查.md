# WB-01 Git 引用异常：只读核查结论（供 Codex 复查）

**边界**：本轮**只做只读读数**——**未写引用文件、未改分支名、未 `update-ref`、未提交、未推送、未 gc／repack／prune／reflog expire、未 reset／checkout**。本文件只回答两件事：**实际调用的是哪个 git、配置是什么、引用异常现场有哪些读数**；并把**已证实事实**与**原因猜测**分开。**不含任何产品结论**，也**不代表**"仓库整体完好或整体损坏"。

**与上一轮的关系**：上一轮列出的引用恢复方案（目标引用＋提交值＋方法约束）**仍然有效、仍未执行**，见 §七。本轮新增的读数为它加了一个先决条件（§六末）。

## 一、实际调用的 Git 程序

| 读数 | 值 |
| --- | --- |
| 沙箱默认 PATH 里的 git | **没有**（`command -v git` 无输出）。PATH 首项是 `E:\workbuddy\resources\app.asar.unpacked\cli\vendor\shim\safe-bin`，该目录**只有** `rm`／`rmdir`／`unlink` 三个 safe-delete 包装，**没有 git 包装** |
| 本会话实际调用的 | `…/.workbuddy/binaries/PortableGit/versions/1.2.0/cmd/git`（每条命令显式前置 PortableGit 的三条目录） |
| 包装器 | `cmd/git.exe` **46,920 B**，sha256 `7b7971dd13f0c3a284e538601f2f9770b3a87dfaccb5fb52d68141c67ed22364` |
| 真实程序 | `mingw64/bin/git.exe` **4,383,048 B**，sha256 `1a0043555d254618f2d56c936c3d9a1fbfb878bc878416a133c346bc7835eda9` |
| 版本 | `git version 2.55.0.windows.3`，`built from commit 52ca1113d651127f89477a8763f86ab20f645e1d`，`default-ref-format: files`，`default-hash: sha1`，`SHA-1: SHA1_DC`，`rust: disabled`，`feature: fsmonitor--daemon` |
| `--exec-path` | `…/PortableGit/versions/1.2.0/mingw64/libexec/git-core` |
| `GIT_*` 环境变量 | 只有 `GIT_PAGER=cat`、`GIT_TERMINAL_PROMPT=0`；**没有** `GIT_DIR`／`GIT_WORK_TREE`／`GIT_COMMON_DIR`／`GIT_INDEX_FILE`／`GIT_OBJECT_DIRECTORY` 这类重定向变量 |
| 仓库定位 | `.git` 是**目录**（不是 worktree 的 gitfile）；`--git-dir` ＝ `--git-common-dir` ＝ `.git`；`--show-toplevel` 正确；`--is-inside-work-tree=true`；`--is-bare-repository=false` |

## 二、相关配置（三层来源，`--show-origin`）

| 层 | 文件 | 与本异常相关的项 |
| --- | --- | --- |
| system | `…/PortableGit/versions/1.2.0/etc/gitconfig` | `core.symlinks=false`、`core.autocrlf=true`、**`core.fscache=true`**、`color.*`、`help.format=html`、`rebase.autosquash=true`、`filter.lfs.*`（`required=true`）、`credential.helper=helper-selector` |
| global | `C:/Users/29628/.gitconfig`（22 B） | 只有 `safe.directory=*`；**没有** `~/.config/git/config` |
| repo | `.git/config`（181 B，原文） | `[core] repositoryformatversion=0`／`filemode=false`／`bare=false`／`logallrefupdates=true`／`symlinks=false`／`ignorecase=true`；`[user] name=leekimhae`／`email=296287089@qq.com` |

**一条对后续操作有直接影响的读数（本轮实测，非推测）**：system 层的 `core.autocrlf=true` 会在**任何触碰工作区的 Git 命令**上给出 `LF will be replaced by CRLF the next time Git touches it` 警告（本轮 `git diff --name-status` 对 7 个文档全部报出）。⇒ **`git checkout`／`git restore`／`git stash` 会把工作区文本按 CRLF 写回**，与本仓库"文本一律 LF（CR 计数 ＝ 0）"的约定冲突，也会弄脏按行尾归一化绑定的证据。**后续任何 Git 操作前应显式 `-c core.autocrlf=false`。**（本轮**只读**，未触发任何写回。）

**未发现**（这几项是"我没找到"，不是"不存在于这台机器"）：`extensions.refStorage`、`extensions.worktreeConfig`、`.git/packed-refs`、`.git/reftable/`、任何非样例 hook（`.git/hooks` 下只有 `.` 与 `..`）、任何残留 `*.lock`。⇒ **配置层面没有找到能解释"写引用返回成功但不产生引用"的设置。**

## 三、引用异常现场

1. `.git/HEAD`（50 B）＝ `ref: refs/heads/codex/progress-bug-audit-20260918`；`git symbolic-ref HEAD` 读得出该名，而 `git rev-parse HEAD`／`--verify HEAD` 均 `fatal`（`unknown revision`／`Needed a single revision`）。
2. `git show-ref --heads` ＝ **1 条**：`1ee6f72a… refs/heads/t04-4-auto-routing-fallback`；`git show-ref` 全量 ＝ 该条 ＋ **6 条** `refs/codex/turn-diffs/checkpoints/**`。
3. `refs/` 树：
   - `.git/refs/heads`（目录，mtime **2026-09-18 12:01:20.88**）下**只有一个** 41 B 文件 `t04-4-auto-routing-fallback`（写于 **09:32:20.28**）；
   - **`.git/refs/heads/codex/` 不存在**；
   - `.git/refs/codex/turn-diffs/checkpoints/**` 存在，**5 层嵌套**，6 个 41 B 文件（40 hex ＋ LF），**最新一条 mtime 15:05**（本会话期间仍在新增）。
4. `.git/logs` 树：`logs/HEAD`（11,447 B）、`logs/refs/heads/t04-4-auto-routing-fallback`（7,260 B）、**`logs/refs/heads/codex/progress-bug-audit-20260918`（243 B，1 行）**。该行原文：

   `aacb0b21c40fb71ba0d087f561af94985e516a23 6b2e06d24e11a079a6956c6f1a86615f23fe9b87 leekimhae <296287089@qq.com> 1789704080 +0800` ＋ `commit: docs(WB-01): 设计补充与收口——七项检查意见落地、夹具修复核验、最终版本读数`

   `logs/HEAD` 末行同值。其**上方 5 行**是"受控恢复"的尝试，**old 全是全零**、new 全是 `aacb0b21c`。
5. `git worktree list`：4 个 worktree，**分支名全是 `codex/*`，对象名列全是 `0000000`**；`.git/worktrees/*/refs/` **都是空目录**；三个附属 worktree 的工作目录 `.worktrees/{p00-p07-audit,p00-p07-audit-round2,p00-p08-audit-round3}/` 都在盘上；它们各自的 `ORIG_HEAD` 为 `2423c563…`（＝重建基线）、`0aea7bbc…`、`c4eb1b6a…`。
6. **对象库另有异常（与引用层分开陈述）**：`objects/pack/` 有 5 个 `.idx` 但只有 3 个 `.pack`——`pack-0cb4c1c0…`／`pack-899f8953…`／`pack-b94194962…` 三个 `.idx` **没有对应 `.pack`**（fsck 三条 `no corresponding .pack` warning）；两个现存 `.pack` 的 mtime 是 **15:05**（其 `.idx` 分别是 12:01／13:09）；`objects/info/packs`（12:01）只列 3 个现存 pack；`multi-pack-index`（77,960 B，12:01）在，`git multi-pack-index verify` **rc=0**；`count-objects -vH`：loose 70／in-pack 2739／packs 3／garbage 3；`fsck --connectivity-only` 共 49 行（`dangling blob` 8 ＋ `dangling tree` 41）。
7. **内容完好的正向读数**：`6b2e06d2` ＝ `commit`，父 `aacb0b21c`，tree `aacbe2e8…`，提交时刻 `1789704080 +0800`；`git log --oneline 6b2e06d2` 可读。`1ee6f72a`（唯一存活引用指向的提交）是 `6b2e06d2` 的**祖先**：`1ee6f72a..6b2e06d2` ＝ **12** 个提交，反向 ＝ **0**。三个 worktree 分支候选 `a9844db2`／`ba9e562c`／`1e990d16` 的 `cat-file -t` 均为 `commit`，各自比 `6b2e06d2` 多 **1** 个提交。

## 四、已证实事实（只由本轮读数支持）

| # | 事实 | 直接读数 |
| --- | --- | --- |
| F1 | 实际被调用的 git 就是 PortableGit 2.55.0.windows.3 那一份；默认 PATH 无 git；无 `GIT_*` 重定向变量 | §一 |
| F2 | 配置层面**没有** ref 后端异常：files 后端、无 reftable、无 `packed-refs`、无 hooks、无残留锁、`repositoryformatversion=0` | §二 |
| F3 | `HEAD` 指向 `refs/heads/codex/progress-bug-audit-20260918`，而该引用**不在盘上** ⇒ `rev-parse HEAD` 为 `fatal` 的直接原因就是"引用文件不在"，**不是 HEAD 本身损坏** | §三.1／§三.3 |
| F4 | 缺失面 ＝ **4 条 `refs/heads/codex/*`**（主 worktree 那条 ＋ 三个 worktree 的）；**唯一存活的那条是扁平名**；`.git/worktrees/*/refs/` 为空 | §三.3／§三.5 |
| F5 | **12:01 那次提交期间，该分支引用对 git 是可解析的**——git 只有在读到 `aacb0b21c` 时才会把 old 写成这个值（同一文件里此前 5 条"受控恢复"的 old 是全零，正是"读不到"的样子） | §三.4 |
| F6 | `.git/refs/heads` 的 mtime ＝ **12:01:20.88**（与提交同秒）；目录 mtime 只在**其直接子项被增删**时变化 ⇒ 那一刻该目录下发生过一次子项增删。**是"建 `codex` 层"还是"删 `codex` 层"，读数分不出来** | §三.3／§三.4 |
| F7 | `.git/refs/` 下的**五层嵌套引用**在盘上存在、`git show-ref` 能解析、**今天 15:05 仍在新增** ⇒ "这台机器上 `.git/refs/` 下不可能出现嵌套路径"这一**概括不成立** | §三.3 |
| F8 | 对象库另有独立异常（3 个 `.idx` 无 `.pack`；2 个 `.pack` mtime 15:05；garbage 3；悬空对象 8 blob ＋ 41 tree）；`multi-pack-index verify` rc=0 | §三.6 |
| F9 | 内容未丢：`6b2e06d2` 及其 12 个祖先提交可读；三个分支候选提交对象都在 | §三.7 |

## 五、原因猜测（**均未证实**；各附能证实/否证它的动作）

| # | 猜测 | 判别动作（**都要写盘或动隔离仓库 ⇒ 需授权**） |
| --- | --- | --- |
| H1 | **删除型**：某个清理动作删掉了 `refs/heads/codex` 整层（连带 4 条分支引用，其中 3 条的 reflog 一同消失） | 查宿主工具（checkpoint 机制）是否含"清理引用"的实现；对照 `logs/refs/heads/codex/` 只剩 1 个文件这一点 |
| H2 | **半成功写入型**：写入路径上"先建目录、再写文件"只完成一半（例如只允许写进**已存在**的父目录）⇒ 文件未落、reflog 落了 | 在**一次性隔离仓库**里用同一 git.exe 写 `refs/heads/<含斜杠>` 并观察。**此前轮次做过、当时结论是"失败"，但那一次读数与 F5／F7 存在张力 ⇒ 旧结论需要重新取数** |
| H3 | **可见性层型**：写入发生在只对该进程可见的一层，进程退出后被撤回 | 复现"同一进程内 `rev-parse` 成功、下一进程失败"；查是否有文件系统过滤／虚拟化介入（沙箱 `shim/native/`、`node-brokered-fs-shim.cjs` 是 Node 侧与包装层，**是否会拦 native git 的写，本轮未证实**） |
| H4 | **第三方因素型**：杀软／备份／索引服务干预，或宿主 checkpoint 与我们的写入互相踩（它 15:05 还在写同一子树） | Windows 事件日志；`.git/refs` 子目录 mtime 与写入时刻的对照实验 |
| H5 | **配置因子（值得一测、不是结论）**：`core.fscache=true`（PortableGit 系统级设置）与 ref 改动的关系 | 与 `-c core.fscache=false` 做对照 |

## 六、与既有口径的差异更正（**这一条要跟着走**）

旧口径（前几轮）："提交成功但**引用从未落盘**"、"本机 git **写不了**含斜杠的 `refs/heads/*`（隔离仓库已最小复现）"。

本轮读数带来的更正：

1. **F5** 说明 12:01 时该引用**是可解析的** ⇒ "从未落盘"**不成立**，应改为"**曾经可解析、随后消失，消失时点与原因未证实**"。
2. **F7** 说明"本机 refs 下不能出现嵌套路径"这个**概括不成立**；能成立的最强说法只是"**经 git 写 `refs/heads/<含斜杠>` 会失败或被撤回**"，而**这一点本轮没有重新验证**（验证需要写盘，未获授权）。另外，那批 `refs/codex/**` **是否由 git 写成，未证实**（有可能是宿主直接写文件）。
3. **两类事实分开**：`git rev-parse HEAD` 为 `fatal` 是**已证实**；"是什么把它弄没的"是**未证实**。**不得**用后者的猜测替代前者的读数，**也不得**在未重新取数前把旧结论当既定事实引用。
4. **先决条件**：做任何恢复之前，先按 H1–H5 取一次判别读数（尤其 **H2**），否则恢复出来的引用可能被同一个原因再抹掉一次。

## 七、待授权的恢复方案（与上一轮相同；**本轮未执行任何一条**）

| 目标引用 | 提交值 | 依据 |
| --- | --- | --- |
| `refs/heads/codex/progress-bug-audit-20260918` | `6b2e06d24e11a079a6956c6f1a86615f23fe9b87` | 主开发线真实 tip；其祖先 `aacb0b21c` 正是 reflog 记录的 old 值（F5） |
| `refs/heads/codex/p00-p07-audit` | `a9844db20875caba875d126fc82f03daf5ae6f84` | 提交前快照的 reflog 末端；比 `6b2e06d2` 多 1 个提交 |
| `refs/heads/codex/p00-p07-audit-round2` | `ba9e562cb9bcd63c2b00e26ca1fc9e3cf8f2d67e` | 同上 |
| `refs/heads/codex/p00-p08-audit-round3` | `1e990d16578ff002b3eef4b293562c68bafcf84e` | 同上 |
| `refs/heads/t04-4-auto-routing-fallback` | `1ee6f72a…`（**已在，不动**；它是 `6b2e06d2` 的祖先，相隔 12 个提交） | — |

**方法三条约束**：① **create-only 文件写**（先 `[ -e ]` 守卫，内容 `<40hex>\n`），**默认不用 `update-ref`**；② **绝不用 `update-ref -d`**（实测会连带删掉同级整个 reflog 目录）；③ 含 `/` 的引用在本机写不进去 ⇒ 若要改**扁平名**，须另行批准"改分支名"（**此前未批准**）。**回退** ＝ 删除新建的引用文件即回到现状。现场快照在 `artifacts/WB-01/git-refs-snapshot-{pre-report-commit,pre-commit,post-commit}.txt`（10:47／10:51／10:52，均在盘）。

## 八、本轮未做，以及不得据此得出的结论

- **未执行任何 Git 写命令**；未在隔离仓库做复现实验（需授权）。
- **不得**据本文件得出："仓库整体完好"或"仓库整体损坏"——引用层与对象层两处异常**分开陈述**，两者都**不代表**产品代码或工作区内容有损（F9 是正向读数）。
- **不得**把 §五 的猜测写成事实；**不得**据"唯一存活引用是扁平名"推出"扁平名才可靠"（F4 只是相关性，F7 已经说明"路径形状"不是唯一变量）。
- **不得**把本文件的读数当作"Git 问题已解决"；恢复与提交**仍待授权**。

**停在：待 Codex 复查及用户批准，WB-02 未开工。**
