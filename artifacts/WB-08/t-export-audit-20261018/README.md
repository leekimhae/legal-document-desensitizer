# T 四份合成材料导出审核（2026-10-18）

本次结论限于上传版本 e1792137-b26b-45aa-8963-a779e716c70b 的四份受控合成材料：导出文字与文件完整性核对通过，图片公司名隐藏成功，但整行遮挡同时隐藏了非敏感“当事人：”标签，遮挡范围偏大，精度与可读性待优化。

- 原用户 ZIP 保留原字节，43,527 B / SHA256 a877a04c3b2f44a21c12e9cd7aa35b4ae02190043cd11d396eba52025da41b5e；没有改包、重打包或改产品。
- source-identity.json 绑定来源、参考 ZIP 路径/摘要和基础源码；参考 ZIP 未复制到本目录。
- text-audit.json：3 TXT 原字节不变；PDF 12 行仅两处公司名变成【企业1】，没有新增丢字、乱码或重复。
- integrity-audit.json：9 文件、8 个清单列举内容及索引/报告摘要匹配；索引 assetCount=3 包括报告，不等于 3 张图片。
- visual-audit.json：两页人工视觉审核；pypdfium2 独立渲染与输出均为 481×640，两矩形遮挡区域全不透明黑，框外像素与参考渲染逐像素相同。两处“当事人：”标签连同公司名被遮挡。
- review-observations.json：保留 PREVIEW_NOT_CONFIRMED 初次阻断、就绪提示缺口未修，以及人工确认后本地成功发布的 UI 事实。
- evidence-manifest.json 绑定本目录选择证据原字节；两个验证日志及其结果 JSON 不在自引用清单内。

轻量一致性检查直接读取归档原 ZIP 的 CRC/SHA、原参考 ZIP、夹具内容和报告，不运行原生、模型、构建或产品全套验收。命令的参考根通过 WB08_AUDIT_REFERENCE_REPO 指向原仓库，避免复制参考 ZIP。

1 GiB 容量在 T 的实测和 T OCR 性能问题仍未完成；签署、映射、授权、恢复、重启、清理、全量 raw/包绑定与整体功能验收不在本次通过范围。functionalAcceptance=false、formalAcceptance=false、distributionAllowed=false、productionReady=false、powerLossTested=false、cleanEnvironmentVerified=false，WB-09 不冻结。
