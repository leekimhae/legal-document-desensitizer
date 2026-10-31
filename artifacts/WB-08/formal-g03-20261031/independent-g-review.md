# 正式 G03 本次唯一运行独审

结论：**FAIL_ORIGINAL_G_NOT_ACCEPTED**。这是实际执行失败，不是仅未复现；不得转为通过，不启动 full。GPassed/full/WB08/WB09 全部 false。

- runId：4748b7e4-e26c-43a5-ae28-8f3f81f801c6；generation-01；source 7b59e84c4de3c500e41376752c944cc3a1739638；profile ordinary-prepare-dispatch-immediate-v4。
- 外层 INIT=1/G=1，init exit0，G exit1；parent、worker、receipt 均 failed/1，signal=null、timedOut=false。一次标记、spec SHA、阶段 close/stdout/stderr、parent 四成员及当前 source/binary/raw binding 一致；原始失败闭包完整。
- 原收据 failure：ordinary-txt / ISOLATION_REQUIRED。formats={}，0/4 业务结果；measurements=[]；五项 cleanup 均 false，ownedTemporary.removed=false。当前原 scratch 仍存在。该代码不等于已查明 OS 根因。
- ordinary job f7642a24-db80-40cb-989c-682040fb7b5a 仅有 prepare dispatch，无 prepared/started/exited/cleaned、请求、run 或 cleanup 完整链。同一普通任务 exit→cleaned 与 cleanup→cleaned 均无法计算，不能判断为 >30 且 <120 秒；MinerU 重叠也缺 ordinary 端点。
- ordinary/mineru 的 first-ace 均 0；两个 observer 都出现 ABORTED。停止/close 不能补成双 ACE。
- MinerU job 566a5e81-8e83-4524-876d-2681375779b8 有 prepared→cleanup→cleaned，其 cleanup 为 44672.4613 ms；它不是 ordinary 同 job 双时长，不能用于补足 G。
- 原 inspectCurrentContention 使用 fresh owning currentBindings 纯读得到 valid=false、reproduced=false、waits=[]、32 项错误；原 assertCurrentContention 拒绝。全部错误及原始文件哈希见 independent-g-review.json。
- C01 全文件、旧 marker/config/ZIP 的已记录原始哈希逐项保持一致。本审仅写本报告及 JSON；没有改原件、跑 admit/init/G/Native、重试、UI、模型或清理。

验证依据：原判定器的失败复核，原 parent 四成员哈希、外层阶段 raw/close、once/spec 与保留原件哈希，以及 currentBindings 对照。清理 false 不替代实际每个 journal 的现场盘点。
