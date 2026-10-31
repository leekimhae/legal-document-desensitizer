# WB08-ISOLATION-ROOT-01：根因与修复候选

状态：调查已定位到准备超时后的强杀/未完成清理链；修复实施与纯测试中。真实G/UI批次0、完整回归0、WB08/WB09不提升。目标机等开机后复验。

## 已证实的原因与边界

本次G03原件显示ordinary prepare发出后约60秒超时，原Native Main同步执行Prepare，校验/授权阶段完成前读不到后续host.terminate。监督器再等15秒便强杀，ordinary close(null)，prepared/cleaned缺失，写前journal残留，所以报ISOLATION_REQUIRED。

对同一封存二进制的只读VerifyRuntime组件诊断，没有Main/Prepare/ACL/profile/job/model，原211791262B的4246运行文件及绑定源校验耗时114644.1212ms，CPU3484.375ms；这足以独立超过60秒。后续同原版1695.5775ms，插桩私有副本1459.0761ms，反映缓存/环境状态影响，不能当成代码性能提升，也不能指认Defender、磁盘、mutex或4KB读取为已证实唯一原因。默认权限探针的HOST_PATH_OPEN单独保留，不混成产品根因。

明确的修复目标是超时后安全收束：作业仍在原60秒准备期限失败，迟到作业不能启动；已存在的cleanupTimeout预算从原准备绝对截止起共用，用于等原生准备返回、撤权和native cleanup，不允许迟到prepared/cleanup续期。清理成功且close0后也只返回TIMEOUT；预算耗尽、撤权失败或缺少cleaned/close0仍保留ISOLATION_REQUIRED。运行期15秒强制终止逻辑保持原样。

详见[设计](../superpowers/specs/2026-10-31-wb08-isolation-required.md)与[执行计划](../superpowers/plans/2026-10-31-wb08-isolation-required.md)。

## 保全范围

业务修复仅在独立W2、baseline cf1a1d93上实施。旧S仍固定7b59e84c，C01和G03的所有原件/标记与G03 `.t04.2-contention-FbjKjS` 保留；原主目录25项dirty/删除不动。新候选与新记录独立存储，不覆盖旧33项产物或旧收据，不推送GitHub。

[原G03失败](WB08-原规格G03资格-20261031.md)继续FAIL_ORIGINAL_G_NOT_ACCEPTED，原G同任务>30且<120秒、时序重叠、双权限以及四格式、来源、父子终态与清理条件全部保持。组件和纯测试通过不等于G通过。新增真实G需后续授权；完整回归和冻结依赖仍不满足。