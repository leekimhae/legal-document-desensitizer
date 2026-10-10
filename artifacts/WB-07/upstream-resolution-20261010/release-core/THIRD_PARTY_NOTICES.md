# 第三方软件声明

本文件是《法律文书脱敏助手》便携发行档的第三方软件声明，由 `tools/release/build-release-manifest.mjs`
从压缩包本身生成，逐项可复核。请勿手工编辑：改动会在下一次生成时被覆盖。

| 项目 | 值 |
| --- | --- |
| 产品 | 法律文书脱敏助手 |
| 应用版本 | 0.1.0 |
| 发行档 | 精简档（core） |
| 压缩包 | `releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/legal-redactor-portable-core-0.1.0.zip` |
| 压缩包字节数 | 211626954 |
| 压缩包 SHA-256 | `679e778f86d14c03278467535607130f2b42c185ab7640df5070475dda3f67e2` |
| 包内条目数 | 448 |
| 包内解压后字节数 | 414503194 |
| 第三方组件数 | 6 |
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
| CPython（嵌入式发行版） | PSF-2.0 | `.runtime/python/LICENSE.txt` |
| Electron | MIT | `runtime/electron/LICENSE`<br>`runtime/electron/LICENSES.chromium.html` |

- **CPython（嵌入式发行版）**：OCR 运行时里另有一份同版本的嵌入式解释器（.runtime/mineru-3.4.5-cpu/python），与本组件同源
  许可证标记核验：通过
  - `.runtime/python/LICENSE.txt` · 36874 字节 · `e502c6b880ff58d614901495a9009c136539cd0b1e2a2abb8fc00b934c203419`
- **Electron**：Electron 的发行目录同时承载它自己（MIT）与 Chromium 及其随附第三方组件（LICENSES.chromium.html）
  许可证标记核验：通过
  - `runtime/electron/LICENSE` · 1096 字节 · `5154e165bd6c2cc0cfbcd8916498c7abab0497923bafcd5cb07673fe8480087d`
  - `runtime/electron/LICENSES.chromium.html` · 20472827 字节 · `f2310820377f4d8f2a5f6bc8744b985d6772cef9ee7d8d197b01fdb330db0bb8`

## 三、代码在包内、原文不在包内的组件

这些组件的机器码或源码被编译/内联进发行档，压缩包内没有它们的 LICENSE 文件。
凡标记为「本目录附原文」的，原文随本发行目录交付，并已与仓库中的固定副本逐字节比对。

| 组件 | 版本 | 许可证 | 为什么包内没有原文 | 原文 |
| --- | --- | --- | --- | --- |
| react | 19.2.8 | MIT | 渲染层由 electron-vite 打包进 out/renderer，包内没有 node_modules/react/ 这个目录，因此没有它的 LICENSE | `licenses/组件/npm-react/LICENSE` |
| react-dom | 19.2.8 | MIT | 同上：react-dom 的代码同样在 out/renderer 的 vendor chunk 里 | `licenses/组件/npm-react-dom/LICENSE` |
| scheduler | 0.27.0 | MIT | scheduler 是 react-dom 声明的运行时依赖，同样被内联，也没有自己的目录 | `licenses/组件/npm-scheduler/LICENSE` |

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
共 0 个发行版组件。

其中 0 个无法归到一个 SPDX 标识（含原文成捆、或声明为自由文本的情形），
另有 0 个既没有可解析的声明、wheel 里也没有任何许可证原文——
这些组件的归属只能靠上游元数据，已在下表中逐条给出声明原文，不代它下结论。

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

（本发行档按设计不包含：这些组件只在完整档中随包）

### chromium-third-party

Chromium 及其随附第三方组件的逐条归属（20 MB），Electron 发行目录原样携带，不得摘录或翻译

- `runtime/electron/LICENSES.chromium.html` · 20472827 字节 · `f2310820377f4d8f2a5f6bc8744b985d6772cef9ee7d8d197b01fdb330db0bb8`

### numpy-license-files

numpy 的 METADATA 逐条声明 License-File，wheel 已把二十余份嵌套归属放在 dist-info/licenses/numpy/ 下

（本发行档按设计不包含：这些组件只在完整档中随包）

## 七、模型与权重


## 八、本发行档明确不包含的组件

| 组件 | T00.2 决定 | 本档应有 | 实测 | 依据 |
| --- | --- | --- | --- | --- |
| reference-main-source | blocked | absent | absent（0 处匹配） | T00.1 的 sourceCopied: false 与 T00.2 §3.1 的阻断结论；标记取基线自己记录的仓库名 |
| reference-format-converter | excluded | absent | absent（0 处匹配） | T00.2 §3.2：组件级 MIT 证据只覆盖它自己，产品未采用；标记取基线自己记录的目录名 |
| markitdown | conditional | absent | absent（0 处匹配） | T00.2 §4 的条件：附 MIT 原文（见 TEXTS_OUTSIDE_THE_ARCHIVE）、保留第三方 NOTICE |
| mineru-source | conditional | absent | absent（0 处匹配） | T00.2 §5 的条件：自定义许可证原文与 Apache-2.0 全文都要随包，且不得简写成 Apache-2.0 |
| mineru-vlm-weights | conditional | absent | absent（0 处匹配） | T00.2 §6.2：模型卡声明 Apache-2.0，逐权重文件哈希由 T04.1 固定 |
| mineru-pipeline-weights | blocked | absent | absent（0 处匹配） | T00.2 §6.3：AGPL-3.0 声明不完整，禁止打入闭源便携 ZIP |
| pipeline-repository-absent | blocked | absent | absent（0 处匹配） | T00.2 §6.1 从 MinerU 下载器读出的七个 pipeline 子路径；按仓库与模型目录名核验，与上一条按权重文件扩展名核验互补，排除 MinerU 源码树（见 MINERU_SOURCE_TREE） |
| vlm-weight-directory-is-exactly-declared | conditional | absent | absent（0 处匹配） | 上一条只数目录里有没有东西；这一条要求它恰好是 VLM_WEIGHT_FILES 那 13 个文件，多一个少一个都红——权重目录里出现未声明的文件，正是「AGPL 权重混入」的形状 |

许可证审计底本：`docs/research/T00.2-许可证审计.md`；基线：`references/licenses/T00.2-license-baseline.json`。

## 九、如何复核

1. 对压缩包整体计算 SHA-256，与本文件首表比对。
2. 打开 `发布清单.json` 与本目录的 `licenses/索引.json`：
   前者记录每个组件的许可证读法与包内坐标，后者逐份列出包内原文的路径、字节数与摘要。
3. 运行验收台 `node tools/release/run-release-acceptance.mjs`：它独立重算上述每一个数字，
   包括逐条解压包内文件重新计算 CRC 与长度，不与生成器共用同一次读取。

