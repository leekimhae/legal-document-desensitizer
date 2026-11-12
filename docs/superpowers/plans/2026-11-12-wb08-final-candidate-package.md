# WB08 最终候选软件与素材完整复测包

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`). 不推送GitHub；实际目标机验收结果待用户执行后核收。

**Goal:** 停止基础检查，交付正确R2来源、修复UI03的完整便携软件与全业务素材，使原T无开发依赖实体机可在新目录从头完成本轮业务和离线复验。

**Architecture:** 产品代码在native管理的R2隔离检出修改，Main仅保留工具/资料且25项既有脏路径不动。可信R2清单与精确zip载体重组完整基线，再以新源编译的干净renderer替换、重建完整manifest；软件与素材分目录，外层一次解压，不依赖旧包增量覆盖。实际渲染测试、包闭包/运行时/哈希及独立审阅通过后交用户新run。

**Tech Stack:** 现有Electron44.1.1/React19.2.8/Vite、便携Python3.12.10、固定MarkItDown/MinerU CPU runtime及模型；复用本地依赖/原ZIP，禁止自动重装或下载。

**Spec:** 用户2026-11-12最新三项收尾和“完整软件＋素材直接重新测”请求；[业务剩余](../../../artifacts/WB-08/final-closeout-20261112/business-remaining.md)、[正式前置](../../../artifacts/WB-08/final-closeout-20261112/formal-prerequisites.md)、[任务书](../../产品设计与分阶段任务书.md)。

## Global Constraints

- 基础检查取消。用户授权覆盖已知修复、完整业务链及最终候选复测、离线/干净机/正式项准备与新有界run；旧失败/旧once/旧0预算保留，不重启旧控制器、不自动重试。新G/full准入/超时/次数在身份具体后单列。
- R2业务源`6e9975e6c563c71a968fd728514551b0a66574ab`，原资产归档`c1c30fb2`，可信便携清单`1bfd4497…90380b`/30453项/3851285760B。Main旧产品源码不可直接替代；新源码提交与工具/证据提交分列。
- WB08原要求是无开发依赖机器或VM，不要求必须新OS/格式化。T与开发机不同、用户未装开发依赖可作本轮候选；旧软件/测试包/旧工作区/外部缓存归档隔离后，用新中文目录普通用户和实际运行证据判定。VC++/WebView等真实系统前提照实记录，原件和备份不删。
- UI03只修四tab：选中白字、未选中蓝字，保留切换/功能/IPC语义；真实完整styles顺序验证，不以正则样式断言替代可读性。
- 新包自带Electron、两个Python、普通解析依赖、MinerU/模型/Native，不借旧安装/PATH/外部模型。所有文件与manifest闭合，清理只限本次新stage；未核源不混入。
- 模型/依赖包按锁复用；新全业务素材含双TXT/无外链DOCX/HTML表格/文字PDF和全新两页纯图扫描，损坏输入独立目录。原第六份扫描已耗范围不复用为新运行，旧CM17案不改。
- 网络方法为应用禁网保留UU，不整机断网、不改系统时间。旧01只保护旧路径；新路径规则/恢复及流量证据另绑定新候选，不把配置读回等同真实拒绝。新包先完成可审阅，再现场应用。
- 25项保护脏路径、失败证据、旧包与Junction保持；每阶段相关测试及本地commit，不推送。

## Review Focus

1. 载体中字节不同/缺件不能用同名文件凑数；zip/原生/引擎/锁/启动器与源根绑定，物化失败保留，不生成可误用成功包。
2. 输出路径逃逸、源/目标重叠、reparse及既存输出必须拒绝；不改源或旧资产。
3. CSS级联顺序必须同真实App；四tab正常/焦点、唯一面板和IPC行为保持。系统DPI与Electron zoom分别记录。
4. 新扫描必须有新图像内容/真值且无文本层，不得旧06改名；正例无坏外链，诱饵不得误报，损坏文件单独负例。
5. 授权撤销/自然到期/换版必须实际旧grant读取零正文；普通UI清掉grant不等于后端拒读；探针与人工关键操作区分。

## Task 1：R2隔离与UI03

- [x] native创建/attach的隔离路径`E:\CodexData\Home\worktrees\wb08-final-candidate-20261112\2026案件脱敏软件`核HEAD/status，复用Main node_modules链接、不安装；本回合新根命令需显式escalated路径权限。
- [x] `desktop/renderer/src/release.css`及现有`wb08-ui-populated`真实App夹具先修测试盲区/RED，再用`.release-panel`范围特异性解决晚加载通用按钮颜色覆盖。四场景四tab往返、computed-style/≥4.5对比度/焦点/唯一面板/零切换IPC。
- [x] 相关UI、type/lint/schema和必要renderer构建通过，独立审查与本地源码commit。真实目标125%/150%系统DPI和全业务仍待现场复验。

## Task 2：精确完整载荷

- [x] 现有R2 manifest路径预检，4279个缺失/错字节文件的原ZIP载体CRC/大小/SHA已逐项匹配，map missing0；不执行上传脚本。
- [x] `tools/wb08/materialize-final-r2-payload.mjs`及轻量测试：trusted manifest逐文件SHA/bytes，4279 map优先，其余Main映射；全部30452行与manifest自身复原为全新baseline，未知差异拒绝，源不改。
- [x] 实际物化到Main `releases/wb08-final-20261112/r2-payload/法律文书脱敏助手-便携版`并核全体，不重复解模型到多处或将巨型ZIP存入Git。
- [x] 从新源码构建干净renderer，替换新stage的renderer并记录差异；重建完整portable清单/说明和外层测试包。闭包、CRC/大小/全SHA、源/产物绑定及独立复核通过，候选仅为待验，不宣称终验。

## Task 3：全业务素材与现场包

- [x] `materials/`及manifest、`wb08-final-materials.test.mjs`先RED→GREEN：复用可信五份普通合成输入，生成全新两页纯图扫描、真值/验证、坏输入独立；原件SHA固定。
- [x] 外层包包含软件、素材、简明全链清单、版本摘要、收据/回滚及原T隔离办法。路径长度按完整解压目录核定，资料不混进软件manifest。
- [ ] 全业务/尚未覆盖项一次分组排程，授权负例探针明确实际实现/待验；新候选自检/正常UI/离线/系统DPI/恢复等各有原始结果，不把脚本替代关键人工操作。

## Task 4：正式收尾与交付

- [ ] 6项旧origin失配与49个旧full失败归类定点处理，原证据不改；为当前源根/候选生成新正式代，保留原reader条件。
- [ ] 满足具体新准入后单次新G（init1/G1、自然两段严格>30且<120秒/重叠/双权限），成功后同业务版单次full；失败保存并停止该轮，不以忙等或删除标记凑过。
- [ ] T可作无开发依赖机候选，成组现场新run执行完整业务/离线/受影响UI；原件/产物/日志和实际权限/硬件/系统/DPI统一回交。未通过项明确，不提前WB09/分发/生产放行。
- [ ] 更新主任务书/操作日志/交付记录，源码commit与工具记录commit分开；全部必要验证完成的交付包可直接给用户，整体尚未通过保持待验。

## 本轮交付结果

完整ZIP 30,475成员、2,352,511,633B，SHA256 a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a，独立.NET逐成员SHA全部通过；source 5c1108ac，软件清单893ad2cb…d8f4。实际stage为 releases/终测软件/法律文书脱敏助手-便携版；物化05 receipt保留历史原路径，移动有candidate-tree-receipt记录。

授权诊断5件/收集4件与新路径禁网6件已经闭合审阅；成组业务清单及结果表随包。自动收集不含全局OCR诊断，本轮UUID日志按独立补充回收说明采，不重跑OCR。Task4旧失败/来源归类已完成；新正式代/G/full及T现场运行仍待，以上未勾项保持未完成。工具/记录本地提交；旧25项脏路径不变，不推送。
