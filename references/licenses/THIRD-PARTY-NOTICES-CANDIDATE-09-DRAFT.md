# THIRD-PARTY SOFTWARE NOTICES AND INFORMATION (CANDIDATE 09 DRAFT)

> **Status**: Engineering compliance draft bound to Candidate 09 (`35d420c971d8abcc2ef9ee9efdf7cc2119b46d32`, ZIP SHA-256 `52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30`). Prepared for inclusion at the package root in Candidate 10 after legal counsel review. This draft does not grant distribution approval for frozen Candidate 09.

This application incorporates third-party open-source software, pre-trained models, and runtime libraries. Full unmodified license texts are retained in the packaged `licenses/`, `runtime/electron/`, `.runtime/`, and `*.dist-info/` directories referenced below.

---

## 1. Core Application Runtimes

### 1.1 Electron 44.1.1 & Chromium
- **License**: Electron (MIT); Chromium & bundled third-party components (BSD-3-Clause, MIT, Apache-2.0, LGPL-2.1 for `ffmpeg.dll`, and other licenses).
- **Shipped Notices**:
  - `runtime/electron/LICENSE`
  - `runtime/electron/LICENSES.chromium.html` (20,472,827 bytes)

### 1.2 CPython Embeddable Runtimes (3.12.10 & 3.10.11)
- **License**: Python Software Foundation License Version 2 (`PSF-2.0`), plus bundled third-party notices for OpenSSL (`libcrypto-3.dll`/`libssl-3.dll` Apache-2.0; `libcrypto-1_1.dll`/`libssl-1_1.dll` OpenSSL License), `libffi` (MIT), and `sqlite3` (Public Domain).
- **Shipped Notices**:
  - `.runtime/python/LICENSE.txt`
  - `.runtime/paddleocr-cpu/python/LICENSE.txt`

---

## 2. Document Parsing, OCR Engines & Pre-Trained Models

### 2.1 Microsoft MarkItDown 0.1.7
- **License**: MIT License (Copyright (c) Microsoft Corporation).
- **Required Packaging Addition**: `licenses/markitdown/LICENSE`, `references/markitdown/NOTICE.md`, `references/markitdown/sbom.cdx.json`.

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
- **Required Packaging Addition**: Place Apache-2.0 text and model provenance notice at `.runtime/paddleocr-cpu/models/LICENSE`.

### 2.3 Google Magika 0.6.3 & `standard_v3_3` Model
- **License**: Apache License 2.0 (Copyright (c) Google LLC), covering both Python package and `standard_v3_3/model.onnx` (SHA-256 `fe2d2eb49c5f88a9e0a6c048e15d6ffdf86235519c2afc535044de433169ec8c`).
- **Required Packaging Addition**: `licenses/magika/LICENSE`.

### 2.4 ONNX Runtime 1.20.1
- **License**: MIT License (Copyright (c) Microsoft Corporation) + Third-Party Notices.
- **Shipped Notices**:
  - `.runtime/markitdown-0.1.7/onnxruntime/LICENSE`
  - `.runtime/markitdown-0.1.7/onnxruntime/ThirdPartyNotices.txt`

### 2.5 PDFium & pypdfium2 (5.13.0 / PDFium 7999 & 5.15.2 / PDFium 8149)
- **License**: `pypdfium2` (BSD-3-Clause / Apache-2.0); PDFium (BSD-3-Clause) and bundled third-party dependency licenses (ICU, FreeType, libjpeg-turbo/IJG, OpenJPEG, LCMS, libpng, libtiff, zlib, abseil, agg23, fast_float, simdutf, llvm-libc, etc.).
- **Shipped Notices**:
  - `.runtime/markitdown-0.1.7/pypdfium2-5.13.0.dist-info/licenses/` (19 files)
  - `.runtime/paddleocr-cpu/python/Lib/site-packages/pypdfium2-5.15.2.dist-info/licenses/` (37 files)
- **Note**: Candidate 10 should deduplicate to a single PDFium version and complete controlled-build or counsel sign-off per WB-07.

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

- **FlatBuffers 25.12.19**: Apache-2.0 (Google LLC) — include `licenses/flatbuffers/LICENSE` in Candidate 10.
- **bce-python-sdk 0.9.79**: Apache-2.0 (Baidu, Inc.) — include Apache-2.0 license text from `baidubce/bce-sdk-python` in Candidate 10.
- **cobble 0.1.4**: Declared BSD-2-Clause (Michael Williamson) — planned for removal in Candidate 10 via Mammoth.js worker replacement.
- **GCC Runtime Libraries** (`libgcc_s_seh-1.dll`, `libgfortran-3.dll`): GPL-3.0-or-later WITH GCC-exception-3.1.
- **Intel Math Kernel Library / OpenMP Runtime** (`mklml.dll`, `libiomp5md.dll`): Intel Simplified Software License (ISSL).
- **OpenBLAS / BLAS / LAPACK** (`libscipy_openblas64_*.dll`, `libblas.dll`, `liblapack.dll`): BSD-3-Clause.
- **Microsoft Visual C++ Runtime** (`vcruntime140.dll`, `vcruntime140_1.dll`, `msvcp140-*.dll`): Microsoft Software License Terms for Visual Studio Distributable Code (REDIST).
- **First-Party Native Hosts** (`MineruHost.exe`, `SidecarHost.exe`, `PathBroker.exe`, `SecretPrompt.exe`): First-party software targeting Windows built-in .NET Framework 4.x (no .NET runtime binaries redistributed).

---

## 5. General Attribution & Non-Endorsement

Unless explicitly stated otherwise, the names of copyright holders, contributors, and upstream projects (including Microsoft, Google, Baidu, PaddlePaddle, Electron, Chromium, Python Software Foundation, OpenCV, and PDFium) may not be used to endorse or promote products derived from this software without specific prior written permission.
