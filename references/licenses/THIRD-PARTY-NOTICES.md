# THIRD-PARTY SOFTWARE NOTICES AND INFORMATION

This application incorporates third-party open-source software, pre-trained models, and runtime libraries. Full unmodified license texts are retained in the packaged `references/licenses/`, `references/markitdown/`, `references/paddle/`, `runtime/electron/`, `.runtime/`, and `*.dist-info/` directories referenced below.

---

## 1. Core Application Runtimes

### 1.1 Electron 44.1.1 & Chromium
- **License**: Electron (MIT); Chromium & bundled third-party components (BSD-3-Clause, MIT, Apache-2.0, LGPL-2.1 for `ffmpeg.dll`, and other licenses).
- **Shipped Notices**:
  - `runtime/electron/LICENSE`
  - `runtime/electron/LICENSES.chromium.html`

### 1.2 CPython Embeddable Runtimes (3.12.10 & 3.10.11)
- **License**: Python Software Foundation License Version 2 (`PSF-2.0`), plus bundled third-party notices for OpenSSL (`libcrypto-3.dll`/`libssl-3.dll` Apache-2.0; `libcrypto-1_1.dll`/`libssl-1_1.dll` OpenSSL License), `libffi` (MIT), and `sqlite3` (Public Domain).
- **Shipped Notices**:
  - `.runtime/python/LICENSE.txt`
  - `.runtime/paddleocr-cpu/python/LICENSE.txt`

---

## 2. Document Parsing, OCR Engines & Pre-Trained Models

### 2.1 Microsoft MarkItDown 0.1.7
- **License**: MIT License (Copyright (c) Microsoft Corporation).
- **Shipped Notices**:
  - `references/markitdown/licenses/markitdown/LICENSE`
  - `references/markitdown/NOTICE.md`
  - `references/markitdown/sbom.cdx.json`

### 2.2 PaddlePaddle 3.3.1 (CPU), PaddleOCR 3.7.0, PaddleX 3.7.2 & Official Models
- **Engine License**: Apache License 2.0 (Copyright (c) Baidu, Inc. / PaddlePaddle Authors).
- **Shipped Engine Notices**:
  - `.runtime/paddleocr-cpu/python/Lib/site-packages/paddlepaddle-3.3.1.dist-info/LICENSE`
  - `.runtime/paddleocr-cpu/python/Lib/site-packages/paddleocr-3.7.0.dist-info/licenses/LICENSE`
  - `.runtime/paddleocr-cpu/python/Lib/site-packages/paddlex-3.7.2.dist-info/licenses/LICENSE`
- **Bundled Official Inference Models (Apache-2.0, Baidu PaddleOCR / PaddleX)**:
  - `PP-OCRv6_small_det` (`inference.pdiparams`, SHA-256 `5043d4ccc8d63402ccea8feefcee4db57077431a873e78d2191836a178a492da`)
  - `PP-OCRv6_small_rec` (`inference.pdiparams`, SHA-256 `406e1e689c9a7fbb04178007a3fe10cf852afe7bf8bb3bc6dbb9d532b13bd907`)
  - `PP-LCNet_x1_0_textline_ori` (`inference.pdiparams`, SHA-256 `0de2bcf996cf553e2b848dd7b1769dafffc6917b1ccdf55c1d8efe7909fbf743`)
- **Shipped Model Notice**:
  - `references/paddle/MODELS-LICENSE-NOTICE.md`

### 2.3 Google Magika 0.6.3 & `standard_v3_3` Model
- **License**: Apache License 2.0 (Copyright (c) Google LLC), covering both Python package and `standard_v3_3/model.onnx` (SHA-256 `fe2d2eb49c5f88a9e0a6c048e15d6ffdf86235519c2afc535044de433169ec8c`).
- **Shipped Notice**: `references/markitdown/licenses/magika/LICENSE`

### 2.4 ONNX Runtime 1.20.1
- **License**: MIT License (Copyright (c) Microsoft Corporation) + Third-Party Notices.
- **Shipped Notices**:
  - `.runtime/markitdown-0.1.7/onnxruntime/LICENSE`
  - `.runtime/markitdown-0.1.7/onnxruntime/ThirdPartyNotices.txt`

### 2.5 PDFium & pypdfium2 (Single Deduplicated Version: 5.15.2 / PDFium 159.0.8149.0)
- **License**: `pypdfium2` (BSD-3-Clause / Apache-2.0); PDFium (BSD-3-Clause) and bundled third-party dependency licenses (`BUILD_LICENSES/` including ICU, FreeType, libjpeg-turbo/IJG, OpenJPEG, LCMS, libpng, libtiff, zlib, abseil, agg23, fast_float, simdutf, llvm-libc, etc.).
- **Shipped Notices**:
  - `.runtime/markitdown-0.1.7/pypdfium2-5.15.2.dist-info/licenses/` (37 files)
  - `.runtime/paddleocr-cpu/python/Lib/site-packages/pypdfium2-5.15.2.dist-info/licenses/` (37 files)
- **Note**: Both runtimes share the identical `pypdfium2 5.15.2 / PDFium 159.0.8149.0` binary (SHA-256 `42d87f68957d745ce9377dfb1d8d63691e19082a7ec29ff421d22779d3142b29`); Python `mammoth` and `cobble` have been removed in favor of first-party pure-Python OOXML conversion (`docx_ooxml.py`).

---

## 3. Weak-Copyleft Components (LGPL / MPL) & Source Availability

This distribution contains **no strong-copyleft (GPL/AGPL) Python packages**. The following dynamically linked or file-level weak-copyleft components are included unmodified; users may replace the corresponding dynamic libraries or obtain unmodified upstream source code from the official repositories below:

| Component | License | Shipped Location | Upstream Source |
| --- | --- | --- | --- |
| `crc32c` 2.9.post0 | LGPL-2.1-or-later | `.runtime/paddleocr-cpu/.../crc32c*` | https://github.com/ICRAR/crc32c |
| `python-bidi` 0.6.12 | LGPL-3.0-or-later | `.runtime/paddleocr-cpu/.../bidi*` | https://github.com/MeirKriheli/python-bidi |
| `autocommand` 2.2.2 (in `setuptools`) | LGPL-3.0 | `.runtime/paddleocr-cpu/.../setuptools/_vendor/` | https://github.com/Lucretiel/autocommand |
| `GEOS` (bundled by `shapely` 2.1.2) | LGPL-2.1-or-later | `.runtime/paddleocr-cpu/.../shapely.libs/geos*.dll` | https://github.com/libgeos/geos |
| `FFmpeg` (bundled by `opencv-contrib-python` 4.10.0.84) | LGPL-2.1-or-later | `.runtime/paddleocr-cpu/.../cv2/opencv_videoio_ffmpeg4100_64.dll` | https://github.com/opencv/opencv_3rdparty |
| `libquadmath` (bundled by `paddlepaddle` 3.3.1) | LGPL-2.1-or-later | `.runtime/paddleocr-cpu/.../paddle/libs/libquadmath-0.dll` | https://gcc.gnu.org/ |
| `certifi` 2026.7.22 / 2026.10.23 | MPL-2.0 | `.runtime/markitdown-0.1.7/` & `.runtime/paddleocr-cpu/` | https://github.com/certifi/python-certifi |
| `tqdm` 4.70.1 | MPL-2.0 AND MIT | `.runtime/paddleocr-cpu/.../tqdm*` | https://github.com/tqdm/tqdm |

---

## 4. Additional Supplemental Licenses & Runtime Notices

- **FlatBuffers 25.12.19**: Apache-2.0 (Google LLC) — `references/markitdown/licenses/flatbuffers/LICENSE`
- **bce-python-sdk 0.9.79**: Apache-2.0 (Baidu, Inc.) — `references/licenses/supplemental/bce-python-sdk-APACHE-2.0.txt`
- **GCC Runtime Libraries** (`libgcc_s_seh-1.dll`, `libgfortran-3.dll`): GPL-3.0-or-later WITH GCC-exception-3.1.
- **Intel Math Kernel Library / OpenMP Runtime** (`mklml.dll`, `libiomp5md.dll`): Intel Simplified Software License (ISSL).
- **OpenBLAS / BLAS / LAPACK** (`libscipy_openblas64_*.dll`, `libblas.dll`, `liblapack.dll`): BSD-3-Clause.
- **Microsoft Visual C++ Runtime** (`vcruntime140.dll`, `vcruntime140_1.dll`, `msvcp140*.dll`): Microsoft Software License Terms for Visual Studio Distributable Code (REDIST).
- **First-Party Native Hosts** (`MineruHost.exe`, `SidecarHost.exe`, `PathBroker.exe`, `SecretPrompt.exe`): First-party software targeting Windows 10/11 built-in .NET Framework 4.x (no .NET runtime binaries redistributed).

---

## 5. General Attribution & Non-Endorsement

Unless explicitly stated otherwise, the names of copyright holders, contributors, and upstream projects (including Microsoft, Google, Baidu, PaddlePaddle, Electron, Chromium, Python Software Foundation, OpenCV, and PDFium) may not be used to endorse or promote products derived from this software without specific prior written permission.
