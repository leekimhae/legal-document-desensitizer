# 私有 UI 对话框接口修复候选（未应用、无新执行预算）

本目录只提供可审查候选、原样 before、after、patch、真实源码选项夹具和纯测试。
未修改 W2 控制文件或当次配置，未修改产品源码/调度/超时/原始日志，未打开真实
工作区或文件选择器，未重跑唯一执行。原失败和 marker 保持，G/WB08/WB09 不提升。

## 已核根因

固定产品源码 `7b59e84c4de3c500e41376752c944cc3a1739638` 的 owning
`desktop/electron/workspace/register.ts:27,35` 均使用
`dialog.showOpenDialog(window, options)` 双参重载。
create 仍传“选择发布父目录（将新建 02_Agent脱敏材料）”、buttonLabel
“在此创建发布区”和 `[openDirectory,dontAddToRecent]`。
files 仍传“选择要安全导入的案件材料”、buttonLabel“安全导入”、
`[openFile,multiSelections,dontAddToRecent]` 和固定五种扩展名 filters。

旧 main 用 `args.find(a => typeof a.title === 'string')` 找 options，先命中
第一个 BrowserWindow 的 title“卷宗工作台”。它随后委托真实原生 picker，create
请求因此未闭合。问题是重载参数识别错误，不是产品改了选项标题。
真实失败 trace 与纯测试对原始适配器的逐字复现相符。源码 raw SHA256：
`9707b50fd3f1ef1b8b9a1b4b55e3b71872960821225f48e86698e4fb9e3a7fea`。

## 候选行为

- 只接受两个参数、首参为当前实际窗口、第二参为 plain options。
- create-folder 与 import-files 均核完整 options 形状、properties、buttonLabel、
  title 和 filters；open、migration、import-folder、未知文件/目录均拒绝。
- create 前必须已有真实成功的 empty status 回执和唯一未答 create 请求。
  import 前必须已经选择 create、收到该请求绑定的成功 workspace 回执，再出现
  唯一未答 import-files 请求。被动 trace 的请求/回执顺序及 workspace 必须一致。
- 两种选择最多各一次，固定四件材料及其顺序原样返回。未知、重复、错 owner、
  错冷状态会记录、拒绝并锁住后续选择；不调用原生 picker 兜底。
- `ui-flow.mjs` 与 before 字节一致；parse-pending 仍只有原来一次点击路径，
  原预算、暂停/迟到响应拒绝和单次行为未改。

`main.after.mjs` 仅增加纯 `dialog-interface.mjs` 的导入并替换私有选择适配块。
`main.patch` 是 before/after 审查差异，`dialog-interface.patch` 是新增 helper
差异；Git no-index 的 exit1 表示存在差异。两份 patch 均未应用。
未来若采用该候选，还须另行审查工具清单/配置摘要与新 helper 的来源绑定；
本目录不授权重新执行，不更新已封存 as-run 配置。

## TDD 与验证

- `source-options.fixture.json` 对固定 owning 源码 SHA 绑定；测试解析其中两个
  真实 options 表达式，逐项核对 create、files、folder 夹具。
- `01-red.log`：10 项中 2 项证据/根因复现通过，8 项预期正确行为失败。
- `02-green-attempt.log`：28/28 通过。首次自动权限审核超时未执行，获准仅重试
  一次后的实际纯测试结果保存在此；没有运行真实软件或 picker。
- `03-cold-state-red.log`：12 项中 10 通过，新增 empty-status/因果顺序 2 项失败。
- `04-final-green.log`：12 项 dialog + 2 项 main 静态差异 + 16 项原 UI-flow，
  合计 30/30，通过、无 skip/cancel；两个候选模块语法检查均 exit0。
- 未运行 full、Native、模型、原 G 或第二次真实批次。

## 冻结摘要

| 文件 | SHA256 |
| --- | --- |
| main.before.mjs（等于未改 W2 main） | 607e3de7171315ae040ceb6501a49a1f578c2e72d3ab5d0c1c942bb2a3224b6c |
| main.after.mjs | fa9040bf4895b5c3561bd556bf89e48148b5c680ddc857144483c4908c8dbf70 |
| dialog-interface.mjs | 98536a71ccc28d91a538f5c7aa3987728b68ac350726c2f67ba0b19debc0fd5e |
| dialog-interface.test.mjs | 96799f250b1461528efd454316559968429d4c208cd0c63acb270a5a7746ff9e |
| main-source.test.mjs | 24adc9a8b724fb7d2a1e196c9cec23e3309af1cce45d85c0e981c66087011bcf |
| source-options.fixture.json | f440f98ec1f3d18a483fc3ef1b8f7a828ca3d5d1e30950319959295e9b725fa6 |
| main.patch | 66d6abe674b807348af086cdea79275d605dc8c1ab4ba97be928915e3c5b0273 |
| dialog-interface.patch | 252c7e79212b767badab0b13a1d43d8fa880e38f5713563d44ebcc03ad24d883 |
| ui-flow.mjs（未改） | b33ea4b5d8608970da1782b5b874ec6db58bedb31486dfa6c29ab68d7a60a81f |

本子任务未暂存、提交或推送；由 Root 只提交主目录候选，不应用已封存 W2。
