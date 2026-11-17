# P2元数据失败安全投影

状态：用户已批准本轮详细范围；依据第五次报告的下一最小本地建议与本轮明确指令。任务WB08-P2-METADATA-PROJECTION-20261117，仅本地，不产生真实运行授权。

仅给失败投影添加白名单metadataSubstage/reasonCode/fieldCode/observedClrType，以及当前调用已有的安全snapshot行/已读pin出生缓存。provider在原失败点给私有单次调用缓存附注四个标量，recorder按异常引用匹配后白名单复制；未知外部原因固定SOURCE_EXCEPTION，未知CLR类型OTHER，未成功读取为null。Call前/后和node验证单独区分，每次调用重置上下文；第一条failure仍只赋值一次。

实现选择：每provider的私有调用缓存以WeakReference绑定异常身份，每次metadata入口清空，内层/外层同一次异常链只保留最早附注。原异常继续抛出，类型、恢复资源和所有权不变；最终只复制白名单标量。完全不读取异常Message/Data，避免它们的可执行getter、伪造字段或旧调用标记；不新增来源查询。caller通过可选的纯内存lookup接到原catch投影点，默认无此通道时保留原行为；不改变原handoff/释放规则。

不改变任何准入、身份/角色/时间守卫或预算，不新增Query/Owner/窗口/Pin/Exit/Clock/Remaining调用，catch不补读失败getter。普通snapshot缓存仅pid/parentPid及cmd.exe/electron.exe名称；pin出生只来自原成功读取点，不补读未知/Fake pin，不将缓存投影当作完整出生或GUI认领证明。

验证采用7类Fake红例：查询零行/异常、owner拒绝、字段与出生/快照绑定、窗口失败、角色拒绝、慢返回、node校验。覆盖属性/查询次数不增加、隐私哨兵及伪造附注不泄漏、不同PID不串诊断、清理失败不覆盖首错、所有pin正常释放或按既有机制保留到重试；局部加载后的factory闭包/worker与caller传播也需验证。

冻结05及更旧闭包/claim/结果/P1原件不改。本地完成、验证及提交后停止；真实再测必须另批全新P2身份，不续采05，不启动客机/产品，不建实际P2run/manifest/输出/claim，不进P3/R4。
