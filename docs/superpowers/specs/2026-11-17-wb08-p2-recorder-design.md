# WB08-P2-RECORDER-DESIGN-20261117

用户已批准本轮本地设计、先红后实现和验证，交付后停止。此设计不创建真实P2身份、manifest、输出或claim，不启动VM/产品，不调用客机，也不启审计、装服务或改权限。

## 选择与证据边界

Security/4688仅证实普通会话UNAVAILABLE；Sysmon与Win32_ProcessStartTrace均UNKNOWN。三来源均不作为依赖或失败后回退。延续启动后CIM查询再pin会保留短命bootstrap漏桥风险；因此采用启动前就绪、轻量Toolhelp快照、先保留候选query handle、再延后读取安全元数据的轮询设计。

本轮实现独立的provider注入参考状态机，以及可编译、可注入Fake API验证的只读句柄/快照辅助类。没有真实元数据适配器、后台运行器或旧P2入口接入；不将fixture中的READY或permit当作实际启动授权。下一次真实使用仍须另批全新P2绑定，并在任何产品启动前验证实际普通会话provider、就绪新鲜度和接入闭包。

参考State由一个调用者串行持有，不是可直接并发使用的线程安全对象；参考tick在外部CMD身份/pin交接后执行。未来连续运行器的单owner控制/握手与调度，仍须本地接入验证，不能凭本轮fixture就宣称已在启动前持续采集。

## 生命周期与就绪

NEW → 两次完整基线、只读query能力契约、单调时钟/预算校验 → READY；generation绑定一次性参考permit，错误generation、重复消费、过期就绪、未READY一律BLOCKED。permit不是P2运行claim。

外部未来启动器仅可在真正就绪后按原入口启动一次，并立即移交该次CMD的安全身份和已持有query pin。参考模块本身没有启动函数。CMD原始参数来源必须是未来实际入口结果；本地fixture只验证其契约，不证明真实CMD出生。

每tick：完整快照校验 → 将所有新候选立即pin → 才逐个读取白名单元数据。候选受PID/父PID/name类型与计数限制；同句柄核PID/start，PID+start绑定，query handle仅私有内存持有，不写入输出。GUI HWND与query handle分开，GUI必须身份/角色唯一并有经未来适配器验证的可见HWND，才给出安全guiCandidate；不改P1判定。

参考基线对cmd.exe/electron.exe候选采取保守拒绝，不能把预存候选当成本次新实例。全量row先验类型/唯一性，再复制三个标量；provider只收到额外副本，不能改写私有身份。所有权key在Pin调用前固定，Pin返回后先adopt再校验时钟，即使晚返回或属性失败仍必须正常回收。已知PID每帧核父PID/name；已有GUI刷新只允许同身份的HWND/visible变化。

父子链只接受被观察并持有pin的CMD→BOOTSTRAP→GUI。child born不能早于parent born，或晚于由保留句柄读取的实际parent exit。父未退出的证明也必须是同句柄、在子出生后的成功检查。仅有parent PID、快照缺失、lastSeen、exitObserved都不作实际出生/退出证明。漏桥、非唯一候选、身份漂移、元数据拒绝/不完整均BLOCKED；完整OS事件出生证明始终UNKNOWN。

## 有界性与清理

默认poll=20ms，maxGap/maxCall=100ms，capture许可1500ms，最多50帧、32 pins、200条记录；可配置值须有正整数硬上限。两次基线也计帧。单调时钟倒退、调用慢返回、掉队、截止或任何容量超限均终止认领，不能产生晚到成功。时限限制继续查询与继续认领的许可，不宣称同步OS调用有硬墙钟截止。永不返回的系统调用能力UNKNOWN；没有隐藏后台worker、强杀或自动重试。

所有own pins显式Stop时逐件正常释放，错误不短路其余释放。最后Remaining必须成功、complete=true、真实非null数组、error=null、errors=[]且为空，才能cleanup.verified=true；释放或末检失败保留UNKNOWN/非空错误，不假报零残留。remaining指自有pin，不能冒称产品进程remaining=[]。异常只投影安全stage/code/PID/type/hresult/nativeErrorCode，首错不可覆盖。Acquire失败且Close也失败须保留可恢复的自有句柄所有权。

Stop后不能发permit或再次采集；成功Stop幂等，失败Stop只可重试尚未释放的自有资源，不能恢复采集。清理有独立慢返回检查，不能因capture截止而跳过正常释放。complete/queryHandles/readOnly/checked必须是CLR bool；元数据必须是真实标量，不用ToString代替类型。调用provider时局部ErrorActionPreference=Stop，不变更执行策略。

`Set-P2RecorderLauncher`以报告中的lastHandoffAccepted确认所有权：false时pin仍由外部caller保管并负责正常释放；true时即使后续验证BLOCKED，也由State.Stop负责。未来adapter捕获QueryPinException后必须私有领取TakeRecoveryPin并登记；SnapshotException若HasRetainedSnapshot，须私有保留异常并正常RetryCleanup。不能仅投影错误后丢掉恢复对象，更不能序列化整个异常或registry。本轮没有实现该真实adapter。

未来active生存证明的checkedUtc须是Wait调用前UTC下界，并与之后的读回作时间/单调边界校验；不能在Wait之后随意盖时间戳来证明子出生时父仍在。真正ExitUtc只取同保留句柄的GetProcessTimes。本地fixture里的零耗时检查不能证明真实适配的这个时序。

## 禁录与待证

不记录原始CommandLine、Value、窗口标题或任意嵌套provider对象。只保留PID/startUtc/parent/account/session/exe/role/argumentKind/HWND、捕获序号/单调时刻、pin与真实退出时间的来源。真实元数据适配器将来必须只在内存按原白名单分类参数，并用保留pin核出生身份；本轮未实现也未执行该适配器。

本地fixture只证明顺序、预算与拒绝逻辑；实际普通会话Toolhelp/query权限、延迟、短命bootstrap捕获率、HWND可见性适配和硬墙钟截止均UNKNOWN。没有追补旧03父1460或R17坏节点，三类归因与七OR不提升。完成本地验证与commit后停止，等用户批准，再申请新P2身份；不直接转实际运行或P3。
