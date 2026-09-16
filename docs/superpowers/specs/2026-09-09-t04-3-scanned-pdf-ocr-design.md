# T04.3 扫描 PDF OCR 设计

用户已确认逐页 OCR、页码与坐标追溯、内部产物校验、合成 PDF 实测方案，并明确“可以，开始吧”。本文件把该方案固定为实施接口；不重复申请执行许可。

## 范围与选择

沿用 T04.2 固定 CPU MinerUClient，在 AppContainer 中通过 `two_step_extract(PIL.Image)` 获取逐页区域与内容。选择逐页显式调用，便于资源控制和坐标留存。完整 CLI 会引入额外配置、合并和输出行为；只存 Markdown 无法完成追溯，均不采用。

T04.1 安装树、模型、锁及原公告不改。新增 `references/mineru/ocr-policy.json`，只允许其中哈希列明的合成扫描 PDF 做真实 OCR 验收；不接受外部模型、网络或正式案件文件，结果保持 `productionReady:false`。固定 PDF 解码、PIL 图片和模型输入路径需独立审查。T04.4 自动回退、T04.5 质量评分、T06 复核 UI 均不在本项。

## 数据与接口

- Main `MineruOcrService(store).convert({workspaceId,materialId,timeoutMs?},{signal?,onProgress?})`；复用导入台账、PathGrantService 与监督机制，输入只读、当前作业输出读写。Worker cwd 仍为 profile Temp。
- 帧 `method:'mineru.ocr'`，params 与既有 conversionParamsSchema 相同，但 `format:'pdf'`、输出名固定 `ocr.json`。时限最高 840000 ms。结果 `{engine:'mineru',state:'ocr-complete',output:'ocr.json',sha256,bytes,sourceSha256,pageCount,productionReady:false}`。
- 固定进度 `starting`、`checking`、`loading-model`、`rendering`、`recognizing`、`writing`、`complete`，百分比单调。错误沿用固定归一化消息。
- `ocr.json`：`schemaVersion:1,engine:'mineru',productionReady:false,sourceSha256,pageCount,markdown,pages,blocks`。artifact 均为 `{path,sha256,bytes}`，仅相对固定文件名。
- page：`page`（从 1 起）、`width,height`（渲染像素）、`pdfWidth,pdfHeight`、`rotation`、`cropBox`、`pixelToPdf`（六项仿射矩阵）、`image`（pages/page-NNNN.png）。原点明确为页面图像左上角；PDF 坐标保留 PDFium 返回的原始页面空间，通过 PDFium DeviceToPage 求变换，避免裁剪及旋转的猜算。
- block：`id`（pNNNN-bNNNN）、`kind`（paragraph/table/image）、`sourceType`、`page`、`bbox`（像素 x0,y0,x1,y1）、`pdfQuad`（四角八数）、`text`、`html`（表格的净化 HTML，否则 null）、`crop`（table/image 的裁片 artifact，否则 null）。Markdown 用 block ID 锚定；不把多页片段合并到单页坐标。单元格无可靠检测坐标时不伪造坐标。
- 最多 20 页、每页最多 2000 块、图像边长最多 2400 像素；manifest 不超过 1 MiB，Markdown/单图各不超过 32 MiB，总产物不超过 256 MiB。渲染前检查页面边长与像素预算。未识别到块的非空样例不得冒充验收通过。

集成裁定：现有 NativePathBroker 的受校验读取接口最多 1 MiB，因此将 manifest 限额收紧到 1 MiB，保留代理与管道边界；这是磁盘清单的独立限制，不是声称 OCR 图像通过消息帧传输。密集文档清单超限时返回失败且不写完成收据，不能静默截断。

推理预算裁定：保留固定客户端原有的 1036×1036 版面图与 1605632 像素预处理预算，生成上限为普通块 1024、表格 2048 token。OCR 在已加载 CPU 模型上通过固定 Transformers 公共接口把视觉与文本注意力切到 SDPA，并验证两项后置条件；不支持或切换失败即报错。此配置不改模型权重、输入缩放、渲染图、裁片、归一化框与 PDF 变换。此前缩小到 728 像素的候选未通过内容验收，已弃用。

## 校验与交付

Main 在进程退出后校验 manifest、所有图片和 Markdown 的哈希、坐标/矩阵关联、源文件哈希及文件集合，再撤权并等待 profile 清理，最后提交 Main 所有的完成收据。失败、取消及被篡改产物不得产生完成收据。保留不完整作业仅供内部清理，不进入发布区。

合成两页中文扫描样例包含段落、表格和图示；另以旋转与裁剪的确定性测试校验坐标。真实无网络 OCR 输出坐标叠加图，逐页检查位置与内容。补齐参数/路径/哈希/坐标/HTML/超时/取消回归，运行完整产品与 Demo 测试、静态检查和构建。维护任务书、README、导航及操作日志，创建本地提交，不推送 GitHub。
