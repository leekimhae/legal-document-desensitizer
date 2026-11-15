# PaddleOCR CPU 离线运行时

WB08：这里记录 PaddleOCR CPU 候选替换所需的独立运行时，原 MinerU 目录和策略文件保留。

版本固定为 CPython 3.10.11 embedded Windows x64、PaddlePaddle 3.3.1 CPU、PaddleOCR 3.7.0、PaddleX 3.7.2。模型为 PP-OCRv6_small_det、PP-OCRv6_small_rec、PP-LCNet_x1_0_textline_ori。

PP-OCRv6 于 2026-06-11 随 PaddleOCR 3.7.0 发布；small 为官方兼顾速度与精度的移动端档位。实际中文材料识别效果和速度以当前候选的验证记录为准。该组合不包含 Torch、MinerU、GPU wheel 或视觉语言模型。

## 获取与组装

以下命令仅供维护人员显式执行；应用运行时不调用下载器。用装有 pip 的维护用 Python 执行：

```powershell
python tools/paddle/acquire.py --online-maintenance
python tools/paddle/acquire.py --assemble
```

第一条命令从官方 Python/Paddle BOS/PyPI 下载到 `.runtime/paddle-artifacts`；wheel 按 Windows x64、CPython 3.10、二进制包解析，逐个对照 PyPI 官方发布元数据的大小与 SHA-256。三个模型参数另对照官方 PaddlePaddle Hugging Face 公布的 SHA-256。`acquisition.json` 固定全部获取地址、大小和哈希；`tools/paddle/requirements.txt` 固定全部 wheel 版本和哈希。

第二条命令只读取本地已校验缓存，组装 `.runtime/paddleocr-cpu`。Python 位于 `python/python.exe`，包位于 `python/Lib/site-packages`，模型位于 `models/<model-name>`。它拒绝非空目标目录；不会删除或覆盖已有运行时。归档路径穿越、链接、重复目标和超过限额的展开均拒绝。生成最终锁前实际运行嵌入式解释器，检查四个版本、CPU 构建及 `pip check`；跨 Python 版本下载时容易遗漏的 `async-timeout`、`exceptiongroup`、`tomli` 已显式钉定。

`runtime-lock.json` 记录运行时每个文件的相对路径、大小和 SHA-256；仅排除 `.pyc`、`.pyo` 与 `__pycache__`。每个模型的文件记录与顶层运行时记录使用相同的完整相对路径。`modelRevision` 为按模型顺序的模型记录使用 `sort_keys=True`、紧凑 JSON 编码后的 SHA-256。`model-lock.json` 同步该记录和官方参数哈希。

`ocr-policy.json` 保留原三份合成来源，另加入本次用户明确批准的两页PDF摘要`b5d6b2c4…5296ba`，与第10次冻结候选白名单一致；原MinerU策略文件未修改，`synthetic-ocr-only`及`productionReady: false`保持。

## 离线调用

模型使用 `inference.json`（PIR）、`inference.pdiparams` 和 `inference.yml`；需使用 Paddle 3 系运行时。调用方为每个启用模型显式指定本地目录，并在导入 PaddleOCR 前设置 `PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True`。该变量只跳过联网探测，不能单独禁止下载；离线边界还需由本地目录检查与宿主隔离保证。

使用 CPU 静态图、禁用 MKL-DNN、关闭不需要的文档方向与矫正模型。普通推理不需要 `all`、`doc-parser`、Torch 或在线服务。当前已有中文模型路径加载失败证据，候选原生宿主应使用其受控的 ASCII 模型投影目录；本机模型加载不能代替客机真实入口验证。

## 官方来源

- [PaddleOCR 3.7.0 发布](https://github.com/PaddlePaddle/PaddleOCR/releases/tag/v3.7.0)
- [PP-OCRv6 模型与档位](https://www.paddleocr.ai/latest/en/version3.x/algorithm/PP-OCRv6/PP-OCRv6.html)
- [检测模型](https://www.paddleocr.ai/latest/en/version3.x/module_usage/text_detection.html)、[识别模型](https://www.paddleocr.ai/latest/en/version3.x/module_usage/text_recognition.html)、[方向模型](https://www.paddleocr.ai/latest/en/version3.x/module_usage/textline_orientation_classification.html)
- [PaddlePaddle CPU wheel](https://pypi.org/project/paddlepaddle/3.3.1/#files)、[PaddleOCR](https://pypi.org/project/paddleocr/3.7.0/)、[PaddleX](https://pypi.org/project/paddlex/3.7.2/)
- [检测参数 SHA-256](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det/blob/main/inference.pdiparams)、[识别参数 SHA-256](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec/blob/main/inference.pdiparams)、[方向参数 SHA-256](https://huggingface.co/PaddlePaddle/PP-LCNet_x1_0_textline_ori/blob/main/inference.pdiparams)
