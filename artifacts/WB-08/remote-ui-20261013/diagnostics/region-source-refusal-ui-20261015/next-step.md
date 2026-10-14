# T验收电脑：保留图片建议拒绝现场并取当前新案记录

当前只证明生成 OCR 坐标建议拒绝SENSITIVE_REGION_SOURCE_UNAVAILABLE，未显示建议/最终计划/安全图片，不据此判断页图丢失或OCR重新失败。按钮已恢复。局部源码probe复现了混合材料阻塞：真实ocrSource对DOCX/TXT返回null、MarkItDown文字PDF返回null；提取的未改handleRegionPlan在依赖替身下对该null拒绝且未调用核心作业。它不是T原生执行或完整公开dispatch，目标首次失败分支仍待raw记录。

不用关闭工作台；保留当前WB08-正文修复正例，不重试，不重跑OCR，不删除/重建案件，不点击其它图片/预览/发布按钮。

在T电脑按Win+R，粘贴：

    %LOCALAPPDATA%\CaseRedactor\workspaces\6c0b6283-3d31-4ec1-addc-cdc81b1176fc

此路径来自现有Main的LOCALAPPDATA/CaseRedactor/workspaces及已观察案件UUID。只取这份新案的两个项目：

1. 将整个02_解析中间产物文件夹压缩成ZIP并发回，保留route/job/ocr.json/ocr-complete.json/pages等内部结构；不要只截取摘要或用旧案ZIP替代。
2. 发回04_审计与恢复\resolve\receipt.commit.json，用于核对实际分组documentId/正文SHA及与解析来源的绑定。若文件不在此物理位置，截图该案根目录和对应目录，不创建替代JSON。

不用发送03_实体与映射、密码、密钥或发布材料。本轮取证不修改业务记录，完整源/回执/页图身份及首次拒绝分支随后按实际文件核验。仅源码复现，不宣称已修复或目标已通过；原包/补丁及历史成功/失败不回填，整体/正式/分发/生产/WB09门禁保持false。
