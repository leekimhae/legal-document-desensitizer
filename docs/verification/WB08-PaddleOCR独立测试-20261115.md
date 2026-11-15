# WB08-PADDLE-STANDALONE-20261115

状态：**独立单扫描测试完成，成功；不替换引擎，不启动第11次R4。**

| 项目 | 结果 |
| --- | --- |
| 环境 | VMware DESKTOP-NTBK127／小李；Windows 11、16 GiB（任务给定）；实际Python报告4逻辑CPU、Windows build 26100；独立Python 3.10.11、paddlepaddle 2.6.2 CPU、paddleocr 2.8.1、PyMuPDF 1.28.2 |
| 每页耗时／总耗时 | 第1页0.698755秒，第2页0.446143秒；纯OCR合计1.144898秒；独立Python进程整体6.049087秒 |
| 总耗时口径 | 脚本内4.671086秒：导入及复制2.633062秒，300dpi转图0.044095秒，模型初始化0.812027秒，OCR循环1.149181秒及记录开销；进程总耗时还含Python启动/退出及宿主等待开销。安装和模型下载不计入；系统文件缓存未控制，非多次性能统计 |
| 澄帆公司／日期／208元／编号 | 全部认出；公司每页1处、共2处；2026年11月12日、208元、FINAL-SCAN-02各1处；两页页脚WB08-FINAL-20261112均完整 |
| 与原件核对 | 14/14行相符；按NFKC及去空白归一后141/141字符、0编辑错误（100%）；已目视核对两张300dpi图，无漏行 |
| 与MinerU对比 | 用户给定MinerU 571–849秒、预算840秒；本次Paddle独立进程6.05秒，纯OCR1.14秒。两者调用链不同，不能作为产品接线后的保证 |
| 首次启动限制 | 原始中文缓存路径C:\Users\小李\.paddleocr\whl导致模型加载NotFound，尚未调用逐页OCR；相同模型逐文件SHA核对后复制至C:\PaddleTest\models英文目录，测试成功，stderr为0B |
| 输出 | 客体C:\PaddleTest\ascii-model-path\ocr.json、ocr.txt、ocr.log、ocr.stderr.log、page-1.png、page-2.png、process.json；原失败留在C:\PaddleTest根，未覆盖 |

结论：**PaddleOCR单扫本件的速度和准确率均够用，须采用英文模型路径；结果仅覆盖这两页合成件，产品替换等待用户批准。**

## 边界与证据

- 原PDF只读来源：C:\WB08独立验收-R4-20261113\WB08终测-20261112\materials\positive\06-全新两页扫描-合成.pdf，42675B，SHA256 `b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba`。前后摘要一致；各测试输出仅使用副本，未读写案件存储、发布目录或产品运行时。
- 虚拟机可访问Python官网及PyPI，未改网络设置；官方签名Python安装到C:\PaddleTest\Python310，独立venv位于C:\PaddleTest\venv。numpy固定1.26.4、OpenCV限制<4.12以兼容该旧版依赖；pip check通过，实际依赖见packages.txt。
- 模型为官方PP-OCRv4中文检测/识别及v2方向分类，在线下载至指定用户缓存后仅复制模型文件；未替换版本或重新训练。参数use_angle_cls=True、lang='ch'、use_gpu=False，cpu_threads=10、enable_mkldnn=False为该版默认值。PDF按300dpi渲染，原页面尺寸使输出为720×960；已核PNG物理分辨率，不以像素大小猜测dpi。
- [最终原始证据](../../artifacts/WB-08/paddle-standalone-20261115/final/)；[完整OCR JSON](../../artifacts/WB-08/paddle-standalone-20261115/final/ocr.json)；[全部文字](../../artifacts/WB-08/paddle-standalone-20261115/final/ocr.txt)；[核验结果](../../artifacts/WB-08/paddle-standalone-20261115/final/verification.json)；[首次失败原件ZIP](../../artifacts/WB-08/paddle-standalone-20261115/initial-evidence.zip)。首次失败wrapper的外层退出码不能证明成功，按test-status=FAILED、Python exit1和stderr记账；最终test-status=SUCCESS、Python exit0三者闭合。
- 验证：独立Python脚本语法检查、pip check、模型复制摘要、两页PNG摘要及300dpi元数据、两页全文逐字与字段核对、进程自然退出与原件SHA后检；仅这些相关检查，不运行产品回归、R4、MinerU或验收门禁。测试后实际Python进程为空，已停止客体操作。
- 文档导航检查原4/5通过；入口长度超限（原HEAD已超），压缩重复说明后仅复跑失败项，1/1通过，保留原失败日志。证据核验器及文档diff检查通过。
- 安装包来源：[Python 3.10.11](https://www.python.org/downloads/release/python-31011/)；模型下载URL和原始SHA保存在models.json；上游参数参考：[PaddleOCR v2.8.1源码](https://github.com/PaddlePaddle/PaddleOCR/blob/v2.8.1/paddleocr.py)。
