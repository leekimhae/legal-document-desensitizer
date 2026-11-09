# WB08-OCR-DIAG-01 最小诊断与单扫描件复验规格

用户已明确采用上一轮失败复核中的最小补证方案，并授权“补充最小诊断记录，再只针对扫描件定向复验，不重复前五份或增加断网场景”。本规格据此直接执行，不重复征求方案许可。原始失败与关闭后副本见当前主目录`docs/verification/WB08-OCR隔离失败复核-20261109.md`。

## 范围和选择

只补充可定位首因的私有诊断，不修正尚未证明的根因、不放宽安全条件。仅进程内ring不能在退出后保留证据；只在最终错误附加字段也会丢失中途失败。因此选择Main有界JSONL观察器，加Native/worker私有诊断帧。日志失败不改变业务结果；协议仍严格拒绝非法帧。

基线是实际候选业务9dbbd2ff、源码工作树10fbcbd2e；软件ZIP SHA49286776fc49b23569767766202111e6616474924d54a847eebd2cdc41b16c80。主目录当前其他版本/25项已有改动不得混入交付。若管理工具的工作副本挂接未能完成，先在当前开发分支完成独立模块；最终构建使用固定10fbc源码的受控临时快照及显式overlay，不使用当前主目录全部源码构建。

## 闭合诊断契约

诊断ID固定`WB08-OCR-DIAG-20261109`。只包含UUID、版本、事件序号、单调时钟毫秒、固定事件/阶段/错误码、布尔结果、数字errno/winerror/HResult、计数、原预算及清理标志。禁止材料正文、原文件名/路径、秘密、原始异常message/stack或任意extra。未知错误码映射为固定UNKNOWN_CODE，不落盘任意字符串。

阶段固定为：main-start、main-grant、main-bind-output、prepare-sent、native-intent、native-runtime、native-runtime-acl、prepared、grant-applied、run-sent、started、worker-job-check、worker-runtime、worker-network-denial、worker-model-load、worker-progress、native-failure、exited、revoke、native-cleanup、cleaned、host-close、fault、abort、final。

Native/worker载荷的固定键为`phase/outcome/elapsedMs/code/osError/errno/winerror/count`；outcome为started/passed/failed/observed，数字OS字段允许null，毫秒0..900000、计数0..1000000。code必须是固定Native或IPC错误码集合/null，不允许任意文本。Main记录到达序号及自身elapsedMs，不能把不同进程的相对时钟当成同一时钟。

worker通过独立的`type=diagnostic`私有帧传递该载荷，拥有独立diagnosticSequence，不占原业务sequence。Native仅在MinerU分支严格校验并转为host诊断事件；原业务progress/result/error保持旧字段和序列。host事件固定为`protocolVersion=1/type=host/event=diagnostic/jobId/diagnosticSequence/source/diagnostic`，source为native/worker。限定每job的诊断帧数量，不能用诊断流重置业务超时或绕过原阶段顺序。

Main私有日志放在工作区根的`.mineru-diagnostics/<workspaceId>/<jobId>.jsonl`，不放OCR输出目录、恢复意图目录或Agent发布目录。目录必须由Main从store根派生，不能由renderer输入；拒绝已知链接/重解析重定向和既有同名日志。逐事件追加，单job最多256条/128KiB，保留截断/写失败状态；观察器或写入异常不得替换原错误。保存首因和最终隔离覆盖原因，不依靠最终一个ISOLATION_REQUIRED猜阶段。

## 保持不变的边界

- prepare600000ms、cleanup180000ms、单件请求840000ms；WSA10013判据不变，不接受其他网络错误代替隔离通过。
- Job/AppContainer、源完整性、ACL授予/撤销、清理及失败关闭规则不放宽。必要时只将主目录Native源码对齐实际候选中已有的18行DACL修复，不将其误记为本轮新放行。
- 不运行原G或full，不改旧once/失败/冻结标记，不同步GitHub，不安装模型或开发依赖。
- 前五份不导入/解析第二次；失败记录不删除。新复验仅materialId ad2f1b77-485d-4e5b-a151-798a43fc8d03、sourceSHA120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828、原案679743d2-82ea-442b-bdd2-e07ab9d1a392，一次GUI单件请求，记录新job。
- 后续只采用应用禁网并保留UU，不新增整机断网或其他网络场景；规则部署必须仅针对本软件的精确可执行文件，不改全局网络策略/UU。配置失败即停，应用仍以普通用户运行。

## 构建与交付

Python已被MineruHost编译钉定，改adapter/worker必须同步重建MineruHost。避免修改共享stdio，尽量不更新其他Native助手。受控Main构建仅生产入口及其真实chunk闭包，Renderer/Preload不改。同步更新便携文件清单和使用说明计数/字节固定点；保留原full和原案。

小增量安装器先核所有before摘要和普通进程关闭状态，再以CreateNew建立独立备份/本轮标记；任何不符不修改产品。完整载荷先校验，失败保留现场。回滚只在目标仍等于本轮after时恢复，不覆盖其他后续改动。不借用旧G/full标记。收集器只复制本案和本案私有诊断，不扫七个旧工作区；记录实际禁网规则和应用来源。

## 验证

使用受控Host/临时文件/假socket证明：首因和最终覆写可分辨；阶段顺序与业务原结果不变；writer异常不改业务；只允许闭合安全字段；退出前已有记录；两个job不串号；序列/截断/字节上限正确；网络10013矩阵不变；Native私有诊断不破坏业务sequence；无额外OCR输出文件。运行相关协议/监督器/Python测试、类型/schema/静态检查及构建闭包/安装回滚检查，不重跑历史失败的完整套件。
