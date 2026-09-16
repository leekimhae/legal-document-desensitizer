import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const demo = join(root, 'demo');
const demoRequire = createRequire(join(demo, 'package.json'));
export const htmlName = '双击打开演示.html';
export const delivery = join(root, 'releases/offline-demo');
export const unpacked = join(delivery, '法律文书脱敏助手-离线演示');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function assembleOfflineHtml(javascript, css) {
  assert.ok(!/@import\b|<\/style/i.test(css), 'Styles must be standalone.');
  for (const match of css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    assert.ok(match[2].startsWith('data:'), 'Styles must be standalone data assets.');
  }
  // Preserve string values while preventing the HTML parser from ending the script.
  const script = javascript.replace(/<\/script/gi, (closing) => closing.replace('/', '\\/'));
  const digest = createHash('sha256').update(script).digest('base64');
  const policy = `default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>法律文书脱敏助手 · 离线交互演示</title>
<style>${css}</style></head><body>
<noscript>请使用启用 JavaScript 的 Microsoft Edge 或 Chrome 打开此文件。</noscript>
<div id="root"></div><script>${script}</script></body></html>
`;
}

export async function buildOfflineDemo() {
  const { build } = await import(pathToFileURL(demoRequire.resolve('vite')).href);
  const { default: react } = await import(pathToFileURL(demoRequire.resolve('@vitejs/plugin-react')).href);
  const { default: tailwind } = await import(pathToFileURL(demoRequire.resolve('@tailwindcss/postcss')).href);
  const result = await build({
    root: demo,
    configFile: false,
    envFile: false,
    publicDir: false,
    plugins: [react()],
    css: { postcss: { plugins: [tailwind({ base: demo })] } },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      write: false,
      target: 'es2020',
      minify: true,
      sourcemap: false,
      cssCodeSplit: false,
      lib: { entry: join(demo, 'offline-entry.tsx'), name: 'OfflineDemo', formats: ['iife'] },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap((bundle) => bundle.output);
  const scripts = output.filter((item) => item.type === 'chunk');
  const styles = output.filter((item) => item.type === 'asset' && item.fileName.endsWith('.css'));
  assert.equal(scripts.length, 1, 'Offline demo must contain one self-contained script.');
  assert.equal(styles.length, 1, 'Offline demo must contain one stylesheet.');
  assert.equal(output.length, 2, 'Unexpected external asset in offline bundle.');
  assert.deepEqual(scripts[0].imports, []);
  assert.deepEqual(scripts[0].dynamicImports, []);
  const html = assembleOfflineHtml(scripts[0].code, String(styles[0].source));
  await mkdir(unpacked, { recursive: true });
  const files = [htmlName, '使用说明.txt', '第三方许可.txt'];
  for (const name of await readdir(unpacked)) {
    assert.ok([...files, 'manifest.json'].includes(name), `Unexpected existing delivery file: ${name}`);
  }
  await writeFile(join(unpacked, htmlName), html, 'utf8');
  await writeFile(join(unpacked, '使用说明.txt'), '\uFEFF' + [
    '法律文书脱敏助手 · Windows 离线交互演示',
    '',
    '1. 先将压缩包完整解压到电脑或 U 盘上的文件夹。',
    '2. 双击“' + htmlName + '”，使用 Microsoft Edge 或 Google Chrome 打开。',
    '   如果双击打开了其他程序：右键此文件 → 打开方式 → Microsoft Edge。',
    '3. 不需要联网、服务器、管理员权限或安装开发工具。',
    '',
    '演示顺序：左侧点击“导入材料”，再按底部按钮体验解析、律师复核、发布。',
    '首页沿用网页版，默认展示律师复核。可切换类别、确认替换、框选正文添加人工规则并撤销。',
    '“发布”只模拟结果；不会处理、读取或写入真实案件材料。所有案件数据均为虚构。',
    '刷新页面即可重置全部演示状态；关闭浏览器即结束演示，没有后台服务。',
    '',
    '如使用加密压缩包，解压时需输入发送者单独提供的密码；解压后 HTML 本身没有密码保护。',
    '加密 ZIP 请使用支持 AES ZIP 的解压工具（例如 7-Zip）；Windows 自带解压可能不支持。',
    '建议出发前在目标电脑解压，并在断网状态下打开一次。',
    '',
    'manifest.json 为文件大小和 SHA-256 校验清单；第三方许可见“第三方许可.txt”。',
  ].join('\r\n'), 'utf8');
  const packages = ['react', 'react-dom', 'scheduler', 'lucide-react', 'tailwindcss'];
  const reactDomRequire = createRequire(demoRequire.resolve('react-dom'));
  const notices = [];
  for (const name of packages) {
    const resolver = name === 'scheduler' ? reactDomRequire : demoRequire;
    const packageFile = resolver.resolve(`${name}/package.json`);
    const info = JSON.parse(await readFile(packageFile, 'utf8'));
    const license = await readFile(join(dirname(packageFile), 'LICENSE'), 'utf8');
    notices.push(`${name} ${info.version}\n${license}`);
  }
  await writeFile(join(unpacked, '第三方许可.txt'), notices.join('\n\n--------------------\n\n'), 'utf8');
  const manifest = {
    schemaVersion: 1,
    kind: 'offline-demo',
    entry: htmlName,
    generatedAt: new Date().toISOString(),
    realCaseProcessing: false,
    files: await Promise.all(files.map(async (name) => {
      const bytes = await readFile(join(unpacked, name));
      return { name, bytes: bytes.length, sha256: sha256(bytes) };
    })),
    sourceSha256: Object.fromEntries(await Promise.all([
      'demo/app/page.tsx', 'demo/app/manual-redaction.ts', 'demo/app/globals.css',
      'demo/offline-entry.tsx', 'tools/demo/build-offline-demo.mjs', 'demo/pnpm-lock.yaml',
    ].map(async (name) => [name, sha256(await readFile(join(root, name)))]))),
  };
  await writeFile(join(unpacked, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { unpacked, html: join(unpacked, htmlName), bytes: Buffer.byteLength(html) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildOfflineDemo().then((result) => console.log(JSON.stringify(result))).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
