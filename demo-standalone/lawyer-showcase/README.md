# 律师离线展示专版

任务 `OFFLINE-LAWYER-DEMO-01`，用户选择方案 B，并纠正旧 v3 界面已弃用。UI 以当前桌面 App/styles/shell-model 为准：顶部横向四步、左任务看板、中工作区、右导航、底部原则卡。构建直接内联整份正式桌面 CSS，并在清单中固定三份基准文件哈希。新建独立源目录，不覆盖历史 Demo 或正式桌面业务。

三份虚构材料贯穿同一房屋买卖纠纷。解析与目录生成是模拟；类别、逐项复核、保留、统一代称、人工选词及撤销、跨文书预览和本次文本下载实际作用于示例文字。没有真实 OCR、签署、加密或案件处理能力声明。

## 开发与验证

`index.html` 是构建模板；实际交付入口是构建后的 `双击开始演示.html`。

```powershell
node --test demo-standalone/lawyer-showcase/tests/*.test.mjs
node tools/demo/build-lawyer-showcase.mjs
```

使用已有 Vite，不新增运行时依赖。ZIP 构建使用 Python 标准库；如果 PATH 没有 Python，设置构建进程环境变量 `SHOWCASE_PYTHON` 指向已有 Python 可执行文件。交付包仅需浏览器。

浏览器验收脚本 `tools/acceptance/run-lawyer-showcase.mjs` 使用已安装的 Playwright，`SHOWCASE_PLAYWRIGHT` 指向其 `index.mjs`。脚本从 ZIP 解压后离线打开，验证四步流程和状态、中文路径、下载、屏幕尺寸，并将六张截图复制到交付目录。最后运行：

```powershell
node tools/demo/build-lawyer-showcase.mjs --package-only --with-screenshots
```

仅打包会核对源码与构建清单，源码变化时必须先重建；未知文件或缺入口会被拒绝。验收记录见 [验证报告](../../docs/verification/OFFLINE-LAWYER-DEMO-01-20261117.md)。

## 交付

新输出 `releases/lawyer-showcase-20261117/`。ZIP 无密码，包含唯一 HTML 入口、使用说明、讲解提纲、虚构成果样例、截图备份及文件哈希清单。正式软件和 WB08 的验收/分发门禁不随本演示交付改变。
