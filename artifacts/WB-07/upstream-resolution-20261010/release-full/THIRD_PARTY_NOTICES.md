# 第三方软件声明

本文件是《法律文书脱敏助手》便携发行档的第三方软件声明，由 `tools/release/build-release-manifest.mjs`
从压缩包本身生成，逐项可复核。请勿手工编辑：改动会在下一次生成时被覆盖。

| 项目 | 值 |
| --- | --- |
| 产品 | 法律文书脱敏助手 |
| 应用版本 | 0.1.0 |
| 发行档 | 完整档（full） |
| 压缩包 | `releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/legal-redactor-portable-full-0.1.0.zip` |
| 压缩包字节数 | 2386286425 |
| 压缩包 SHA-256 | `70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9` |
| 包内条目数 | 30447 |
| 包内解压后字节数 | 3847244916 |
| 第三方组件数 | 119 |
| 生成日期 | 2026-09-17 |

## 一、这份声明怎么读

- **包内原文优先**。凡压缩包内已有许可证原文的组件，本文件只给出组件名、版本、许可证与包内坐标，
  不复制原文；原文在压缩包里，逐份都有 SHA-256。
- **未随包的原文附在本目录**。少数组件的代码在包内而原文不在，这些原文放在
  `licenses/组件/` 下，并在第四节逐条说明为什么不在包里。
- **逐字转交的声明**见第六节：它们不翻译、不摘录，只给出坐标与摘要。
- **本发行档不包含的组件**见第八节，与 T00.2 许可证审计的结论逐条对应。

## 二、运行时组件

| 组件 | 许可证 | 包内原文 |
| --- | --- | --- |
| MinerU2.5-Pro-2605-1.2B（OCR 权重） | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/models/README.md`<br>`references/mineru/licenses/mineru-model/Apache-2.0.txt`<br>`references/mineru/licenses/mineru-model/UPSTREAM-README.md` |
| CPython（嵌入式发行版） | PSF-2.0 | `.runtime/python/LICENSE.txt` |
| Electron | MIT | `runtime/electron/LICENSE`<br>`runtime/electron/LICENSES.chromium.html` |
| MarkItDown 运行时（site-packages 环境） | 自定义／逐字转交 | （无独立原文，见说明） |
| MinerU CPU 运行时（site-packages 环境） | 自定义／逐字转交 | （无独立原文，见说明） |

- **MinerU2.5-Pro-2605-1.2B（OCR 权重）**：权重本体 2,312,126,640 字节；模型卡（随包）与上游模型卡（references/mineru/licenses/mineru-model）都声明 apache-2.0，而 AGPL 的 pipeline 权重不得随包（见 BLOCKED_PATTERNS）
  许可证标记核验：通过
  - `.runtime/mineru-3.4.5-cpu/models/README.md` · 15571 字节 · `8f829b69be518375b02023f795b3898adec98f5ac37208239884ad88e9a21cb7`
  - `references/mineru/licenses/mineru-model/Apache-2.0.txt` · 11358 字节 · `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`
  - `references/mineru/licenses/mineru-model/UPSTREAM-README.md` · 15571 字节 · `8f829b69be518375b02023f795b3898adec98f5ac37208239884ad88e9a21cb7`
- **CPython（嵌入式发行版）**：OCR 运行时里另有一份同版本的嵌入式解释器（.runtime/mineru-3.4.5-cpu/python），与本组件同源
  许可证标记核验：通过
  - `.runtime/python/LICENSE.txt` · 36874 字节 · `e502c6b880ff58d614901495a9009c136539cd0b1e2a2abb8fc00b934c203419`
- **Electron**：Electron 的发行目录同时承载它自己（MIT）与 Chromium 及其随附第三方组件（LICENSES.chromium.html）
  许可证标记核验：通过
  - `runtime/electron/LICENSE` · 1096 字节 · `5154e165bd6c2cc0cfbcd8916498c7abab0497923bafcd5cb07673fe8480087d`
  - `runtime/electron/LICENSES.chromium.html` · 20472827 字节 · `f2310820377f4d8f2a5f6bc8744b985d6772cef9ee7d8d197b01fdb330db0bb8`
- **MarkItDown 运行时（site-packages 环境）**：这一根装的是若干 Python 发行版（各自是一个许可证单元）以及它们之外的 .pth、.data、libs 等文件；本组件只记后者，本身没有独立的许可证原文
- **MinerU CPU 运行时（site-packages 环境）**：同上：MinerU 软件本体是其中一个 Python 发行版（mineru-3.4.5），随发行版自带自定义许可证原文

## 三、代码在包内、原文不在包内的组件

这些组件的机器码或源码被编译/内联进发行档，压缩包内没有它们的 LICENSE 文件。
凡标记为「本目录附原文」的，原文随本发行目录交付，并已与仓库中的固定副本逐字节比对。

| 组件 | 版本 | 许可证 | 为什么包内没有原文 | 原文 |
| --- | --- | --- | --- | --- |
| MarkItDown | 0.1.7 | MIT | MarkItDown 的 wheel 不带它自己的 MIT 原文，T03.1 把原文固定在 references/markitdown/licenses/ 并由离线制品声明；便携档的选择器只取了 .runtime/markitdown-0.1.7，因此包内没有它 | `licenses/组件/py-markitdown-0.1.7/LICENSE` |
| react | 19.2.8 | MIT | 渲染层由 electron-vite 打包进 out/renderer，包内没有 node_modules/react/ 这个目录，因此没有它的 LICENSE | `licenses/组件/npm-react/LICENSE` |
| react-dom | 19.2.8 | MIT | 同上：react-dom 的代码同样在 out/renderer 的 vendor chunk 里 | `licenses/组件/npm-react-dom/LICENSE` |
| scheduler | 0.27.0 | MIT | scheduler 是 react-dom 声明的运行时依赖，同样被内联，也没有自己的目录 | `licenses/组件/npm-scheduler/LICENSE` |

- `references/markitdown/licenses/markitdown/LICENSE` · 1141 字节 · `c2cfccb812fe482101a8f04597dfc5a9991a6b2748266c47ac91b6a5aae15383`
  （与 `references/markitdown/offline-bundle.json` 中固定的摘要一致）
- `node_modules/react/LICENSE` · 1088 字节 · `da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93`
- `node_modules/react-dom/LICENSE` · 1088 字节 · `da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93`
- `node_modules/.pnpm/scheduler@0.27.0/node_modules/scheduler/LICENSE` · 1088 字节 · `da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93`

其中 React 一族的代码以打包形式存在于渲染层 chunk 中，包内没有任何以包名命名的文件，
因此文件清单无法发现它们；本文件改用各自的独有标识串核对：

- react 19.2.8：`react.transitional.element`（出现在 `out/renderer` 的 chunk 中）
- react-dom 19.2.8：`__reactContainer`（出现在 `out/renderer` 的 chunk 中）
- scheduler 0.27.0：`unstable_scheduleCallback`（出现在 `out/renderer` 的 chunk 中）

## 四、Python 发行版

按许可证分组。坐标是压缩包内的路径，摘要是对该文件字节的 SHA-256。
共 110 个发行版组件。

其中 3 个无法归到一个 SPDX 标识（含原文成捆、或声明为自由文本的情形），
另有 1 个既没有可解析的声明、wheel 里也没有任何许可证原文——
这些组件的归属只能靠上游元数据，已在下表中逐条给出声明原文，不代它下结论。

### MIT（47）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| annotated_doc | 0.0.5 | MIT | `.runtime/mineru-3.4.5-cpu/packages/annotated_doc-0.0.5.dist-info/licenses/LICENSE` |
| annotated_types | 0.8.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/annotated_types-0.8.0.dist-info/licenses/LICENSE` |
| anyio | 4.15.1 | MIT | `.runtime/mineru-3.4.5-cpu/packages/anyio-4.15.1.dist-info/licenses/LICENSE` |
| backports.tarfile | 1.2.0 | （无声明） | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/backports.tarfile-1.2.0.dist-info/LICENSE` |
| beautifulsoup4 | 4.15.0 | MIT License | `.runtime/markitdown-0.1.7/beautifulsoup4-4.15.0.dist-info/licenses/AUTHORS`<br>`.runtime/markitdown-0.1.7/beautifulsoup4-4.15.0.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/beautifulsoup4-4.15.0.dist-info/licenses/AUTHORS`<br>`.runtime/mineru-3.4.5-cpu/packages/beautifulsoup4-4.15.0.dist-info/licenses/LICENSE` |
| charset_normalizer | 3.5.1 | MIT | `.runtime/markitdown-0.1.7/charset_normalizer-3.5.1.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/charset_normalizer-3.5.1.dist-info/licenses/LICENSE` |
| coloredlogs | 15.0.1 | MIT | `.runtime/markitdown-0.1.7/coloredlogs-15.0.1.dist-info/LICENSE.txt` |
| colorlog | 6.12.0 | MIT License | `.runtime/mineru-3.4.5-cpu/packages/colorlog-6.12.0.dist-info/licenses/LICENSE` |
| et_xmlfile | 2.0.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/et_xmlfile-2.0.0.dist-info/AUTHORS.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/et_xmlfile-2.0.0.dist-info/LICENCE.python`<br>`.runtime/mineru-3.4.5-cpu/packages/et_xmlfile-2.0.0.dist-info/LICENCE.rst` |
| fast_langdetect | 0.2.5 | MIT | `.runtime/mineru-3.4.5-cpu/packages/fast_langdetect-0.2.5.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/fast_langdetect-0.2.5.dist-info/licenses/NOTICE.MD` |
| fastapi | 0.141.1 | MIT | `.runtime/mineru-3.4.5-cpu/packages/fastapi-0.141.1.dist-info/licenses/LICENSE` |
| fasttext_predict | 0.9.2.4 | MIT | `.runtime/mineru-3.4.5-cpu/packages/fasttext_predict-0.9.2.4.dist-info/LICENSE` |
| filelock | 3.32.6 | MIT | `.runtime/mineru-3.4.5-cpu/packages/filelock-3.32.6.dist-info/licenses/LICENSE` |
| h11 | 0.16.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/h11-0.16.0.dist-info/licenses/LICENSE.txt` |
| httpx_retries | 0.6.0 | （无声明） | `.runtime/mineru-3.4.5-cpu/packages/httpx_retries-0.6.0.dist-info/licenses/LICENSE` |
| humanfriendly | 10.0 | MIT | `.runtime/markitdown-0.1.7/humanfriendly-10.0.dist-info/LICENSE.txt` |
| jaraco_context | 6.1.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/jaraco_context-6.1.0.dist-info/licenses/LICENSE` |
| jaraco_functools | 4.4.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/jaraco_functools-4.4.0.dist-info/licenses/LICENSE` |
| jaraco.text | 4.0.0 | （无声明） | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/jaraco.text-4.0.0.dist-info/LICENSE` |
| jiter | 0.16.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/jiter-0.16.0.dist-info/licenses/LICENSE` |
| json_repair | 0.63.4 | MIT | `.runtime/mineru-3.4.5-cpu/packages/json_repair-0.63.4.dist-info/licenses/LICENSE` |
| loguru | 0.7.3 | （无声明） | `references/mineru/licenses/loguru/LICENSE` |
| markdownify | 1.2.3 | （无声明） | `.runtime/markitdown-0.1.7/markdownify-1.2.3.dist-info/LICENSE` |
| markitdown | 0.1.7 | MIT | — |
| more_itertools | 10.8.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/more_itertools-10.8.0.dist-info/licenses/LICENSE` |
| onnxruntime | 1.20.1 | MIT License | — |
| onnxruntime | 1.29.0 | MIT License | — |
| openpyxl | 3.1.5 | MIT | `.runtime/mineru-3.4.5-cpu/packages/openpyxl-3.1.5.dist-info/LICENCE.rst` |
| pdfminer_six | 20260107 | MIT | `.runtime/markitdown-0.1.7/pdfminer_six-20260107.dist-info/licenses/LICENSE` |
| pdfplumber | 0.11.10 | （无声明） | `.runtime/markitdown-0.1.7/pdfplumber-0.11.10.dist-info/licenses/LICENSE.txt` |
| platformdirs | 4.4.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/platformdirs-4.4.0.dist-info/licenses/LICENSE` |
| pydantic | 2.13.5 | MIT | `.runtime/mineru-3.4.5-cpu/packages/pydantic-2.13.5.dist-info/licenses/LICENSE` |
| pydantic_core | 2.46.5 | MIT | `.runtime/mineru-3.4.5-cpu/packages/pydantic_core-2.46.5.dist-info/licenses/LICENSE` |
| pydantic_settings | 2.15.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/pydantic_settings-2.15.0.dist-info/licenses/LICENSE` |
| pylatexenc | 2.11 | MIT | `.runtime/mineru-3.4.5-cpu/packages/pylatexenc-2.11.dist-info/licenses/LICENSE.txt` |
| pypptx_with_oxml | 1.0.3 | MIT | `.runtime/mineru-3.4.5-cpu/packages/pypptx_with_oxml-1.0.3.dist-info/licenses/LICENSE` |
| python_docx | 1.2.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/python_docx-1.2.0.dist-info/licenses/LICENSE` |
| pyyaml | 6.0.3 | MIT | `.runtime/mineru-3.4.5-cpu/packages/pyyaml-6.0.3.dist-info/licenses/LICENSE` |
| setuptools | 84.0.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/setuptools-84.0.0.dist-info/licenses/LICENSE` |
| six | 1.17.0 | MIT | `.runtime/markitdown-0.1.7/six-1.17.0.dist-info/LICENSE` |
| soupsieve | 2.9.2 | MIT | `.runtime/markitdown-0.1.7/soupsieve-2.9.2.dist-info/licenses/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/soupsieve-2.9.2.dist-info/licenses/LICENSE.md` |
| tomli | 2.4.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/tomli-2.4.0.dist-info/licenses/LICENSE` |
| typing_inspection | 0.4.4 | MIT | `.runtime/mineru-3.4.5-cpu/packages/typing_inspection-0.4.4.dist-info/licenses/LICENSE` |
| urllib3 | 2.7.0 | MIT | `.runtime/markitdown-0.1.7/urllib3-2.7.0.dist-info/licenses/LICENSE.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/urllib3-2.7.0.dist-info/licenses/LICENSE.txt` |
| wheel | 0.46.3 | MIT | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/wheel-0.46.3.dist-info/licenses/LICENSE.txt` |
| win32_setctime | 1.2.0 | MIT license | `.runtime/mineru-3.4.5-cpu/packages/win32_setctime-1.2.0.dist-info/LICENSE` |
| zipp | 3.23.0 | MIT | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/zipp-3.23.0.dist-info/licenses/LICENSE` |

### BSD-3-Clause（22）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| click | 8.5.0 | BSD-3-Clause | `.runtime/markitdown-0.1.7/click-8.5.0.dist-info/licenses/LICENSE.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/click-8.5.0.dist-info/licenses/LICENSE.txt` |
| colorama | 0.4.6 | （无声明） | `.runtime/mineru-3.4.5-cpu/packages/colorama-0.4.6.dist-info/licenses/LICENSE.txt` |
| fsspec | 2026.7.0 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/fsspec-2026.7.0.dist-info/licenses/LICENSE` |
| httpcore | 1.0.9 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/httpcore-1.0.9.dist-info/licenses/LICENSE.md` |
| httpx | 0.28.1 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/httpx-0.28.1.dist-info/licenses/LICENSE.md` |
| idna | 3.19 | BSD-3-Clause | `.runtime/markitdown-0.1.7/idna-3.19.dist-info/licenses/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/idna-3.19.dist-info/licenses/LICENSE.md` |
| jinja2 | 3.1.6 | （无声明） | `.runtime/mineru-3.4.5-cpu/packages/jinja2-3.1.6.dist-info/licenses/LICENSE.txt` |
| lxml | 6.1.3 | BSD-3-Clause | `.runtime/markitdown-0.1.7/lxml-6.1.3.dist-info/licenses/LICENSE.txt`<br>`.runtime/markitdown-0.1.7/lxml-6.1.3.dist-info/licenses/LICENSES.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/lxml-6.1.3.dist-info/licenses/LICENSE.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/lxml-6.1.3.dist-info/licenses/LICENSES.txt` |
| markupsafe | 3.0.3 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/markupsafe-3.0.3.dist-info/licenses/LICENSE.txt` |
| mpmath | 1.3.0 | BSD | `.runtime/markitdown-0.1.7/mpmath-1.3.0.dist-info/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/mpmath-1.3.0.dist-info/LICENSE` |
| networkx | 3.6.1 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/networkx-3.6.1.dist-info/licenses/LICENSE.txt` |
| protobuf | 7.36.1 | 3-Clause BSD License | `.runtime/markitdown-0.1.7/protobuf-7.36.1.dist-info/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/protobuf-7.36.1.dist-info/LICENSE` |
| psutil | 7.2.2 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/psutil-7.2.2.dist-info/LICENSE` |
| pycparser | 3.0 | BSD-3-Clause | `.runtime/markitdown-0.1.7/pycparser-3.0.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/pycparser-3.0.dist-info/licenses/LICENSE` |
| pypdf | 6.18.0 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/pypdf-6.18.0.dist-info/licenses/LICENSE` |
| pyreadline3 | 3.5.6 | BSD | `.runtime/markitdown-0.1.7/pyreadline3-3.5.6.dist-info/licenses/LICENSE.md` |
| python_dotenv | 1.2.3 | BSD-3-Clause | `.runtime/markitdown-0.1.7/python_dotenv-1.2.3.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/python_dotenv-1.2.3.dist-info/licenses/LICENSE` |
| reportlab | 5.0.1 | BSD license (see license.txt for details), Copyright (c) 2000-2025, ReportLab Inc. | `.runtime/mineru-3.4.5-cpu/packages/reportlab-5.0.1.dist-info/licenses/LICENSE` |
| starlette | 1.6.0 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/starlette-1.6.0.dist-info/licenses/LICENSE.md` |
| torch | 2.10.0+cpu | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/torch-2.10.0+cpu.dist-info/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/torch-2.10.0+cpu.dist-info/NOTICE` |
| torchvision | 0.25.0+cpu | BSD | `.runtime/mineru-3.4.5-cpu/packages/torchvision-0.25.0+cpu.dist-info/LICENSE` |
| uvicorn | 0.52.4 | BSD-3-Clause | `.runtime/mineru-3.4.5-cpu/packages/uvicorn-0.52.4.dist-info/licenses/LICENSE.md` |

### Apache-2.0（20）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| accelerate | 1.14.0 | Apache | `.runtime/mineru-3.4.5-cpu/packages/accelerate-1.14.0.dist-info/licenses/LICENSE` |
| aiofiles | 25.1.0 | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/aiofiles-25.1.0.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/aiofiles-25.1.0.dist-info/licenses/NOTICE` |
| distro | 1.9.0 | Apache License, Version 2.0 | `.runtime/mineru-3.4.5-cpu/packages/distro-1.9.0.dist-info/LICENSE` |
| flatbuffers | 25.12.19 | Apache 2.0 | `references/mineru/licenses/flatbuffers/LICENSE` |
| huggingface_hub | 0.36.2 | Apache | `.runtime/mineru-3.4.5-cpu/packages/huggingface_hub-0.36.2.dist-info/licenses/LICENSE` |
| importlib_metadata | 8.7.1 | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/importlib_metadata-8.7.1.dist-info/licenses/LICENSE` |
| magika | 0.6.3 | Apache-2.0 | — |
| magika | 1.0.3 | Apache-2.0 | `references/mineru/licenses/magika/LICENSE` |
| mineru_vl_utils | 1.2.1 | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/mineru_vl_utils-1.2.1.dist-info/licenses/LICENSE.md` |
| modelscope | 1.40.0 | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/modelscope-1.40.0.dist-info/licenses/LICENSE` |
| modelscope_hub | 0.4.1 | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/modelscope_hub-0.4.1.dist-info/licenses/LICENSE` |
| openai | 2.54.0 | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/openai-2.54.0.dist-info/licenses/LICENSE` |
| opencv_python | 5.0.0.93 | Apache 2.0 | `.runtime/mineru-3.4.5-cpu/packages/opencv_python-5.0.0.93.dist-info/LICENSE-3RD-PARTY.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/opencv_python-5.0.0.93.dist-info/LICENSE.txt` |
| pdftext | 0.7.1 | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/pdftext-0.7.1.dist-info/licenses/LICENSE` |
| python_multipart | 0.0.32 | Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/python_multipart-0.0.32.dist-info/licenses/LICENSE.txt` |
| requests | 2.34.2 | Apache-2.0 | `.runtime/markitdown-0.1.7/requests-2.34.2.dist-info/licenses/LICENSE`<br>`.runtime/markitdown-0.1.7/requests-2.34.2.dist-info/licenses/NOTICE`<br>`.runtime/mineru-3.4.5-cpu/packages/requests-2.34.2.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/requests-2.34.2.dist-info/licenses/NOTICE` |
| robust_downloader | 0.0.2 | （无声明） | `.runtime/mineru-3.4.5-cpu/packages/robust_downloader-0.0.2.dist-info/LICENSE.md` |
| safetensors | 0.8.0 | （无声明） | `.runtime/mineru-3.4.5-cpu/packages/safetensors-0.8.0.dist-info/licenses/LICENSE` |
| tokenizers | 0.22.2 | （无声明） | `references/mineru/licenses/tokenizers/LICENSE` |
| transformers | 4.57.6 | Apache 2.0 License | `.runtime/mineru-3.4.5-cpu/packages/transformers-4.57.6.dist-info/licenses/LICENSE` |

### 未归类（原文逐字转交）（3）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| cobble | 0.1.4 | （无声明） | `references/mineru/licenses/cobble/BSD-2-Clause-template.txt`<br>`references/mineru/licenses/cobble/UPSTREAM-README.rst` |
| pypdfium2 | 5.10.1 | BSD-3-Clause, Apache-2.0, dependency licenses | `.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/abseil.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/agg23.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/all_except_musl/llvm-libc.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/android/catapult.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/android/cpu_features.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/android/libunwind.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/cibw_musl/libgcc_and_libstdc++.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/fast_float.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/freetype.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/icu.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/lcms.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/libjpeg_turbo.ijg`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/libjpeg_turbo.md`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/libopenjpeg.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/libpng.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/libtiff.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/pdfium-binaries.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/pdfium-binaries_musl/musl.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/pdfium.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/v8_xfa/bigint.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/v8_xfa/fdlibm.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/v8_xfa/fp16.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/v8_xfa/highway.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/v8_xfa/inspector_protocol.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/v8_xfa/simdutf.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/v8_xfa/strongtalk.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/v8_xfa/v8.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/BUILD_LICENSES/zlib.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/LICENSES/Apache-2.0.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/LICENSES/BSD-3-Clause.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/pypdfium2-5.10.1.dist-info/licenses/LICENSES/CC-BY-4.0.txt` |
| pypdfium2 | 5.13.0 | BSD-3-Clause, Apache-2.0, dependency licenses | `.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/LICENSES/Apache-2.0.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/LICENSES/BSD-3-Clause.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/LICENSES/CC-BY-4.0.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/abseil.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/agg23.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/fast_float.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/freetype.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/icu.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/lcms.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/libjpeg_turbo.ijg`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/libjpeg_turbo.md`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/libopenjpeg.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/libpng.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/libtiff.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/llvm-libc.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/pdfium-binaries.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/pdfium.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/simdutf.txt`<br>`.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/zlib.txt` |

### BSD-2-Clause（3）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| mammoth | 1.11.0 | BSD-2-Clause | `.runtime/markitdown-0.1.7/mammoth-1.11.0.dist-info/licenses/LICENSE` |
| mammoth | 1.12.1 | BSD-2-Clause | `.runtime/mineru-3.4.5-cpu/packages/mammoth-1.12.1.dist-info/licenses/LICENSE` |
| xlsxwriter | 3.2.9 | BSD-2-Clause | `.runtime/mineru-3.4.5-cpu/packages/xlsxwriter-3.2.9.dist-info/LICENSE.txt` |

### PSF-2.0（2）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| defusedxml | 0.7.1 | PSFL | `.runtime/markitdown-0.1.7/defusedxml-0.7.1.dist-info/LICENSE` |
| typing_extensions | 4.16.0 | PSF-2.0 | `.runtime/markitdown-0.1.7/typing_extensions-4.16.0.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/typing_extensions-4.16.0.dist-info/licenses/LICENSE` |

### Apache-2.0 OR BSD-2-Clause（2）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| packaging | 26.0 | Apache-2.0 OR BSD-2-Clause | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/packaging-26.0.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/packaging-26.0.dist-info/licenses/LICENSE.APACHE`<br>`.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/packaging-26.0.dist-info/licenses/LICENSE.BSD` |
| packaging | 26.3 | Apache-2.0 OR BSD-2-Clause | `.runtime/markitdown-0.1.7/packaging-26.3.dist-info/licenses/LICENSE`<br>`.runtime/markitdown-0.1.7/packaging-26.3.dist-info/licenses/LICENSE.APACHE`<br>`.runtime/markitdown-0.1.7/packaging-26.3.dist-info/licenses/LICENSE.BSD`<br>`.runtime/mineru-3.4.5-cpu/packages/packaging-26.3.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/packaging-26.3.dist-info/licenses/LICENSE.APACHE`<br>`.runtime/mineru-3.4.5-cpu/packages/packaging-26.3.dist-info/licenses/LICENSE.BSD` |

### Apache-2.0 AND CNRI-Python（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| regex | 2026.9.3 | Apache-2.0 AND CNRI-Python | `.runtime/mineru-3.4.5-cpu/packages/regex-2026.9.3.dist-info/licenses/LICENSE.txt` |

### Apache-2.0 OR BSD-3-Clause（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| cryptography | 50.0.1 | Apache-2.0 OR BSD-3-Clause | `.runtime/markitdown-0.1.7/cryptography-50.0.1.dist-info/licenses/LICENSE`<br>`.runtime/markitdown-0.1.7/cryptography-50.0.1.dist-info/licenses/LICENSE.APACHE`<br>`.runtime/markitdown-0.1.7/cryptography-50.0.1.dist-info/licenses/LICENSE.BSD`<br>`.runtime/mineru-3.4.5-cpu/packages/cryptography-50.0.1.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/cryptography-50.0.1.dist-info/licenses/LICENSE.APACHE`<br>`.runtime/mineru-3.4.5-cpu/packages/cryptography-50.0.1.dist-info/licenses/LICENSE.BSD` |

### BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| numpy | 2.5.3 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/LICENSE.txt`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/include/numpy/libdivide/LICENSE.txt`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/common/pythoncapi-compat/COPYING`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/highway/LICENSE`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/multiarray/dragon4_LICENSE.txt`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/npysort/x86-simd-sort/LICENSE.md`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/umath/svml/LICENSE`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/fft/pocketfft/LICENSE.md`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/linalg/lapack_lite/LICENSE.txt`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/ma/LICENSE`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/LICENSE.md`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/src/distributions/LICENSE.md`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/src/mt19937/LICENSE.md`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/src/pcg64/LICENSE.md`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/src/philox/LICENSE.md`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/src/sfc64/LICENSE.md`<br>`.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/src/splitmix64/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/LICENSE.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/_core/include/numpy/libdivide/LICENSE.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/_core/src/common/pythoncapi-compat/COPYING`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/_core/src/highway/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/_core/src/multiarray/dragon4_LICENSE.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/_core/src/npysort/x86-simd-sort/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/_core/src/umath/svml/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/fft/pocketfft/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/linalg/lapack_lite/LICENSE.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/ma/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/random/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/random/src/distributions/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/random/src/mt19937/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/random/src/pcg64/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/random/src/philox/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/random/src/sfc64/LICENSE.md`<br>`.runtime/mineru-3.4.5-cpu/packages/numpy-2.5.3.dist-info/licenses/numpy/random/src/splitmix64/LICENSE.md` |

### BSD-3-Clause AND MIT（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| sympy | 1.14.0 | BSD | `.runtime/markitdown-0.1.7/sympy-1.14.0.dist-info/licenses/AUTHORS`<br>`.runtime/markitdown-0.1.7/sympy-1.14.0.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/sympy-1.14.0.dist-info/licenses/AUTHORS`<br>`.runtime/mineru-3.4.5-cpu/packages/sympy-1.14.0.dist-info/licenses/LICENSE`<br>`.runtime/markitdown-0.1.7/sympy/parsing/latex/LICENSE.txt`<br>`.runtime/mineru-3.4.5-cpu/packages/sympy/parsing/latex/LICENSE.txt` |

### LGPL-3.0（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| autocommand | 2.2.2 | LGPLv3 | `.runtime/mineru-3.4.5-cpu/packages/setuptools/_vendor/autocommand-2.2.2.dist-info/LICENSE` |

### LicenseRef-MinerU-Open-Source-License（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| mineru | 3.4.5 | LicenseRef-MinerU-Open-Source-License | `.runtime/mineru-3.4.5-cpu/packages/mineru-3.4.5.dist-info/licenses/LICENSE.md` |

### MIT OR Apache-2.0（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| sniffio | 1.3.1 | MIT OR Apache-2.0 | `.runtime/mineru-3.4.5-cpu/packages/sniffio-1.3.1.dist-info/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/sniffio-1.3.1.dist-info/LICENSE.APACHE2`<br>`.runtime/mineru-3.4.5-cpu/packages/sniffio-1.3.1.dist-info/LICENSE.MIT` |

### MIT-0（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| cffi | 2.1.1 | MIT-0 | `.runtime/markitdown-0.1.7/cffi-2.1.1.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/cffi-2.1.1.dist-info/licenses/LICENSE` |

### MIT-CMU（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| pillow | 12.3.0 | MIT-CMU | `.runtime/markitdown-0.1.7/pillow-12.3.0.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/pillow-12.3.0.dist-info/licenses/LICENSE` |

### MPL-2.0（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| certifi | 2026.7.22 | MPL-2.0 | `.runtime/markitdown-0.1.7/certifi-2026.7.22.dist-info/licenses/LICENSE`<br>`.runtime/mineru-3.4.5-cpu/packages/certifi-2026.7.22.dist-info/licenses/LICENSE` |

### MPL-2.0 AND MIT（1）

| 发行版 | 版本 | 声明值 | 原文 |
| --- | --- | --- | --- |
| tqdm | 4.70.0 | MPL-2.0 AND MIT | `.runtime/mineru-3.4.5-cpu/packages/tqdm-4.70.0.dist-info/licenses/LICENCE` |

## 五、npm 包

| 包 | 版本 | 许可证 | 原文 |
| --- | --- | --- | --- |
| react | 19.2.8 | MIT | `licenses/组件/npm-react` |
| react-dom | 19.2.8 | MIT | `licenses/组件/npm-react-dom` |
| scheduler | 0.27.0 | MIT | `licenses/组件/npm-scheduler` |
| zod | 4.5.4 | MIT | `node_modules/zod/LICENSE` |

## 六、逐字转交的第三方声明

以下文件的上游条款要求原样随二进制转交，因此既不翻译也不摘录，只给出坐标与摘要。

### onnxruntime-third-party

onnxruntime 的原生库归属清单（345 KB，逐条列出随二进制分发的第三方组件），上游要求原样转交

- `.runtime/markitdown-0.1.7/onnxruntime/ThirdPartyNotices.txt` · 345046 字节 · `fac5bb85f568b38fd8f3a6aea32737985841f23a1a43e9ce952f79474f883aa9`
- `.runtime/mineru-3.4.5-cpu/packages/onnxruntime/ThirdPartyNotices.txt` · 343249 字节 · `4c5b864d8974c94b37461f38163facef79a1bb5dea461667ee9e5be6a8e73f83`

### chromium-third-party

Chromium 及其随附第三方组件的逐条归属（20 MB），Electron 发行目录原样携带，不得摘录或翻译

- `runtime/electron/LICENSES.chromium.html` · 20472827 字节 · `f2310820377f4d8f2a5f6bc8744b985d6772cef9ee7d8d197b01fdb330db0bb8`

### numpy-license-files

numpy 的 METADATA 逐条声明 License-File，wheel 已把二十余份嵌套归属放在 dist-info/licenses/numpy/ 下

- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/include/numpy/libdivide/LICENSE.txt` · 1039 字节 · `d544761558b510866c21f7e8a2d5716fca76e0b98117e3b6b86314db7244d150`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/common/pythoncapi-compat/COPYING` · 704 字节 · `aea41976c720f91bd19725c16916a1ace40eb1ea42620d340e587a5de4bbcea0`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/highway/LICENSE` · 21155 字节 · `d208152e2777ffd0126eacc1bd21c0320d69e4e6b622d21a2a12a47e8ef73763`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/multiarray/dragon4_LICENSE.txt` · 1441 字节 · `b0fd592d4ead563148e3977e7b589169d46a5ef2ff133c755a81af880a3fc919`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/npysort/x86-simd-sort/LICENSE.md` · 1542 字节 · `a732977853530066790c42817087f4829b518dd98d340c916acbfd227e39d3cb`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/_core/src/umath/svml/LICENSE` · 1573 字节 · `585483905b13d4b42f800c55ba99e89d6e2e33ccd5f503e201c07531d148ff41`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/fft/pocketfft/LICENSE.md` · 1523 字节 · `8db000e158c162e7249787852d8c69764706502ccee725c06641b31c1e95c8af`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/linalg/lapack_lite/LICENSE.txt` · 2314 字节 · `19060ef465e1797d682ee0fc3081bd25ab1395e995e43d25c9d13c95d9a3cd6b`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/ma/LICENSE` · 1616 字节 · `d78dbb208b80d92b4d333e41a4baae50d12444f46e53199fa7726a91de6e2da7`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/LICENSE.md` · 3582 字节 · `b4bc2f4fa1c95778f1ed3dd8f14706bece399475b978f9f34b5d3cd72521b48a`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/src/distributions/LICENSE.md` · 2805 字节 · `cf5619f25b112d5ce7c896efffc8e610bcb345dfadcc19f2c1460aa48fff2c9e`
- `.runtime/markitdown-0.1.7/numpy-2.5.3.dist-info/licenses/numpy/random/src/mt19937/LICENSE.md` · 2986 字节 · `92c10699884321f1c2947fe2a70ab23b0fbf1507f756d89dd08f38c61fc3d4fa`
- 其余 20 份同目录文件同属该组，此处未逐一列出。

## 七、模型与权重

- **MinerU2.5-Pro-2605-1.2B（OCR 权重）**：权重本体 2,312,126,640 字节；模型卡（随包）与上游模型卡（references/mineru/licenses/mineru-model）都声明 apache-2.0，而 AGPL 的 pipeline 权重不得随包（见 BLOCKED_PATTERNS）
  - `.runtime/mineru-3.4.5-cpu/models/README.md` · 15571 字节 · `8f829b69be518375b02023f795b3898adec98f5ac37208239884ad88e9a21cb7`
  - `references/mineru/licenses/mineru-model/Apache-2.0.txt` · 11358 字节 · `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`
  - `references/mineru/licenses/mineru-model/UPSTREAM-README.md` · 15571 字节 · `8f829b69be518375b02023f795b3898adec98f5ac37208239884ad88e9a21cb7`

## 八、本发行档明确不包含的组件

| 组件 | T00.2 决定 | 本档应有 | 实测 | 依据 |
| --- | --- | --- | --- | --- |
| reference-main-source | blocked | absent | absent（0 处匹配） | T00.1 的 sourceCopied: false 与 T00.2 §3.1 的阻断结论；标记取基线自己记录的仓库名 |
| reference-format-converter | excluded | absent | absent（0 处匹配） | T00.2 §3.2：组件级 MIT 证据只覆盖它自己，产品未采用；标记取基线自己记录的目录名 |
| markitdown | conditional | present | present（39 处匹配） | T00.2 §4 的条件：附 MIT 原文（见 TEXTS_OUTSIDE_THE_ARCHIVE）、保留第三方 NOTICE |
| mineru-source | conditional | present | present（6 处匹配） | T00.2 §5 的条件：自定义许可证原文与 Apache-2.0 全文都要随包，且不得简写成 Apache-2.0 |
| mineru-vlm-weights | conditional | present | present（13 处匹配） | T00.2 §6.2：模型卡声明 Apache-2.0，逐权重文件哈希由 T04.1 固定 |
| mineru-pipeline-weights | blocked | absent | absent（0 处匹配） | T00.2 §6.3：AGPL-3.0 声明不完整，禁止打入闭源便携 ZIP |
| pipeline-repository-absent | blocked | absent | absent（0 处匹配） | T00.2 §6.1 从 MinerU 下载器读出的七个 pipeline 子路径；按仓库与模型目录名核验，与上一条按权重文件扩展名核验互补，排除 MinerU 源码树（见 MINERU_SOURCE_TREE） |
| vlm-weight-directory-is-exactly-declared | conditional | present | present（13 个文件；声明 13 个，吻合 13 个） | 上一条只数目录里有没有东西；这一条要求它恰好是 VLM_WEIGHT_FILES 那 13 个文件，多一个少一个都红——权重目录里出现未声明的文件，正是「AGPL 权重混入」的形状 |

许可证审计底本：`docs/research/T00.2-许可证审计.md`；基线：`references/licenses/T00.2-license-baseline.json`。

## 九、如何复核

1. 对压缩包整体计算 SHA-256，与本文件首表比对。
2. 打开 `发布清单.json` 与本目录的 `licenses/索引.json`：
   前者记录每个组件的许可证读法与包内坐标，后者逐份列出包内原文的路径、字节数与摘要。
3. 运行验收台 `node tools/release/run-release-acceptance.mjs`：它独立重算上述每一个数字，
   包括逐条解压包内文件重新计算 CRC 与长度，不与生成器共用同一次读取。


## WB-07 对应构建补充原文与通知

本发布附件在原 ZIP 外补充 pypdfium2 5.10.1 所含 PDFium 7891 的 15 份依赖原文及 builder LICENSE，共 16 份；原字节来自与实际 DLL 一致的官方 Windows 构建，不改写原包中的旧快照。cobble 附带 inflection 的历史 MIT 原文另附，该原文不覆盖 cobble 主包。坐标和原始来源摘要见 licenses/索引.json 的 followupOriginals。

This software is based in part on the work of the FreeType Team (https://freetype.org/).

This software is based in part on the work of the Independent JPEG Group.

这两项二进制文档致谢覆盖当前两个 PDFium 构建，完整 FreeType/IJG 原文继续保留。ICU 内部许可范围、LLVM legacy 归属和 cobble 主包版权仍未闭合；完整档不可分发，WB-07 尚未正式收口。

## WB-07 本轮上游构建范围与 LLVM 原文补充

本轮按官方构建声明、固定源码及 Windows GN 条件核定范围，并在包外保守补充 PDFium 7891/7999 各自 libc++ 与 compiler-rt 的完整 LICENSE.TXT/CREDITS.TXT、libc++ 内 Ryu 源文件完整许可头，共 10 个按构建登记的原文坐标（7 份来源）。Ryu 许可头按原文件 #ifndef 前完整注释块提取，变换方式和源文件坐标明载于索引；逐项版本、revision、来源 URL 和原始摘要见 licenses/索引.json 的 upstreamResolutionOriginals。这些原文没有合并、改写或替换原包中的 llvm-libc.txt。llvm-libc-shared 在所核定 GN 中提供头文件配置；Windows Microsoft ABI 分支不使用 libc++abi。

ICU 两个固定 revision 的完整原文与所附 568 行通知仅换行形式不同。继续原样保留全文，包括文件/数据专属章节；所述静态范围不等于取得实际 DLL 的最终链接对象或嵌入数据清单。FreeType/IJG 致谢继续有效。

cobble 的第三方 Conda 0.1.4 包确实包含完整 BSD 候选文本，但具体版权行由第三方配方新增，尚未获维护者确认，不能作为主包上游版权通知登记。完整档尚不可分发；closed=false、formalAcceptance=false、distributionAllowed=false、productionReady=false。
