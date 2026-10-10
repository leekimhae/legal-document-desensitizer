# WB-07 请求预备包与升级候选独立只读核验

2026-10-10，独立代理 request_body_review 完成报告。以下为报告原文；范围仅本轮静态材料，不表示请求已发送或 WB-07 完成。

> 新回执核验通过，未发现必须修正的问题。
>
> - `node --check finalize.mjs` 退出 0；未执行该写入脚本。
> - 独立只读断言确认 `status-receipt.json` 的 preflight/正文/验证日志 SHA、授权、两份正文逐字一致、`postedCount=0`、空远端链接及六项 `false`。
> - 三份受保护旧证据摘要未变；当前 1323 项源码摘要仍为 `f6001033b00dc7bf67739fa98ba5e0931634fca5cdc6cd6e8252939438a8a52b`。
> - `request-test-final.log` 确为 5 通过、0 失败/跳过/取消，日志 SHA 与回执一致。
>
> 对现有 `pdfium/candidate-report.md` 和 `static-verification.json` 的小范围审阅也未发现事实错误：5.14.0 的 40 项通过属于静态取证；许可完整性仍未证明。直接核查现有 runtime-lock 后确认 `pdftext 0.7.1 → pypdfium2==5.10.1`，因此 MinerU 无法单独升至 5.14.0。报告保留这一限制及 `distribution_allowed=false`。本轮未写文件、联网、发送或提交。

后续根代理仅将候选报告开头改为静态动作的历史状态，明确证据本地存档提交不推进许可收口；未改变候选结论、许可适用范围或依赖约束。
