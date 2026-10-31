# C02 静态应用与集成结果

根据用户最新授权与 Root 的正式 G03 计划，仅应用并验证 C02 私有工具。
UI launch budget=0；未创建 C02 config.actual、未创建真实 UI marker，未启动
Electron、Native、ACL observer、模型、原 G 或 UI 批次。正式 G03 的一次预算
和实际执行仍由 Root 独占。本子任务未暂存、提交或推送。

## 应用范围与原件保护

C02 由 Root 独立复制的17文件起步，排除运行配置。应用脚本先逐件验证这17个
原 raw，再核全部候选固定 SHA，只替换 main、prepare-scene 与 prepare-scene.test
三项，新增 helper、dialog test、真实 source fixture、legacy before 与 actual-main
绑定测试五项。当前22个代码文件已独立复制至 applied-code/；完整前后清单见
application/before.json、application/application.json、07-final-code-manifest.json。

原17项中14项字节完全不变，包括 evaluate、run、UI-flow、capture、ACL watcher
与原纯测试。main.before 只用于复现原错误；实际应用断言读取和导入 C02/main.mjs，
不读取 main.after 影子。真实 source-options 夹具仍逐项核固定7b owning 源码表达式。

C01 全部文件及原 marker 在应用前后、验证收尾均逐件 hash 相同。
原 C01 config SHA256 保持
82cfca8e6638714f3a3bdf0a7a3139b2a0ebb1dbcbccb1bbf954a0a6d4b441dc。
原失败和运行目录未操作。纯测试使用新的 fixture；其中 fake attempt.json 只是
测试夹具，不是 W2/.task-work/WB08-BATCH-OBS-02/batch-attempt.json，该真实路径不存在。

## 核心 raw 摘要与差异

| 文件 | before SHA256 | after SHA256 |
| --- | --- | --- |
| main.mjs | 607e3de7171315ae040ceb6501a49a1f578c2e72d3ab5d0c1c942bb2a3224b6c | fa9040bf4895b5c3561bd556bf89e48148b5c680ddc857144483c4908c8dbf70 |
| prepare-scene.mjs | 510c892eb10405dfdb865533dbfa7475a618f1525d3d71a80b7ae4ea16597c07 | 3ed1cf90b4d84cbd5f511bef85b35943ef5ecd36555b29d66fad602e6e74ca0f |
| prepare-scene.test.mjs | aec080d44e2bebcc71a98ce17d31c5713aaea89c7863efb04b5784090d54d601 | 9ce6b8ee898ed563c1563afab9e7c2e383045c337825d37a32f121c9c4a53483 |

新增 dialog-interface.mjs SHA256：
98536a71ccc28d91a538f5c7aa3987728b68ac350726c2f67ba0b19debc0fd5e。
保留 evaluator SHA256：
c60f212855ebec7db7ec1c7b8a388d1d8834b52e090b4a5f698efa8ea47576b0。
三个 *.applied.patch 给出实际 before→C02 差异，Git no-index exit1 仅表示有差异。

改动仅包括已独审的第二参 options 选择器适配、C02 独立位置/预备路径绑定、
required10（含 helper）以及 canonical sourceRoot 的提前字面一致性检查。
receiptTask01 与预备 attemptTask02 分离。scope01、业务7b、样本/锁、原 profile、
G 判定器及所有预算均未改。预备 marker02 路径不代表获得 UI 执行预算。

## 验证

- 03-apply.stdout：应用 exit0，3替换+5新增，C01/旧marker均未改。
- 04-c02-all-pure.log：实际 C02 九个纯测试文件，161/161通过，0失败/skip/cancel，
  stderr为空；包括 actual-main 字节绑定、真实选项、冷状态、未知/重复选择拒绝、
  helper缺pin、C01路径混入、canonical root、旧材料/预算与单次解析负例。
- 05-syntax.json：19个MJS语法检查全部exit0；原PS watcher仅作AST解析，0错误。
- 06-static-admission.json：9个 runtime/evaluator 惰性 import 后，使用内存对象
  调用实际 C02 validateScene，exit0/STATIC_ADMISSION_ONLY。对象未写成运行配置。
  required controls=10，含Electron pins=11，4件材料核验；sourceRoot 与原
  runtime.targetRoot/build.sourceRoot 的字面比较均为true。
- 验证后 C02 config.actual、新UI marker、observation-run-02、batch-inputs-02
  仍不存在；没有 product/Native/watcher/model/G/UI 启动。

旧材料通过历史原收据及当前文件读取核对；本次不声称模型/正式G/full/WB08通过。
静态集成已停止，交 Root 做新鲜独审和本地提交，再按单独正式G03计划推进。
