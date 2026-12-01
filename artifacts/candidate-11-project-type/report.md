# WB08-UI-02：案名标准字号与窄卡片两行微调

接手 `2b023a72`；任务 `task_483a1bfcafe4`，Dispatch `ctx_b9b7ce6a7d14`。用户反馈「字体太大了，可以小一点，尽量不要换三行」。没有子代理、无 GitHub 推送。

## 修改范围

- **仅本机项目案名**标准字号 13→**12px**；现有「放大 / 特大」仍 **16 / 19px**。全局正文变量 13/16/19px 与其他模块完全不动。
- 列表左右 padding 4→2px，卡片 10→4px，不改变侧栏轨道宽度。
- 操作按钮按内容分配宽度（`flex:1 1 auto`），左右 padding 6→4px、间距 6→4px；最小高度仍 28px。标准两按钮可以同行，放大时按宽度自然换行。保留焦点和安全确认行为。
- 保留完整换行、无 ellipsis / clamp，不改项目列表、切案、确认或复制业务代码。

## 同条件生产实窗测量

实际可见 Electron 44.1.1 BrowserWindow + 生产 renderer / sandbox preload / CSS，不是抽离组件，不覆盖任何 CSS 宽度。保持与上版一样的 14 案完整生产布局，有纵向滚动条。尺寸是 CSS 内容视口，DPR=1；不是 Windows 窗口外框或跨 DPI 客机验收。名称行数来自 `Range.getClientRects()` 的实际行顶坐标，非字号/高度推算。

真实用例 **「合成测试项目13号建设工程款争议案」**，同类 3–13 号共 11 案；另有两个重名长案与契约上限 80 字中英混合案名。

| 内容视口 / 设置 | 侧栏 / 列表 client px | 名称宽修前→修后 px | 名称字号修前→修后 | 行数修前→修后 |
|---|---:|---:|---:|---:|
| 1200×780 / 标准 | 168 / 119 | 89→105 | 13→12px | **3→2** |
| 1440×900 / 标准 | 172.797 / 124 | 93.797→109.797 | 13→12px | **3→2** |
| 1000×700 / 标准 | 220 / 171 | 141→157 | 13→12px | 2→2 |
| 960×640 / 标准 | 936 / 899 | 211.047→194.813（自然文字宽） | 13→12px | 1→1 |
| 1200×780 / 放大 | 168 / 119 | 89→105 | 16→16px | 4→3 |
| 1200×780 / 特大 | 168 / 119 | 89→105 | 19→19px | 4→4 |
| 1000×700 / 特大 | 220 / 171 | 141→157 | 19→19px | 3→2 |
| 960×640 / 特大 | 936 / 899 | 308.438→308.438（自然文字宽） | 19→19px | 1→1 |

- 标准 11 个同类案名在全部 4 个尺寸均≤2 行。两窄侧栏卡片实宽 115 / 119.797px，卡片高 **138.469px**，列表视口高 **145 / 238px**，两按钮**同时完整可见，无需先滚动**。1200×780 按钮宽 **63.5 / 37.5px**，没有缩短按钮文字；列表 clientWidth=scrollWidth=119px。
- 8 个组合均横溢为零。标准/放大/特大在 1200×780 的 80 字案名实际 **10 / 13 / 16 行**，不强求超长名称≤2 行。列表可内部纵滚；每组都实际滚至普通/80 字两卡的复制和移除按钮，**32 次 elementFromPoint 命中通过**，按钮均在侧栏边界内。特大长案一张卡高于视口属于完整可滚读，不伪称整卡同时可见。
- 三个字号分别重新加载生产页面，设置与 localStorage 均保持，名称为 12/16/19px，全局正文仍13/16/19px。

### 可点击的同条件截图与原始读数

- 1200×780：[修前 3 行](before/screenshot-narrow-sidebar.png) / [最终 2 行与两按钮](final-window/screenshot-narrow-sidebar.png)
- 1440×900：[修前 3 行](before/normal.png) / [最终 2 行与两按钮](final-window/normal.png)
- [最终放大](final-window/large-font.png) / [最终特大](final-window/largest-font.png) / [80 字案名底部操作滚动可见](final-window/largest-font-long-actions.png)
- [修前原始测量](before/measurements.json) / [最终逐卡/逐部件测量](final-window/measurements.json) / [紧凑对比汇总](final-window/summary.json)
- [32 次滚动命中读数](final-window/scroll-proof.json) / [字号持久化](final-window/font-persistence.json) / [真实项目行为](final-window/behavior.json)
- [汇总脚本](summarize.mjs)：`node artifacts/candidate-11-project-type/summarize.mjs`。

## 验证与过程结果

- 新字号断言在接手生产构建上实际 RED（13≠12），[失败日志保留](logs/rows-red.log)。修前同条件全部测量正常完成。
- [最终生产构建与类型](logs/build-final.log)通过；[lint](logs/lint.log) 0 errors / 83 个既有 warnings；[IPC schema](logs/schema.log)19/19。构建机 Node26.13.1 / pnpm11.19.0；仓库期望Node24.19.0 warning保留。
- [项目/IPC/renderer/导航等 82 项](logs/regression.log)通过。
- [最终局部项目/打包/大文件 CRC 补测](logs/final-regression.log)14/15（其中5项为前述项目用例重跑），[生产实窗](logs/final-window.log)1/1通过，包含8组布局/字号、3组80字反馈、32次操作滚动命中和3次字号持久化。
- 按不同用例合并 **92 项通过、另 1 项旧打包断言失败**，不称全套通过。失败的 `Paddle full profile selects only...` 构造已删除的 `markitdown_adapter.py / markitdown_runtime.py` 后仍要求旧源码排除，与前轮已移除死排除的 profile 不符；该测试、profile、walk 相对2b023a72[无修改（Git 原始字节 SHA 对照）](unchanged-packaging-inputs.json)，没有为字体任务扩修或改绿旧断言。实际完整 ZIP 的载荷/安全排除另行实核，不以此合成旧断言替代。
- 首版仅调名称/卡片已实现两行，但1200×780两操作按钮仍堆成两行；据截图进一步微调按钮内容宽度与 padding，加入标准整卡/双按钮无需滚动断言后重新生产构建实跑通过。首版日志保留为 `logs/after-window.log`，最终以 `final-window/` 为准。

## 完整 Candidate 11 ZIP

源/测试本地提交 **`6ce76b785eec20ccb77fd74c86d5f573689528a0`**；之后仅本轮证据/文档收口，没有再次改产品或构建字节。

沿原 full 流程重新构建 [`releases/candidate-11/PaddleOCR-offline-candidate-11.zip`](../../releases/candidate-11/PaddleOCR-offline-candidate-11.zip)：

| 字段 | 最终实测 |
|---|---|
| ZIP 字节 | **481,541,650** |
| SHA-256 | **`88b382afd463e56bbd8b692261dacb8838d8eec049fdb53704d40d51cfd7c6ec`** |
| ZIP 成员 / 逐项已核载荷 | 16,540 / 16,539（清单自排除） |
| 展开载荷字节 | 1,203,025,689 |
| 实际载荷对当前源码/构建绑定 | 88 项 |
| 实际 ZIP 样式守卫 | **11/11**（含12px标准、16/19px放大继承、列表/卡片inset、内容宽按钮） |
| Paddle runtime / 模型文件 | 16,077 / 11，均对原锁，model revision未换 |

[ZIP全成员/CRC/大小/SHA、源码/构建、模型和实际包内CSS核验](zip-verification.json)通过；完整包先解压到本轮新中文目录，以**包内 Electron→包内 Python**、仅系统 PATH、清除开发 Node/Python/renderer 环境变量实跑，强制等待进程退出并要求 `T09.3-SELF-CHECK` 结构化marker，结果 [PORTABLE-SELF-CHECK-OK](extracted-self-check.json)，16,539载荷缺失/不符0，Python3.12.10/v5 email引擎smoke正常。不是把GUI exe空输出当通过，不冒称OCR。

又用实际 ZIP 解出的 **Electron / renderer / preload** 重新跑同一生产全布局和项目行为 **1/1通过**，8组布局/字号、32次按钮滚动命中、3次字号持久化与3组80字反馈均通过。包内标准字号两窄侧栏同样2行、两按钮同时可见；适配器边界不变，不冒称完整生产Main/客机验收。

- [包内1200×780截图](packaged-window/screenshot-narrow-sidebar.png) / [包内1440×900截图](packaged-window/normal.png) / [包内特大](packaged-window/largest-font.png) / [包内长名滚动操作](packaged-window/largest-font-long-actions.png)
- [包内紧凑实测汇总](packaged-window/summary.json) / [完整逐卡读数](packaged-window/measurements.json) / [包内行为回执](packaged-window/behavior.json) / [包内实窗日志](logs/packaged-window.log)
- [full构建日志](logs/package.log) / [实际ZIP核验日志](logs/verify-zip.log) / [解压自检驱动](self-check.mjs)
- [最终交付路径字节/SHA重新读取绑定](delivery-binding.json) / [最终源码提交、保护文件与门禁状态](final-state.json)

替换前确认交付路径仍为接手 SHA `4121d14c…a7eb935`，保留本轮 `previous-full.zip` 字节副本；只覆盖授权的最终 ZIP 文件，没有移动/改名/归档发布或案件目录。最终路径和已核源归档字节/SHA一致，具体由[带旧摘要保护的交付脚本](deliver.mjs)写出绑定。

## 明确边界

生产 renderer/preload、真实项目 controller/store/session，经测试进程 relay；确认答案与剪贴板接收端仍是适配器，非原生确认窗/系统剪贴板验收。本轮不是独立无开发依赖客机、跨DPI、真实OCR或正式G/full/R4，原T01.4旧总体验收文案/证据失配未扩修；客机、七条exe拒网、WB07 distributionAllowed=false、WB09法律门禁均不升级。

接手未提交 `artifacts/T04.4/task3-ui/recognition.png` SHA-256 `2e982922d3433a35db8d1e4cdd05ac29c053a028baf87f5471335d05a8a0dea4` 保持，不加入提交。没有移动/改名/归档发布目录或案件目录，没有全局网络/UU修改。
