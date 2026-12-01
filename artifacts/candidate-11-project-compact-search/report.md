# WB08-UI-02：整卡紧凑字号 + 小搜索按钮

接手 `382f2d46`；任务 `task_ca0cb3949629` / Dispatch `ctx_01b9ae65c9f2`。合并主控转达的用户追加「再补充一个小的搜索按钮」。独立完成，无子代理，不推 GitHub。

## 修改范围

- **整张本机项目卡片**标准案名/复制目录/移除为 **11px**，状态/短目录时间为 **10px**。案名字重700→600，实际行高19.8→15.95px，状态/时间行高18.2325→14px；按钮行高21.45→15.4px，但命中盒仍至少28px高。
- 卡片上下padding8→6px、内部gap6→4px、标题到状态gap4→3px。名称/目录完整自然换行，不clamp、不省略；列表可收缩轨道/纵向滚动保持。放大/特大案名/按钮仍 **16/19px**、状态/目录 **15/18px**，可读性设置有效。
- 只修改本机项目区域CSS/组件；其他步骤正文、全局13/16/19px字号变量、业务IPC/确认/剪贴板边界未改。
- 本机项目标题旁新增28×28px放大镜（SVG14×14px），默认收起，有可访问名称、title、aria-expanded/controls与可见焦点；展开自动聚焦有标签搜索框。按已有可见名称（含重名短ID）本地trim+大小写兼容部分匹配，不排序或持久化/修改projects。清空/收起恢复完整原序，Escape收起并归还焦点；无匹配明确显示「没有匹配的本机项目」。刷新保留筛选，行的打开/复制/移除沿用原处理函数。
- 实窗发现初版标题计数换行会挤压展开首卡，进一步紧凑本机项目标题/计数padding和heading间距，14案标准标题、计数、搜索、刷新可以同行；新增展开搜索后首卡两按钮无需滚动断言。

## 同条件真实窗口与计算字号

实际可见 Electron44.1.1 BrowserWindow，生产renderer / sandbox preload / 未覆盖的生产CSS；相同14个虚构案（11个普通名、两个重名长案、一个80字案）、相同窗口与纵滚窄栏。视口为CSS内容尺寸，DPR=1；不是Windows外框/跨DPI客机。行数为Range实际绘制文字矩形的不同top，不用高度估算。局部PNG直接capturePage裁出，没有图片缩放或拼字。

代表案名「合成测试项目13号建设工程款争议案」：

| 部件 | 修前真实字号 | 最终真实字号 | 修前→后行高 | 其他 |
|---|---:|---:|---:|---|
| 案名 |12px|**11px**|19.8→15.95px|字重700→600，仍2行|
| 状态 |11.05px|**10px**|18.2325→14px|独立一行|
| 时间/短目录 |11.05px|**10px**|18.2325→14px|独立一行|
| 复制目录/移除 |13px|**11px**|21.45→15.4px|盒高29.4375→**28px**|

| 标准视口 | 侧栏/列表client px | 名称宽 px | 普通案名行数前→后 | 卡片高前→后 px | 最终列表视口高 px |
|---|---:|---:|---:|---:|---:|
|1200×780|168 /119|105|2→2|138.469→**113.875**|**174**|
|1440×900|172.797 /124|109.797|2→2|138.469→**113.875**|**240**|
|1000×700|220 /171|157|2→2|138.469→113.875|173|
|960×640|936 /899|自然文本宽|1→1|118.672→97.938|240|

- 两窄栏11个普通名均≤2行。1200×780卡片实宽115px；两个按钮为 **61.5×28 /39.5×28px**，同行且同时完整可见，不靠缩小可点盒。卡高下降24.594px（约17.8%），按钮文字13→11px的区别在同条件局部截图可直接对比。
- 8个尺寸/字号组合均无横向溢出、卡片边框/文字在列内；32次普通/80字卡片双按钮真实elementFromPoint滚动命中通过。特大长名可以高于列表，保留完整纵滚，不宣称整卡同屏。3个字号重载持久化通过，其他步骤全局字号变量仍13/16/19px。
- 搜索验证中文trim部分匹配、Latin大小写、重名ID、无结果、清空/收起原序、隐藏当前案不改变选择、刷新保留筛选，以及从筛选行正确打开/复制/取消和确认移除。4组搜索布局（1200、1440、960标准、1200特大）控件/输入框均在列内；前三组展开搜索后首卡两按钮无需滚动也完整可见。真实store/session回读与外部目录保留通过。

### 修前后与搜索截图

- **1200×780局部**：[修前整卡](before/screenshot-narrow-sidebar-card.png) / [最终整卡](final-window-v3/screenshot-narrow-sidebar-card.png) / [最终实际包内整卡](packaged-window-final/screenshot-narrow-sidebar-card.png)
- **1440×900局部**：[修前](before/normal-card.png) / [最终](final-window-v3/normal-card.png) / [包内最终](packaged-window-final/normal-card.png)
- 同条件全窗：[修前1200](before/screenshot-narrow-sidebar.png) / [最终1200](final-window-v3/screenshot-narrow-sidebar.png) / [修前1440](before/normal.png) / [最终1440](final-window-v3/normal.png)
- 包内搜索：[默认收起全窗](packaged-window-final/search-collapsed.png) / [展开局部](packaged-window-final/search-expanded-narrow-local.png) / [展开全窗](packaged-window-final/search-expanded-narrow.png) / [最小窗](packaged-window-final/search-expanded-minimum.png) / [特大](packaged-window-final/search-expanded-largest.png) / [筛选结果](packaged-window-final/search-filtered.png) / [无结果](packaged-window-final/search-empty.png)
- [修前原始读数](before/measurements.json) / [最终原始读数](final-window-v3/measurements.json) / [最终对比汇总](final-window-v3/summary.json) / [包内最终汇总](packaged-window-final/summary.json)
- [包内32次按钮滚动命中](packaged-window-final/scroll-proof.json) / [搜索布局和行为](packaged-window-final/search-proof.json) / [store/controller/IPC行为](packaged-window-final/behavior.json) / [字号持久化](packaged-window-final/font-persistence.json)

## 验证与失败保留

- [最终生产构建/类型](logs/build-final-v3.log)通过；[lint](logs/lint.log)0 errors/83既有warnings，新增/最终测试文件[局部lint](logs/header-scoped-lint.log)无新增问题；[schema check](logs/schema.log)通过。构建Node26.13.1/pnpm11.19.0；仓库要求Node24.19.0的warning保留。
- [79项项目/IPC/renderer/导航定向回归](logs/regression-final.log)通过；[3项ZIP CRC](logs/zip-tests.log)通过；[最终生产实窗](logs/final-window-v3.log)1/1通过，包含8布局/字号、32按钮滚动命中、3字号持久化、长反馈及完整搜索矩阵。按不同用例计**83项通过**，另有实际包内同用例1/1通过，不把重复运行叠加成不同用例。
- 额外误纳入的旧 `project-progress-board.test.mjs` **4项未通过**：[原日志](logs/regression.log)。前三项按精确LF切段却读取CRLF文档而返回undefined，第四项要求旧导航链接标签「进度看板」，当前为「进度」。三输入的Git blob相对382f2d46相同，[实际字节/CRLF证明](unchanged-inputs.json)；不为本轮UI改旧快照/导航，不称全套通过。
- 首次后台showInactive窗用sendInputEvent键盘未触发：[日志](logs/final-window.log)；改为CDP原生键盘事件、不抢Windows焦点后完整通过。首版展开搜索按钮不完整可见被新增断言抓到：[日志](logs/final-window-v2.log)，进一步压紧标题后最终通过；不删失败记录。
- 旧T01.4总体验收文案/证据失配和上轮MarkItDown退役源排除合成测试限制仍未扩修，本轮没有再冒充运行全仓库测试。包内全成员实核与中文目录自检单列，不拿旧合成断言代替真实ZIP核验。

## 最终完整 Candidate 11 ZIP

产品/测试本地提交 **`cc911ca69355202ad5d4e33226d555f4191d79c5`**，后续标题紧凑修正 **`0c974c42ec95d3cdcefbd53476e268a8cf018e17`**；以0c974c42构建最终full，其后仅证据/日志收口，无产品字节变更。

已沿原full流程重打、实核、解压自检并完成包内实窗后，核对旧SHA保护并只替换原路径 [`releases/candidate-11/PaddleOCR-offline-candidate-11.zip`](../../releases/candidate-11/PaddleOCR-offline-candidate-11.zip)。

|字段|最终实测|
|---|---|
|ZIP字节|**481,542,568**|
|SHA-256|**`58bdaecae4805641f7ca5812bf7658f30681371ff850cb6e58e00e1a8f411972`**|
|成员/逐项载荷核验|16,540 /16,539（清单自排除）|
|展开载荷字节|1,203,030,474|
|对当前源码/构建绑定|88项|
|实际包内新样式守卫|**18/18**，并核验搜索名称/控件/无结果代码|
|Paddle runtime/模型|16,077 /11文件对原锁，revision未换|

[最终ZIP逐项CRC/大小/SHA/安全排除/模型/新样式核验](zip-verification-final.json)通过；解压到新中文目录「最终中文目录自检」，仅系统PATH并清除开发Node/Python/renderer环境，包内Electron→包内Python运行且等待退出、强制检查结构化marker，实测 [PORTABLE-SELF-CHECK-OK](extracted-self-check-final.json)，16,539载荷缺失/不符0、Python3.12.10/v5 email smoke正常，不把GUI exe空输出当成功、不冒称OCR。

最终ZIP解出的**Electron /renderer /preload**再跑同一实窗 **1/1通过**：[日志](logs/packaged-window-final.log)。8布局/字号、32按钮滚动命中、3字号持久化、4搜索布局与筛选行操作全部通过，标准两窄栏仍2行、卡高113.875px、收起/展开均可见首卡双按钮。

- [final full构建日志](logs/package-final.log) / [核验日志](logs/verify-zip-final.log) / [中文目录自检驱动](self-check.mjs)
- [最终交付路径重新读大小/SHA绑定](delivery-binding.json) / [交付日志](logs/delivery.log) / [最终提交和保护文件状态](final-state.json)

替换前原ZIP为`88b382af…fd7c6ec`，本轮previous-full.zip保留同SHA副本；final-full.zip与最终原路径重新读出的字节/SHA一致。早期rebuilt-full.zip和packaged-window/仅是标题再压紧前的中间验证，**不是最终交付**，以`final-full.zip`、`zip-verification-final.json`和`packaged-window-final/`为准；没有移动/改名/归档任何发布或案件目录。

## 边界与保护

生产renderer/preload与真实project controller/store/session经测试IPC relay；确认答案/剪贴板接收端是适配器，非原生确认窗/系统剪贴板验收。包内Electron/renderer/preload实窗也不冒称完整生产Main/独立无开发依赖客机、跨DPI、OCR、七条exe拒网或正式G/full/R4验收。WB07 distributionAllowed=false、WB09法律门禁维持，不修改全局网络/UU。

保护接手`artifacts/T04.4/task3-ui/recognition.png` SHA-256 **`2e982922d3433a35db8d1e4cdd05ac29c053a028baf87f5471335d05a8a0dea4`**，不加入提交。无GitHub推送，无发布目录或案件目录移动/改名/归档；仅在最终核验后覆盖授权原路径ZIP，替换前核对旧SHA并保留本轮副本。
