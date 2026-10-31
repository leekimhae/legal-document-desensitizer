# G04 scene准备补充

本补充更新同目录`binding-preparation.md`的执行建议，保留其中已核W2静态33件和旧runtime provenance的事实。dfe9f486是修复候选基线；Root将先在新scene为prepare-drain测试补categories单行unit声明并提交，最终执行HEAD以该新提交为准。本工具不预设dfe9为最终HEAD，必须显式传入最终完整expectedCommit并核HEAD、clean和untracked。

新物理sourceRoot固定为`E:/CodexData/Home/worktrees/wb08-g04/2026案件脱敏软件`。本次没有读取或写入仍在checkout的源码内容。

新构建工具由已审runner03精确替换两个literal：SOURCE改为新scene，主记录task改为`.task-work/WB08-G04-BUILD-20261031-01`；独立candidate/out、freshness、mkdir、32项测试覆盖的所有守卫保持。Native builder导入自新SOURCE，故其绝对源identity属于新scene，即使产物写入主task candidate/out，原工具已有的稳定生成表identity仍指向新SOURCE/out。这样后续同scene G内scratch重编可与安装输出字节匹配。

Root须另审并实施33件输出安装步骤：只向全新`SOURCE/out`逐件COPYFILE_EXCL、核原始输出和安装输出SHA256/bytes、独立inode/nlink及完整成员集，写新的安装receipt。禁止从旧W2输出复制Native替代这次同scene构建。原build03/static33只作来源与回归基线，不改旧收据。

构建阶段仅临时在新scene创建build-dependency junction；Root随后只移除这个新alias并换成plain、独立的zod828。runtime仍必须独立复制和新target验证，不能链接。旧W2/S与既有G03、C01、build01/02/03原件均不动。

本工具准备不构成admission通过：真实新scene代码、最终HEAD、分类声明、依赖alias、runtime复制及33安装都由Root完成并独审后，才可运行新G04控制。此次没有plan/build/init/Native/probe/G/UI/full执行。
