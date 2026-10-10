# Draft — PDFium Windows build provenance and notice materials request

This is a prepared draft only. It has not been sent, posted, or submitted as an issue.

Subject: Build and bundled component/license evidence for plain Windows x64 PDFium 7891 and 7999

We are auditing the plain Windows x64 DLLs distributed with pypdfium2 5.10.1 and 5.13.0. The DLLs byte-match your official `pdfium-win-x64.tgz` assets:

| Release | DLL SHA256 | Asset SHA256 |
| --- | --- | --- |
| chromium/7891 | `e66bd5aefc2829f12ef41227f83a6ec6d60673ec77ef64153a05e7ffbae9072e` | `1a5b95fde0eb446a5709ffc4a2e6691fa2b5ace224cee20dddd16c110c5ce60e` |
| chromium/7999 | `fb898a1f5ace57805834f390407500bdb6ef93eff326a252ad334a8aae809d8e` | `55329d5cb5de8a379a2fc563106492d7f385a1f795d18970922c71f708f9fbb4` |

The archive `args.gn` disables V8/XFA and component builds. We have preserved all distributed license files and pinned source LICENSE/CREDITS texts. We are trying to distinguish source/build-time notices from code or data retained in each DLL, without treating the entire DLL as subject to a build script's GPL terms.

Could you provide any retained provenance or an authoritative component/notice attestation tied to these exact DLL hashes, covering the following?

1. Exact PDFium, Chromium build/buildtools, ICU, libc++, llvm-libc and compiler toolchain revisions used by the successful Windows x64 builds; all effective GN arguments and downstream patches.
2. Final linker command/response file and its input libraries, with archive-member/object or source-origin mapping where available. In particular, the static libc++ input and `clang_rt.builtins-x86_64.lib`, plus the compiler package/library hashes and associated license/notice manifest.
3. ICU data inputs/embedded data resource manifest, or confirmation that the complete distributed ICU LICENSE covers the shipped code and data and that the named Autoconf scripts are only build tooling under their stated exceptions.
4. Header-derived or exceptional third-party components whose notices are identified within source-file headers or subdirectories and are not covered by the distributed root notices.
5. Confirmation of which notices must accompany the binaries, including any applicable legacy libc++/compiler-rt NCSA/MIT terms or embedded third-party notices. A complete conservative notice attestation would be useful even if optimization prevents exact final object reconstruction.

We observed that the archived builder license extractor obtains library names with a pattern limited to `[a-z0-9_-]`, then ignores `libc`. This appears to truncate a `libc++` path to `libc`. The PDFium llvm-libc GN target at the associated source revisions is a header configuration group rather than a runtime source target, while libc++ and Clang builtins have distinct root license/credits texts. We would appreciate clarification of the intended notice coverage; this observation is not a claim that the DLL contains any particular legacy object.

Public workflow metadata was available, but the historical run-log download API returned HTTP 403 requiring repository admin rights. We are not asking for account credentials. Saved logs, generated manifests, or a hash-bound public attestation would suffice.
