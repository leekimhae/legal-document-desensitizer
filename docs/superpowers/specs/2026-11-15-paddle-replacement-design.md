# WB08-PADDLE-REPLACE-20261115

用户已明确批准实施：用PaddleOCR彻底替换运行后端，保持route/job/result/耗时/quality原因和扫描文字坐标输出；模型随离线便携包交付，绝对路径必须纯英文；客机离线先单件后六件；第11次完整R4仍须另行批准。

采用兼容协议的后端替换：现有mineru方法名、engine枚举、Host文件名作为历史wire标识保留，实际初始化和OCR仅调用paddle_adapter/paddle_ocr，不导入或装载MinerU/Torch。界面及包说明标明PaddleOCR，旧route可读，不改写历史。保留原生AppContainer、Job取消/超时/回收、严格文件摘要/路径授权、合成样本白名单、输出坐标/资产边界，不放宽安全门禁。

新运行时.runtime/paddleocr-cpu独立于旧运行时；固定最新稳定PaddleOCR3.7.0/PaddlePaddle3.3.1及PP-OCRv6 small检测/识别和当前文本行方向模型，版本与文件摘要在下载核验后锁定。所有模型显式local目录，缺件拒绝，禁止自动下载；不伪造CTC置信度为token logprob，无法提供原有logprob时按原质量契约如实标记LOGPROBS_UNAVAILABLE。

部署采用新英文安装根和英文包顶层CaseRedactor-Paddle，adapter拒绝非ASCII模型绝对路径，说明解压至英文目录。复用安全渲染/坐标/Markdown/quality实现，新增Paddle像素框到现有规范坐标的适配。既有MinerU运行时/旧包/案件/发布目录保留为历史回滚材料，新包不包含它们。

可选方案评估：全量改名wire会使旧案与审计读回复杂化；只替换普通Python脚本不能证明生产原生链可用。采用后端替换加生产链有界测试，控制兼容风险。

验证：先失败单测再实现；针对几何/页码/空白/坏输出/离线/非ASCII/摘要损坏/取消超时及包排除验证，完成所需产品检查；客机新目录部署新包，确认真实引擎进程禁网并以单件、六件实际route/job/result落盘核验。只导入解析，不开展识别复核、发布、恢复或完整R4，不提升历史整体门禁。
