# 中国法律文书脱敏工具

署名：金桥百信（深圳）律师事务所 李金海

> 当前阶段：P00-P03、T04.1-T04.5、T05-T09（含 T08.4）已完成（T04.4/T04.5 仅限受控维护；T05-T09.5 仅限合成语料；WB-02 八动作已接 IPC；WB-03 安全出图与复核就绪已接通；WB-04a 已完成（本机合成验收）；WB-04b 已完成（本机合成验收）；WB-04 发布链已收口（本机合成））；P05 剩余 IPC 与律师端界面属 P06，P05 全板验收待收口

WB-02：[验收](docs/WB-02-验收对应表.md)。WB-03 状态：已完成：[收口](docs/verification/WB-03-收口核验.md)。WB-04a–WB-06 已收口（本机合成）。WB-07：[重新收口验证](docs/verification/WB-07-验收.md)。WB-08：[第17次结果](docs/verification/WB08-R4-第17次完整复测-20261116.md)：第1步工具就绪FAIL、2–10 UNKNOWN，未开18；[P2第十一次](docs/verification/WB08-P2-第十一次只读诊断-20261119.md)FAIL，1启动/0采样，关闭未核证。distributionAllowed=false，WB-09待验。

Windows 本地离线脱敏工具，由律师复核；正式产品为 Electron/React/TypeScript/受控 Python，网页 Demo 仅用虚构数据。

## 开始一个开发任务

先读 [项目导航](docs/项目导航.md)，按编号定位 [产品任务书](docs/产品设计与分阶段任务书.md)，再读相关源码和测试；当前进度与验收标准以任务书为准。

遵守 [项目操作规则](agents.md)。[操作日志](docs/操作日志.md) 按需追溯；历史版本见 Git。

## 当前能力与边界

- 已交付桌面骨架、工作区、导入、路径授权、Agent 数据策略和中断恢复；源码在 [desktop](desktop/)。
- 已交付 MarkItDown 适配、受控进程通信、Office/文本转换及文字 PDF 检查与 MinerU 转交。解析器源码在 [python-core](python-core/)。
- MinerU 固定版本/模型、隔离适配器及合成扫描 PDF OCR 已完成；页面、段落、表格和图像保留页码及坐标。正式案件门禁仍关闭，完整脱敏流程尚未验收。[T04.3 说明](docs/verification/T04.3-扫描PDF-OCR验收.md) 记录实测结果与边界。
- 自动路由与回退已完成合成材料与受控维护范围内的验收：固定抽样选路、自动模式单次回退且无第三次尝试、强制引擎、不可覆盖的路由记录、启动恢复幂等，律师可在识别页重试。界面窗口验收与真实进程路由验收（6 个作业）均已通过。[T04.4 说明](docs/verification/T04.4-自动路由与回退验收.md) 记录实测与边界。
- OCR 质量指标已完成端到端验收：空白率、乱码率、置信度（模型自身对数概率）与抽样对照进入质量报告，扫描件仍路由到 MinerU；无可评分 token 的块保留为「未评分」而不记 0 分。[T04.5 说明](docs/verification/T04.5-OCR质量指标验收.md) 记录实测、修复的真实缺陷与边界。
- 敏感信息引擎已完成类别策略、规则模块化、结构化号码校验与法律实体识别：姓名、企业、法院、案号、地址、账户六类**开放集合实体**与身份证、电话、银行卡、邮箱、车牌、统一社会信用代码六类结构化类别**共用同一 Finding 模型**，12 类全部可选，律师选哪几类就只报哪几类。开放集合不可能降级，故没有 `-unverified` 变体，姓名与账户另以候选前标签为定义性条件；代称用**全案编号**（同一自然人在 3 份文书上只得 1 个代称，锚定须身份证校验位成立、同句且距离受限），身份证号不同的**同名异人自动拆分**，**无号码可依的同名者引擎弃权**——不分配代称、案件记为未完成、拒绝产出脱敏稿，直到律师给出分组决定。归一化只折叠空白、全角半角与字母大小写，不猜繁简体或 OCR 混淆。[T05.1](docs/verification/T05.1-敏感信息引擎验收.md) 至 [T05.4](docs/verification/T05.4-跨文件实体解析验收.md) 记录实测数值与边界。
- 映射加密已完成：代称到原值的映射是**唯一能撤销脱敏的产物**，故**每案一把钥匙**，盐随信封落盘。两条泄漏路径各自具名拒绝：**发布区在分节检查之前**拒绝，**日志守卫整条丢弃**含密钥材料的记录；回执只含计数与摘要。[T05.5 说明](docs/verification/T05.5-映射加密验收.md) 记录实测与边界。
- 后续扫描件质量、律师复核、正式发布与恢复等，以任务书中的对应任务状态为准。不要把 Demo 交互当成已交付的正式业务能力。

## 本地开发

已有依赖时在仓库根运行 `pnpm dev`；首次才需 `pnpm install`，勿重复安装。

```powershell
pnpm dev
pnpm build
pnpm start
```

完整命令定义见 [package.json](package.json)。常用验证：

```powershell
pnpm test
pnpm lint
pnpm typecheck
pnpm schema:check
```

`pnpm test` 包含产品及 Demo 自动化测试。按当前任务验收标准追加相关原生进程、窗口或离线验证。首次缺少固定 Python 运行时时，由开发者显式运行 `pnpm prepare:python`；应用不会自动下载运行时。

运行环境与离线包见 [MinerU 说明](references/mineru/README.md)、[MarkItDown 说明](references/markitdown/README.md)。这些目录虽不在默认读取范围，部分测试仍依赖其中素材，不能当作垃圾清除。

## Demo 与离线展示

```powershell
pnpm --dir demo dev
```

网页版源码见 [demo/app](demo/app/)、测试见 [demo/tests](demo/tests/)。律师现场展示使用 [OFFLINE-LAWYER-DEMO-01](demo-standalone/lawyer-showcase/README.md)：解压后双击、虚构案件四步交互。验证见[交付记录](docs/verification/OFFLINE-LAWYER-DEMO-01-20261117.md)；[旧演示包](docs/离线演示包交付.md)保留。演示不处理真实案件。

## 协作要求

每次只实施已确认范围；补充或更新相关测试，全部要求的测试和验证通过后创建对应本地 Git commit。未经用户同意，不得配置远程仓库、push 或同步 GitHub。完成后更新简短操作日志，供后续任务定点交接。
