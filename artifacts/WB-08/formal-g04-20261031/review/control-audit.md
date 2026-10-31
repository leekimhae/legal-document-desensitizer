# G04控制工具与只读准入审计

本记录更新至2026-10-31的活动控制实现。新控制的纯fixture验证68/68，语法检查exit0、导入检查exit0。未执行真实collector、admit、claim、init、G、UI、full、产品或模型。纯测试通过不能替代现场准入，也不能证明G通过。

## 固定场景与原规格

唯一产品场景为普通独立本地clone `E:/CodexData/Projects/WB08G04-20261031`，HEAD `22642772a40daa7119657db4a26029c430c7acb0`。从修复基线dfe9到该HEAD的业务范围仅categories.mjs的一行unit分区声明；从原7b到该HEAD精确为supervisor修复、新prepare-drain测试、该分区声明。新测试检出为CRLF raw a70e7b…，严格UTF-8解码并转LF后仍为已审714236…，不能用旧LF raw要求新检出文件。

G04控制钉定原profile `ordinary-prepare-dispatch-immediate-v4`，原init argv和无附加参数的原G argv。预算init1/G1/UI0，原G失败不重试。新场景首次generation-01必须不存在；W2和旧S已有generation不能复用。路径投影固定209/259，原259上限不变。新构建记录、candidate/out及安装到新SOURCE/out的33成员必须闭合，原desktop构建配置194ccb保持。

`qualification.mjs`仅允许显式admit/run与固定spec原始SHA；现场spec仍由Root在真实收据齐全后制作。operative authorization固定1630B/ed0d938e…；原C01 UI marker和G03 once marker均必需，不允许删去或替换。无full执行接口。

## 复用控制与一次执行边界

G03的控制顺序保留：只读preflight完成后才wx/fsync/readback新once；其后建立隔离工作记录，init一次，init成功才G一次。原G退出2保留NOT_REPRODUCED，非零/异常/信号/原reader或proof拒绝均保留失败。原reader通过仍仅进入PENDING_INDEPENDENT_REVIEW，所有G/full/WB08/WB09门禁保持false。

固定Node/Git/CSC原始字节、源HEAD/toplevel/scopedclean、三项精确业务diff、原G源码/fixture/proof、config与新freshness、收据链及当前文件身份均先核；Native四进程槽位必须为空。子进程删除NODE_/GIT_注入，固定Node和原argv。再核控制、授权、两旧marker等消费文件后才claim。新修复测试曾因缺少真实PathBroker产物导致80/81，不能称为81项全纯成功；Root仍须在安装后重验受影响组并提供之后的真实Native空槽快照。

## 数据来源与新安装

运行数据来自live W14 `E:/CodexData/Home/worktrees/wb08-rg64-current-14/2026案件脱敏软件`，真实Git HEAD7b/toplevel/scopedclean。运行数据收据为LIVE_GIT_RUNTIME_DONOR，Git前后均为固定{root,head,businessClean:true}。历史原88df清单的SOURCE identity约束W14，历史旧S TARGET identity不用于本轮供体。仅历史ctime豁免；原dev/ino/mtimeNs/bytes/nlink/kind均保留，当前stage和当前准入完整Ns身份含ctime严格比较。31,144文件/6,120,074,386B/99 pins和5根精确目录不变。648个合法0B文件必须允许，同时其空SHA、原身份和新目标独立性仍必需。全量raw三pass由独立copier证明，准入不重复读取6GB内容，但核当前供体与目标身份/目录全集。

Zod来源为MAIN/node_modules/.pnpm/zod@4.5.4/node_modules/zod的plain锁定包：sourceKind=LOCKED_LOCAL_PACKAGE_PAYLOAD，sourceCommit=null、gitQualified=false；不声称MAIN是干净7b Git。旧55257的828行SOURCE路径/字节/SHA及dev/ino/bytes/nlink/数值mtimeMs锁定来源。数值mtimeMs直接取默认numeric fs.lstat，不能从Ns转浮点。当前source/target收据仍是完整Ns身份；锁a0de、package.json 4065B/5a1983、name/version/integrity固定。目标828文件/5,797,652B/29目录独立，唯有zod在新node_modules中。

新build、安装、runtime-copy、zod-copy收据必须实际存在且来源路径/HEAD/原配置/9记录/1363源/32工具/314模块/33产物逐项闭合。布尔通过标识不能替代raw和路径/身份检查。安装工具非作者只读复审PASS，未实际运行：12665B/c673b98a…；test6156B/1bf6860d…，既有11/11fixture绿。

## 旧失败保全与恢复事实

旧S已经真正全空；原60文件capsule及64成员ZIP、C01原件/封存/ZIP、双marker、25原baseline字节保全审均仍保持，不能把旧S当前源码131/oldout33继续写成存在。旧S不再是产品或数据供体。

Root恢复范围仅旧S generation8+run-owned residue28=36文件/353700B，按原capsule SHA用EXCL恢复到原路径。恢复工具非作者只读复审PASS，读取既有5/5fixture绿；未实际执行。活动准入要求真实prior-failure-recovery-01 claim/receipt，固定已审driver12940B/4ec068a3…、capsule/ZIP/空S审计pins，核36逐项原路径/字节/SHA与新独立身份、全S文件/目录exact和恢复后身份。其余24原位置仍只核原字节，不恢复产品源码、Git或runtime。

恢复必须明确NON_ORIGINAL_IDENTITIES、originalIdentitiesPreserved=false、historicalGapRemainsRecorded=true、continuousRetentionClaimed=false。不改变G03 FAILED_RETAINED、init1/G1/exit1或两旧marker。恢复只是封存字节回到原路径，不证明从未丢失。

失败的ARCHIVED_RAW_PINNED_SCENE原型与真实ENOENT integration结果继续保留。本人原控制四件及旧审计文档位于control-before-live-donor-schema/；活动控制不再强制pin或动态导入archived-S helper。

## 验证依据与剩余边界

07记录供体契约真实红64项58通过6失败；09记录恢复契约红67项66通过1失败；11记录历史来源路径红68项67通过1失败；12-final-controls-green.log最终68/68、exit0。13-controls-inert-import.log仅导入定义，invoked=false。旧尝试日志原样保留。

此次只完成控制工具、相关纯守卫和两个非作者工具代码审查。真实runtime复制/build/安装/Zod复制/恢复、实际facts收集、正式admit与一次G均由Root独占；任何真实收据缺失、原字节/当前身份/源HEAD漂移都应拒绝。原G仍失败；G04尚未执行。只有同版原G通过原reader/proof并完成独立验收及正式提交后，才可另行推进同版full。目标开机后复验与干净机器证据仍是冻结前置条件。
