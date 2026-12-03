# macOS 构建与验收指南

署名：金桥百信（深圳）律师事务所 李金海

在项目根目录运行以下命令。Windows 可以演练应用组装和文件校验。编译 Swift、加载 Paddle 动态库、弹出口令窗口和制作 DMG 都需要 Mac。

## 1. 准备构建机与离线材料

- 使用 Apple Silicon 或 Intel Mac，安装 Xcode Command Line Tools，用 `xcrun swiftc --version`、`xcrun --sdk macosx --show-sdk-path` 检查工具链。应用声明的系统下限为 macOS 13.0，最低版本验收应在对应系统上运行全部二进制。
- 按 `package.json` 和 `pnpm-lock.yaml` 准备本地 Node、pnpm、项目依赖和对应架构的 Electron.app。默认取 `node_modules/electron/dist/Electron.app`，也可设置 `MACOS_ELECTRON_APP` 指向已有的 Mac 离线副本。
- 准备已解压、可迁移、含 pip 的独立 CPython 3.12 目录，入口为 `bin/python3`。例如使用对应 Apple 目标的 python-build-standalone 安装树。普通 venv 会引用构建机上的解释器。[独立 Python 分发格式](https://gregoryszorc.com/docs/python-build-standalone/main/distributions.html)
- 在同架构的维护 Mac 上备齐 CPU wheels 和传递依赖。下例仅用于有网的材料准备机，先核对来源和摘要，再把 wheelhouse 带到离线构建机。仓库锁定版本的 PaddlePaddle 3.3.1 在 PyPI 提供 CPython 3.12 的 macOS arm64 wheel。Intel 构建须另备同版本兼容 wheel；`universal` 整包须有双架构 Electron、Python 和所有本机扩展。[PaddlePaddle 发布文件](https://pypi.org/project/paddlepaddle/3.3.1/#files)

```sh
/path/to/standalone-python/bin/python3 -m pip download --only-binary=:all: \
  --dest /path/to/wheelhouse 'paddlepaddle==3.3.1' 'paddleocr==3.7.0' 'paddlex[ocr]==3.7.2' 'pypdfium2==5.15.2'
```

模型可以取自已校验的 `.runtime/paddleocr-cpu/models` 副本，输入目录应直接含 `PP-OCRv6_small_det`、`PP-OCRv6_small_rec` 和 `PP-LCNet_x1_0_textline_ori`。准备脚本按 `references/paddle/runtime-lock.json` 重算组合 revision，再逐文件核对长度和 SHA-256。把输入放在构建工作树外，使用尚无 `.runtime/python` 和 `.runtime/paddleocr-cpu` 的工作树。

## 2. 编译宿主并准备离线运行时

```sh
ARCH=arm64                       # Intel 用 x86_64，双架构用 universal
bash tools/macos/build-macos-native.sh --arch "$ARCH"
bash tools/macos/prepare-macos-python.sh --arch "$ARCH" \
  --python-dir /path/to/standalone-python \
  --wheelhouse /path/to/wheelhouse \
  --models-dir /path/to/models
```

第一条命令在 `out/native/macos/` 生成原生启动器 `Launcher` 和四个 Swift 宿主，逐个检查 Mach-O 架构。第二条命令在禁止联网的子进程中安装本地 wheels，检查 Python、Paddle CPU 运算和模型摘要，成功后才放入 `.runtime/`。两个 Python 工作进程宿主均使用 `.runtime/python/bin/python3`。[pip 离线安装参数](https://pip.pypa.io/en/stable/cli/pip_install/)

桌面界面需要同一源码版本生成的 `out/main`、`out/preload` 和 `out/renderer`。可以从同版本的前端构建复制这三个目录。若在 Mac 从源码构建，而现有 Vite 配置仍调用 Windows 编译脚本，可在项目根目录执行下面的命令。它沿用原有前端配置，把已经完成的原生编译从此次前端构建中移出。

```sh
(
  set -eu
  config_dir=$(mktemp -d "$PWD/.mac-vite.XXXXXXXX")
  trap 'rm -rf "$config_dir"' EXIT
  cat > "$config_dir/electron.vite.config.mts" <<'CONFIG'
import config from '../desktop/electron.vite.config.ts'
config.main.plugins = config.main.plugins.filter(p => p?.name !== 'build-native-path-broker')
export default config
CONFIG
  pnpm typecheck
  pnpm exec electron-vite build --config "$config_dir/electron.vite.config.mts"
)
```

## 3. 构建应用和磁盘映像

```sh
node tools/macos/build-macos-app.mjs --arch "$ARCH"
APP="$PWD/build/macos/材料脱敏助手.app"
node tools/macos/build-macos-app.mjs --verify "$APP" --require-real
bash tools/macos/build-macos-dmg.sh --app "$APP"
```

组装目录默认为 `build/macos/`，可用 `--out-dir` 指定新目录。外层原生启动器清理环境变量后，从 `Contents/Resources/app` 调起内置的 `Contents/Frameworks/Electron.app`。真实构建使用系统的 `sips` 和 `iconutil` 生成 Finder 图标。

DMG 脚本在临时卷目录内签署应用副本。它先签 Python、Paddle、Swift 宿主和 Electron 的嵌套组件，再刷新 `Contents/Resources/macos-manifest.json`，最后签外层应用。清单逐文件校验字节数和 SHA-256，仅排除清单自身、外层主启动器和外层 `Contents/_CodeSignature/` 签名目录。外层严格验签覆盖启动器，内层 Electron 的签名资源也进入清单。DMG 通过映像校验和只读挂载复核后，脚本输出 `releases/macos/材料脱敏助手-<版本>-macOS-<架构>.dmg` 及最终 SHA-256。同名映像已存在时使用新的构建工作树。

只需要已签名的独立应用时，可对新组装的包执行 `bash tools/macos/sign-macos-app.sh --app "$APP" --mode adhoc`。单独签署已有 Developer ID 的构建可传 `--mode release --identity "<Developer ID Application 证书名称或指纹>"`。可用 `node tools/macos/build-macos-app.mjs --verify-manifest "$APP" --require-real` 复核签名后的清单。

Windows 上可运行 `node --test tests/product/macos-platform-contract.test.mjs` 演练构建。要单独查看合成应用，可运行 `node tools/macos/build-macos-app.mjs --synthetic --arch arm64 --out-dir <新目录>`。合成文件可用于检测漏装、篡改和清单差异；DMG 构建要求真实二进制。

### 选择签名模式

| 用途 | GitHub Actions 的 `signing_mode` | 验收依据 |
| --- | --- | --- |
| 同事内测，无需 Apple 付费账号 | `adhoc`，手动运行和分支推送的默认值 | 安装、中文窗口、建案及内外两层严格验签均须通过。报告保留 Gatekeeper 对内测应用的实际判定。 |
| 正式分发，有 Developer ID Application 证书 | `release`，手动选择 | 对包内代码启用 Hardened Runtime，用指定团队身份签署应用和 DMG，向 Apple 提交最终映像。公证获准后装订票据并验证，再生成 SHA-256。安装验收核对两层应用签名的 Team ID、DMG 票据及 Gatekeeper 对映像和已装应用的放行结果。 |

**内测同事第一次打开。** 从可信渠道取得 DMG 和该次构建的 `SHA256SUMS.txt`，在同一目录执行 `shasum -a 256 -c SHA256SUMS.txt`。摘要匹配后，把应用拖入「应用程序」，弹出 DMG，再双击应用。如果 macOS 提示无法验证开发者，打开「系统设置 → 隐私与安全性」，在该应用的提示旁点「仍要打开」，按系统提示确认。仅对这次核对过的内测应用操作。[Apple 首次打开说明](https://support.apple.com/zh-cn/102445)

**配置正式签名。**

1. 从「钥匙串访问」导出同一团队的 **Developer ID Application** 证书及其私钥为带密码的 `.p12`。在 GitHub 仓库打开 **Settings → Secrets and variables → Actions → New repository secret**。将 `base64 -i signing.p12 | pbcopy` 复制的内容存为 `MACOS_CERT_P12_B64`，导出密码存为 `MACOS_CERT_PASSWORD`，开发者团队的 10 位标识存为 `APPLE_TEAM_ID`。
2. 配置一组公证凭证。使用 App Store Connect 团队 API 密钥时，分别添加 `ASC_KEY_P8_B64`（以相同方法编码的 .p8 私钥）、`ASC_KEY_ID` 和 `ASC_ISSUER_ID`。使用 Apple 账号时，添加 `APPLE_ID` 和专为该应用生成的 `APPLE_APP_SPECIFIC_PASSWORD`。两套都齐备时优先使用 API 密钥。[Apple 公证凭证说明](https://developer.apple.com/documentation/technotes/tn3147-migrating-to-the-latest-notarization-tool)
3. 在 **Actions → Build macOS DMG → Run workflow** 选择 `arm64` 和 `release`。缺必需的 Secret 会在安装依赖前终止。签名步骤把证书导入临时钥匙串，公证最外层 DMG，验证装订结果后才输出摘要。下载该次运行的 DMG、`SHA256SUMS.txt` 及五项真机报告。交付本地构建时，也可在 Mac 上设置同名环境变量并运行 `bash tools/macos/build-macos-dmg.sh --app "$APP" --mode release`。[Apple 嵌套容器分发指南](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution)

## 4. Mac 真机验收

1. **宿主与运行时。** 在准备好的 Mac 工作树运行 `node --test tests/product/macos-platform-contract.test.mjs`。真机测试通过管道检查文件身份、符号链接拒绝、旧摘要追加拒绝和租约释放，还用 SidecarHost 和 Python 执行 `core.status`，核对进程退出、回收和清理。macOS 的 `flock` 是协作锁，其他程序仍可能改写文件；路径代理在使用租约时重新核对文件身份和摘要。保存退出码和失败阶段。
2. **安装与启动。** 核对该次 DMG 的摘要，把应用拖到卷内的「Applications」后弹出映像。断网后从「应用程序」双击启动，检查中文标题、窗口和新建案件。保存外层应用和内层 Electron 各自的 `codesign --verify --deep --strict` 退出码及 Gatekeeper 实际判定。正式模式还需与上表的团队、公证和放行记录相符。
3. **离线解析。** OCR 已接入 Seatbelt 外连拒绝检查，并核对包内 CPython 3.12 的启动路径、三个离线模型的文件摘要与组合版本。Sidecar 已支持 POSIX 绝对路径，发布模块已支持私有目录（`0700`）和排他创建的私有文件（`0600`）。这三处 macOS 适配已完成，待 Mac 真机实跑验收。在新的测试案件中导入一份合成扫描件，走完识别、复核与导出。核对识别正文、本地输出及发布权限，记录失败阶段和错误码。
4. **口令。** 对合成案件启动口令操作，各测一次取消和确认。取消应返回业务取消状态；确认应能使用同一测试口令重开。只记录状态和字节数。原始口令通过 fd 3 的二进制管道传递。
5. **卸载与保留。** 在 `~/Library/Application Support/CaseRedactor/workspaces` 确认测试案件存在，记录其测试编号和材料数量。完全退出应用，只将「应用程序」中的 `材料脱敏助手.app` 移到废纸篓，确认案件目录仍在。重新安装同一 DMG，从应用内打开原案件，核对编号、材料数量和复核结果。

分别记录所测 Mac 芯片、macOS 版本、应用版本、DMG 摘要和上述各项结果。一次 `arm64` 启动只覆盖该架构；`universal` 候选需在两种芯片上分别启动与执行离线验收。

## 5. 从私有仓库下载已验收的 arm64 安装包

**Build macOS DMG** 成功构建 arm64 包后，会在 Mac 上逐项验证该次 DMG 的摘要、安装启动与建案、离线 OCR 至导出、口令操作、卸载重装后重开原案。五项全部通过后，工作流自动把安装包和校验文件长期保存在私有仓库 `leekimhae/mac-legal-document-desensitizer` 的 GitHub Release。默认标签为 `v0.1.0-macos`。手动运行时可填写 `release_tag` 指定其他标签。

打开对应标签的 **Assets**，把显示为 `材料脱敏助手-0.1.0-macOS-arm64.dmg` 的安装包和 `SHA256SUMS.txt` 下载到同一目录。如果下载后的 DMG 文件名与校验文件中列出的名称不同，先将 DMG 改为校验文件中的名称，再运行 `shasum -a 256 -c SHA256SUMS.txt`。确认输出 `OK` 后再安装。[默认版本下载页](https://github.com/leekimhae/mac-legal-document-desensitizer/releases/tag/v0.1.0-macos)

要核对某次发布，在同一仓库的 `ci/macos-dmg-acceptance` 分支打开 `reports/run-<run_id>/release.json`，其中 `<run_id>` 是 Actions 运行编号。同目录的 `summary.md` 和 `report.json` 记录五项验收结果。最近一次发布的回执在 `latest/release.json`。
