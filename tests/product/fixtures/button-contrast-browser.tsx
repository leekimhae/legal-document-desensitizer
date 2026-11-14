import { createRoot } from 'react-dom/client';
import { ReleasePanel } from '../../../desktop/renderer/src/ReleasePanel';
import '../../../desktop/renderer/src/preview.css';
import '../../../desktop/renderer/src/region.css';
import '../../../desktop/renderer/src/manual.css';
import '../../../desktop/renderer/src/findings.css';
// The entrypoint imports the shell after the business panels, as main.tsx does.
import '../../../desktop/renderer/src/styles.css';

createRoot(document.getElementById('root')!).render(
  <div className="app-shell soft-cards-shell" style={{ display: 'block', overflow: 'auto' }}>
    <main className="workspace" style={{ overflow: 'visible' }}>
      <ReleasePanel workspace={null} disabled={false} onBusyChange={() => undefined} />
      <section className="workspace-panel" aria-label="合成按钮状态">
        <button id="ordinary" type="button">普通按钮</button>
        <button id="primary" className="primary-button" type="button">主要操作</button>
        <button id="secondary" className="secondary-button" type="button">打开或重新解析</button>
        <button id="text-button" className="text-button" type="button">收起提示</button>
        <button id="disabled" type="button" disabled>暂不可用</button>
        <button id="disabled-selected" type="button" aria-pressed="true" disabled>已选但不可用</button>
        <div data-case-recognition><button id="recognition" type="button">识别操作</button></div>
        <div data-case-review-actions><button id="review" type="button">复核操作</button></div>
        <div data-manual-workbench><div><button id="manual" type="button">人工规则操作</button></div></div>
        <div data-region-plan><div className="region-actions"><button id="region-action" type="button">安全图操作</button></div></div>
        <div data-region-plan><div data-safe-render><button id="safe-render" type="button">查看安全图片</button></div></div>
        <div className="review-quick-actions"><button id="pressed" type="button" aria-pressed="true">选中的复核动作</button></div>
        <nav className="region-documents"><button id="document" type="button" aria-pressed="true">材料<span className="region-document-facts">合成页数</span></button></nav>
        <div className="region-offsets"><button id="offset" type="button" aria-pressed="true">偏移<span className="region-offset-text">合成文字</span></button></div>
        <ul className="preview-index"><li><button id="index" type="button" data-selected="true">
          <span className="preview-risk pending-decision">待定</span><span className="preview-index-text">合成定位文字</span>
          <span className="preview-index-where">类别</span><span className="preview-index-token">代称</span>
        </button></li></ul>
        <ul className="preview-index"><li><button id="index-unverified" type="button" data-selected="true">
          <span className="preview-risk unverified">未核验</span><span className="preview-index-text">合成未核验文字</span>
          <span className="preview-index-where">类别</span><span className="preview-index-token">代称</span>
        </button></li></ul>
        <ul className="preview-index"><li><button id="index-clear" type="button" data-selected="false">
          <span className="preview-risk">已复核</span><span className="preview-index-text">合成已复核文字</span>
          <span className="preview-index-where">类别</span><span className="preview-index-token">代称</span>
        </button></li></ul>
      </section>
    </main>
  </div>,
);
