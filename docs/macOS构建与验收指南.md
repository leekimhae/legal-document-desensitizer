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

第一条命令在 `out/native/macos/` 生成四个可执行文件，逐个检查 Mach-O 架构。第二条命令在禁止联网的子进程中安装本地 wheels，检查 Python、Paddle CPU 运算和模型摘要，成功后才放入 `.runtime/`。两个宿主均使用 `.runtime/python/bin/python3`。离线材料缺失时可补齐材料重试。[pip 离线安装参数](https://pip.pypa.io/en/stable/cli/pip_install/)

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

应用位于 `build/macos/`，也可用 `--out-dir` 选择另一个新输出目录。启动器从包内打开 Electron 和 `Contents/Resources/app`。在 macOS 上构建实际应用时，打包脚本使用系统自带的 `sips` 和 `iconutil` 将窗口图标转换为 Finder 使用的 `Contents/Resources/AppIcon.icns`。清单位于 `Contents/Resources/macos-manifest.json`，记录相对路径、字节数、SHA-256 和总数；清单自身不参加自校验。DMG 脚本会再核一次待装盘的副本，生成 `releases/macos/材料脱敏助手-<版本>-macOS-<架构>.dmg`，校验映像并打印 SHA-256。同名应用或映像已存在时，请换输出目录或使用新工作树。

Windows 上可运行 `node --test tests/product/macos-platform-contract.test.mjs` 演练构建。要单独查看合成应用，可运行 `node tools/macos/build-macos-app.mjs --synthetic --arch arm64 --out-dir <新目录>`。合成文件可用于检测漏装、篡改和清单差异；DMG 构建要求真实二进制。

## 4. Mac 真机验收

1. **宿主与运行时。** 在准备好的 Mac 工作树运行 `node --test tests/product/macos-platform-contract.test.mjs`。真机测试通过管道检查文件身份、符号链接拒绝、旧摘要追加拒绝和租约释放，还用 SidecarHost 和 Python 执行 `core.status`，核对进程退出、回收和清理。macOS 的 `flock` 是协作锁，其他程序仍可能改写文件；路径代理在使用租约时重新核对文件身份和摘要。保存退出码和失败阶段。
2. **安装与启动。** 对照构建端输出检查 `shasum -a 256 "<DMG 路径>"`，双击打开 DMG，把应用拖到卷内的「Applications」，弹出映像。断网后从「应用程序」双击启动，检查中文标题、窗口和新建案件。若 Gatekeeper 阻止启动，记录系统版本和提示。此构建链未执行 Developer ID 签名或公证。
3. **离线解析。** OCR 已接入 Seatbelt 外连拒绝检查，并核对包内 CPython 3.12 的启动路径、三个离线模型的文件摘要与组合版本。Sidecar 已支持 POSIX 绝对路径，发布模块已支持私有目录（`0700`）和排他创建的私有文件（`0600`）。这三处 macOS 适配已完成，待 Mac 真机实跑验收。在新的测试案件中导入一份合成扫描件，走完识别、复核与导出。核对识别正文、本地输出及发布权限，记录失败阶段和错误码。
4. **口令。** 对合成案件启动口令操作，各测一次取消和确认。取消应返回业务取消状态；确认应能使用同一测试口令重开。只记录状态和字节数。原始口令通过 fd 3 的二进制管道传递。
5. **卸载与保留。** 在 `~/Library/Application Support/CaseRedactor/workspaces` 确认测试案件存在，记录其测试编号和材料数量。完全退出应用，只将「应用程序」中的 `材料脱敏助手.app` 移到废纸篓，确认案件目录仍在。重新安装同一 DMG，从应用内打开原案件，核对编号、材料数量和复核结果。

分别记录所测 Mac 芯片、macOS 版本、应用版本、DMG 摘要和上述各项结果。一次 `arm64` 启动只覆盖该架构；`universal` 候选需在两种芯片上分别启动与执行离线验收。
