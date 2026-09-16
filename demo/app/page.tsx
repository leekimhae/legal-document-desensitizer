'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleAlert,
  FileCheck2,
  FileText,
  FolderLock,
  FolderOutput,
  HardDrive,
  LockKeyhole,
  MousePointer2,
  RotateCcw,
  ScanText,
  SlidersHorizontal,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  applyManualRules,
  buildManualRule,
  hasPartialRuleOverlap,
  redactionCategories,
  suggestReplacement,
  type ManualRedactionRule,
  type ManualRuleScope,
  type MaterialText,
  type RedactionCategoryId,
} from './manual-redaction';

type FindingStatus = 'accepted' | 'pending' | 'ignored';
type Finding = {
  id: number;
  category: RedactionCategoryId;
  type: string;
  source: string;
  replacement: string;
  confidence: number;
  status: FindingStatus;
};

declare global {
  interface Navigator {
    modelContext?: {
      registerTool: (tool: {
        name: string;
        description: string;
        inputSchema: object;
        execute: (
          input: { stage: number },
          context?: { signal?: AbortSignal },
        ) => Promise<{ content: Array<{ type: 'text'; text: string }> }>;
      }) => void;
      unregisterTool?: (name: string) => void;
    };
  }
}

const steps = [
  { id: 1, label: '导入材料', hint: '建立本地副本', icon: FileText },
  { id: 2, label: '解析与识别', hint: '自动选择解析器', icon: ScanText },
  { id: 3, label: '律师复核', hint: '逐项确认替换', icon: ShieldCheck },
  { id: 4, label: '发布给 Agent', hint: '输出安全材料目录', icon: FolderOutput },
];

const initialFindings: Finding[] = [
  { id: 1, category: 'person', type: '自然人姓名', source: '陈建国', replacement: '当事人甲', confidence: 99, status: 'accepted' },
  { id: 2, category: 'idNumber', type: '身份证号码', source: '110101199001011234', replacement: '110101********1234', confidence: 100, status: 'accepted' },
  { id: 3, category: 'address', type: '详细住址', source: '杭州市西湖区文一西路1号', replacement: '杭州市西湖区某处', confidence: 97, status: 'accepted' },
  { id: 4, category: 'company', type: '企业名称', source: '广州远辰建设有限公司', replacement: '案涉建设公司', confidence: 96, status: 'accepted' },
  { id: 5, category: 'court', type: '审理法院', source: '杭州市西湖区人民法院', replacement: '某基层人民法院', confidence: 88, status: 'pending' },
];

const manualDocumentText = '经核实，项目经理周明负责现场签证。后续补充协议仍由周明签署，周明并在验收记录中确认。';

type SourceSegment = {
  id: string;
  kind: 'kicker' | 'heading' | 'paragraph' | 'section';
  text: string;
  start: number;
};

const primarySegments = [
  { id: 'title', kind: 'kicker', text: '民事起诉状' },
  { id: 'plaintiff', kind: 'heading', text: '原告：陈建国' },
  { id: 'identity', kind: 'paragraph', text: '身份证号：110101199001011234' },
  { id: 'address', kind: 'paragraph', text: '住所地：杭州市西湖区文一西路1号' },
  { id: 'facts-heading', kind: 'section', text: '事实与理由' },
  { id: 'facts', kind: 'paragraph', text: '原告陈建国与被告广州远辰建设有限公司因建设工程施工合同发生争议，现依法向杭州市西湖区人民法院提起诉讼。' },
  { id: 'supplement-heading', kind: 'section', text: '补充说明' },
  { id: 'supplement', kind: 'paragraph', text: manualDocumentText },
].reduce<SourceSegment[]>((segments, segment) => {
  const previous = segments.at(-1);
  const start = previous ? previous.start + previous.text.length + 1 : 0;
  return [...segments, { ...segment, start } as SourceSegment];
}, []);

const primaryDocumentId = 'complaint';
const primaryDocumentText = primarySegments.map((segment) => segment.text).join('\n');
const materials: MaterialText[] = [
  { id: primaryDocumentId, title: '民事起诉状.pdf', text: primaryDocumentText },
  { id: 'evidence', title: '证据材料.pdf', text: '现场签证单载明周明为项目经理，结算确认页亦由周明签名。' },
  { id: 'facts-note', title: '案件事实说明.docx', text: '周明负责联络施工单位，陈建国负责提交付款凭证。' },
];

const segmentById = Object.fromEntries(primarySegments.map((segment) => [segment.id, segment]));

const files = [
  { name: '民事起诉状.pdf', meta: '1.8 MB · 文字型 PDF', engine: 'MarkItDown' },
  { name: '证据材料.pdf', meta: '12.4 MB · 扫描件 26 页', engine: 'MinerU OCR' },
  { name: '案件事实说明.docx', meta: '86 KB · Word 文档', engine: 'MarkItDown' },
];

function TopBar() {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">隐</div>
        <div>
          <div className="brand-title">法律文书脱敏助手</div>
          <div className="brand-subtitle">LEGAL PRIVACY WORKBENCH · DEMO</div>
        </div>
      </div>
      <div className="top-actions">
        <span className="demo-label"><Sparkles size={13} /> 交互原型 · 数据均为虚构</span>
        <span className="offline"><span className="status-dot" /> 本地离线</span>
      </div>
    </header>
  );
}

function StepNav({ active, onChange }: { active: number; onChange: (value: number) => void }) {
  return (
    <aside className="sidebar">
      <div className="case-card">
        <span>当前任务</span>
        <strong>建设工程合同纠纷</strong>
        <small>创建于 09:42 · 未离开本机</small>
      </div>
      <nav aria-label="脱敏处理步骤" className="step-nav">
        {steps.map((step) => {
          const Icon = step.icon;
          const done = step.id < active;
          return (
            <button
              type="button"
              key={step.id}
              className={`step ${step.id === active ? 'active' : ''}`}
              onClick={() => onChange(step.id)}
            >
              <span className="step-no">{done ? <Check size={15} /> : step.id}</span>
              <Icon size={18} />
              <span><strong>{step.label}</strong><small>{step.hint}</small></span>
              <ChevronRight className="step-arrow" size={16} />
            </button>
          );
        })}
      </nav>
      <div className="privacy-note">
        <LockKeyhole size={18} />
        <div><strong>隐私边界已启用</strong><p>原件、OCR 原文与映射表仅保存在内部工作区。</p></div>
      </div>
    </aside>
  );
}

function PageHeading({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <div className="page-heading">
      <span>{eyebrow}</span>
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}

function ImportStage({ next }: { next: () => void }) {
  return (
    <>
      <PageHeading eyebrow="步骤 01 / 04" title="导入案件材料" text="系统只建立本地副本，并记录文件哈希与来源；原件不会交给 Agent。" />
      <section className="drop-zone">
        <div className="drop-icon"><FolderLock size={28} /></div>
        <h2>将案件材料拖放到这里</h2>
        <p>支持 PDF、Word、TXT；Demo 已放入 3 份虚构材料</p>
        <button type="button" className="secondary-btn">选择文件或文件夹</button>
      </section>
      <section className="panel file-panel">
        <div className="panel-title"><strong>待导入材料</strong><span>3 个文件 · 14.3 MB</span></div>
        {files.map((file) => (
          <div className="file-row" key={file.name}>
            <span className="file-icon"><FileText size={18} /></span>
            <div><strong>{file.name}</strong><small>{file.meta}</small></div>
            <span className="ready-tag">待处理</span>
          </div>
        ))}
      </section>
      <div className="stage-footer"><span><ShieldCheck size={16} /> 已通过路径与文件类型预检</span><button type="button" className="primary-btn" onClick={next}>建立本地工作副本 <ArrowRight size={16} /></button></div>
    </>
  );
}

function ParseStage({ next }: { next: () => void }) {
  return (
    <>
      <PageHeading eyebrow="步骤 02 / 04" title="解析与文字识别" text="根据文件特征自动路由：普通文档用 MarkItDown，扫描件与复杂 PDF 用 MinerU。" />
      <div className="engine-grid">
        <section className="engine-card selected">
          <div className="engine-icon"><FileText size={23} /></div><span className="engine-badge">快速通道</span>
          <h2>MarkItDown</h2><p>电子 PDF、Word 与 TXT 的结构化文字提取。</p>
          <div className="metric"><strong>2</strong><span>份材料<br />已完成</span></div>
        </section>
        <section className="engine-card selected">
          <div className="engine-icon red"><ScanText size={23} /></div><span className="engine-badge red">OCR 通道</span>
          <h2>MinerU</h2><p>扫描 PDF 的版面、表格与文字识别。</p>
          <div className="metric"><strong>26</strong><span>页扫描件<br />已完成</span></div>
        </section>
      </div>
      <section className="panel parse-list">
        <div className="panel-title"><strong>解析结果</strong><span className="success-text"><Check size={14} /> 3 / 3 完成</span></div>
        {files.map((file, index) => (
          <div className="parse-row" key={file.name}>
            <span className="check-circle"><Check size={14} /></span>
            <div><strong>{file.name}</strong><small>{index === 1 ? 'MinerU · OCR 置信度 96.8%' : 'MarkItDown · 文本结构完整'}</small></div>
            <div className="progress-track"><span style={{ width: '100%' }} /></div><b>100%</b>
          </div>
        ))}
      </section>
      <div className="stage-footer"><span><HardDrive size={16} /> 解析产物仅写入内部工作区</span><button type="button" className="primary-btn" onClick={next}>开始识别敏感信息 <ArrowRight size={16} /></button></div>
    </>
  );
}

function ReviewStage({
  findings,
  setFindings,
  enabledCategories,
  onToggleCategory,
  manualRules,
  setManualRules,
  next,
}: {
  findings: Finding[];
  setFindings: (value: Finding[]) => void;
  enabledCategories: RedactionCategoryId[];
  onToggleCategory: (category: RedactionCategoryId) => void;
  manualRules: ManualRedactionRule[];
  setManualRules: Dispatch<SetStateAction<ManualRedactionRule[]>>;
  next: () => void;
}) {
  const [selectedId, setSelectedId] = useState(5);
  const [selection, setSelection] = useState<{ text: string; start: number; documentId: string } | null>(null);
  const [replacement, setReplacement] = useState('');
  const [scope, setScope] = useState<ManualRuleScope>('forward');
  const enabled = useMemo(() => new Set(enabledCategories), [enabledCategories]);
  const visibleFindings = findings.filter((item) => enabled.has(item.category));
  const categoryCounts = useMemo(() => Object.fromEntries(redactionCategories.map((category) => [
    category.id,
    findings.filter((finding) => finding.category === category.id).length,
  ])) as Record<RedactionCategoryId, number>, [findings]);
  const selected = visibleFindings.find((item) => item.id === selectedId) ?? visibleFindings[0];
  const pending = visibleFindings.filter((item) => item.status === 'pending').length;
  const previewRule = useMemo(() => {
    if (!selection || !replacement.trim()) return null;
    try {
      return buildManualRule({
        materials,
        documentId: selection.documentId,
        selectedText: selection.text,
        replacement,
        selectionStart: selection.start,
        scope,
      });
    } catch {
      return null;
    }
  }, [replacement, scope, selection]);
  const automaticRules = useMemo(() => findings.flatMap((finding) => {
    if (!enabled.has(finding.category) || finding.status !== 'accepted') return [];
    const selectionStart = primaryDocumentText.indexOf(finding.source);
    if (selectionStart === -1) return [];
    return [buildManualRule({
      materials,
      documentId: primaryDocumentId,
      selectedText: finding.source,
      replacement: finding.replacement,
      selectionStart,
      scope: 'all',
    })];
  }), [enabled, findings]);
  const ruleConflict = previewRule
    ? hasPartialRuleOverlap(previewRule, [...automaticRules, ...manualRules])
    : false;
  const sanitizedDocumentText = useMemo(
    () => applyManualRules(primaryDocumentText, primaryDocumentId, [...automaticRules, ...manualRules]),
    [automaticRules, manualRules],
  );
  const sanitizedSegments = sanitizedDocumentText.split('\n');

  const update = (status: FindingStatus) => {
    if (!selected) return;
    setFindings(findings.map((item) => item.id === selected.id ? { ...item, status } : item));
  };
  const acceptAll = () => setFindings(findings.map((item) => (
    enabled.has(item.category) && item.status !== 'ignored' ? { ...item, status: 'accepted' } : item
  )));
  const captureSelection = useCallback(() => {
    const browserSelection = window.getSelection();
    if (!browserSelection || browserSelection.isCollapsed || browserSelection.rangeCount === 0) return;
    const range = browserSelection.getRangeAt(0);
    const closestSegment = (node: Node) => (
      node instanceof Element
        ? node.closest<HTMLElement>('[data-source-start]')
        : node.parentElement?.closest<HTMLElement>('[data-source-start]')
    );
    const startSegment = closestSegment(range.startContainer);
    const endSegment = closestSegment(range.endContainer);
    if (!startSegment || !endSegment) return;

    const startPrefixRange = document.createRange();
    startPrefixRange.selectNodeContents(startSegment);
    startPrefixRange.setEnd(range.startContainer, range.startOffset);
    const endPrefixRange = document.createRange();
    endPrefixRange.selectNodeContents(endSegment);
    endPrefixRange.setEnd(range.endContainer, range.endOffset);
    const absoluteStart = Number(startSegment.dataset.sourceStart) + startPrefixRange.toString().length;
    const absoluteEnd = Number(endSegment.dataset.sourceStart) + endPrefixRange.toString().length;
    const rawText = primaryDocumentText.slice(absoluteStart, absoluteEnd);
    const text = rawText.trim();
    if (!text) return;
    const trimOffset = rawText.indexOf(text);
    setSelection({
      text,
      start: absoluteStart + Math.max(0, trimOffset),
      documentId: primaryDocumentId,
    });
    setReplacement(suggestReplacement(text));
    setScope('forward');
  }, []);
  useEffect(() => {
    document.addEventListener('selectionchange', captureSelection);
    return () => document.removeEventListener('selectionchange', captureSelection);
  }, [captureSelection]);
  const confirmManualRule = () => {
    if (!previewRule || ruleConflict) return;
    setManualRules((current) => [...current.filter((rule) => rule.id !== previewRule.id), previewRule]);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  return (
    <>
      <div className="review-heading">
        <PageHeading eyebrow="步骤 03 / 04" title="律师复核脱敏建议" text="先选择需要处理的敏感信息类型；机器负责发现，律师可在正文中补充任何遗漏内容。" />
        <div className="review-score"><strong>{enabledCategories.length} 类</strong><span>当前启用脱敏类型</span></div>
      </div>

      <section className="category-panel panel" aria-label="选择脱敏类型">
        <div className="category-intro"><SlidersHorizontal size={18} /><div><strong>选择脱敏类型</strong><small>关闭后保留原文；数量为当前复核清单中的实体数。</small></div></div>
        <div className="category-options">
          {redactionCategories.map((category) => (
            <label className={`category-option ${enabled.has(category.id) ? 'checked' : ''}`} key={category.id}>
              <input type="checkbox" checked={enabled.has(category.id)} onChange={() => onToggleCategory(category.id)} />
              <span>{category.label}</span><small>{categoryCounts[category.id]}</small>
            </label>
          ))}
        </div>
      </section>

      <div className="manual-hint"><MousePointer2 size={15} /><span><strong>在正文中框选</strong>需要补充脱敏的文字，系统会建议代称并统计后续相同内容。</span></div>

      <div className="review-layout">
        <section className="findings panel">
          <div className="panel-title"><strong>复核清单 {visibleFindings.length + manualRules.length} 项</strong><span className={pending ? 'warning-text' : 'success-text'}>{pending ? `${pending} 项待确认` : '已全部复核'}</span></div>
          {visibleFindings.length === 0 && manualRules.length === 0 && <p className="empty-findings">尚未启用任何自动脱敏类型，可直接在正文中框选。</p>}
          {visibleFindings.map((item) => (
            <button type="button" key={item.id} className={`finding ${item.id === selected?.id ? 'selected' : ''}`} onClick={() => setSelectedId(item.id)}>
              <span className={`finding-status ${item.status}`} >{item.status === 'accepted' ? <Check size={13} /> : item.status === 'ignored' ? '保留' : '!'}</span>
              <span><small>{item.type} · {item.confidence}%</small><strong>{item.source}</strong><em>→ {item.replacement}</em></span>
            </button>
          ))}
          {manualRules.map((manualRule) => (
            <div className="manual-rule-card" key={manualRule.id}>
              <span className="finding-status accepted"><Check size={13} /></span>
              <div><small>人工选词 · {manualRule.affectedCount} 处</small><strong>{manualRule.source}</strong><em>→ {manualRule.replacement}</em></div>
              <button type="button" onClick={() => setManualRules((current) => current.filter((rule) => rule.id !== manualRule.id))}><RotateCcw size={13} /> 撤销人工规则</button>
            </div>
          ))}
        </section>
        <section className="document-card original">
          <div className="doc-bar"><span>原文 · 仅内部可见</span><span>第 1 / 4 页</span></div>
          <article
            className="paper selectable-paper"
            aria-label="可框选的完整原文"
            title="框选任意文字以建立脱敏规则"
          >
            <p className="doc-kicker" data-source-start={segmentById.title.start}>民事起诉状</p>
            <h2 data-source-start={segmentById.plaintiff.start}>原告：{enabled.has('person') ? <mark>陈建国</mark> : '陈建国'}</h2>
            <p data-source-start={segmentById.identity.start}>身份证号：{enabled.has('idNumber') ? <mark>110101199001011234</mark> : '110101199001011234'}</p>
            <p data-source-start={segmentById.address.start}>住所地：{enabled.has('address') ? <mark>杭州市西湖区文一西路1号</mark> : '杭州市西湖区文一西路1号'}</p>
            <p className="doc-section" data-source-start={segmentById['facts-heading'].start}>事实与理由</p>
            <p data-source-start={segmentById.facts.start}>原告陈建国与被告{enabled.has('company') ? <mark>广州远辰建设有限公司</mark> : '广州远辰建设有限公司'}因建设工程施工合同发生争议，现依法向{enabled.has('court') ? <mark className={selected?.id === 5 ? 'focused' : ''}>杭州市西湖区人民法院</mark> : '杭州市西湖区人民法院'}提起诉讼。</p>
            <p className="doc-section" data-source-start={segmentById['supplement-heading'].start}>补充说明</p>
            <p className="selectable-source" data-source-start={segmentById.supplement.start}>{manualDocumentText}</p>
          </article>
        </section>
        <section className="document-card sanitized">
          <div className="doc-bar"><span>脱敏稿 · Agent 可读</span><span className="safe-chip"><ShieldCheck size={12} /> 安全预览</span></div>
          <div className="paper">
            {primarySegments.map((segment, index) => {
              const Element = segment.kind === 'heading' ? 'h2' : 'p';
              const className = segment.kind === 'kicker'
                ? 'doc-kicker'
                : segment.kind === 'section'
                  ? 'doc-section'
                  : sanitizedSegments[index] !== segment.text
                    ? 'manual-output'
                    : undefined;
              return <Element className={className} key={segment.id}>{sanitizedSegments[index]}</Element>;
            })}
          </div>
        </section>
      </div>

      {selection && (
        <section className="selection-editor panel" aria-label="人工选词脱敏设置">
          <div className="selection-summary"><MousePointer2 size={18} /><div><small>已选中文字</small><strong>“{selection.text}”</strong></div></div>
          <label className="replacement-field"><span>系统建议代称（可修改）</span><input aria-label="系统建议代称" value={replacement} onChange={(event) => setReplacement(event.target.value)} /></label>
          <div className="scope-field"><span>应用范围</span><div>
            {([['current', '仅本处'], ['forward', '当前位置及后文'], ['all', '全部材料']] as const).map(([value, label]) => (
              <button type="button" aria-pressed={scope === value} className={scope === value ? 'active' : ''} onClick={() => setScope(value)} key={value}>{label}</button>
            ))}
          </div></div>
          <div className={`impact-count ${ruleConflict ? 'conflict' : ''}`}><small>{ruleConflict ? '与已有规则部分重叠' : '预计影响'}</small><strong>{ruleConflict ? '请重选完整实体' : `${previewRule?.affectedCount ?? 0} 处`}</strong></div>
          <button type="button" className="secondary-btn" onClick={() => setSelection(null)}>取消</button>
          <button type="button" className="primary-btn" disabled={!previewRule || ruleConflict} onClick={confirmManualRule}>应用脱敏规则</button>
        </section>
      )}

      <div className="decision-bar">
        {selected ? <div><small>当前建议</small><strong>{selected.source} → {selected.replacement}</strong></div> : <div><small>当前建议</small><strong>请启用类型或在正文中框选</strong></div>}
        <span className="confidence">{selected ? `置信度 ${selected.confidence}%` : '人工规则优先'}</span>
        <button type="button" className="secondary-btn" disabled={!selected} onClick={() => update('ignored')}>保留原文</button>
        <button type="button" className="outline-btn" disabled={!selected} onClick={() => update('accepted')}><Check size={15} /> 确认替换</button>
        <button type="button" className="primary-btn" onClick={pending ? acceptAll : next}>{pending ? '全部确认替换' : '进入发布检查'} <ArrowRight size={16} /></button>
      </div>
    </>
  );
}

function PublishStage({ ready, manualRuleCount, goReview }: { ready: boolean; manualRuleCount: number; goReview: () => void }) {
  const [published, setPublished] = useState(false);
  return (
    <>
      <PageHeading eyebrow="步骤 04 / 04" title="发布 Agent 安全材料目录" text="通过白名单把脱敏成果发布为普通文件夹，律师可直接授权本地 Agent 读取。" />
      <div className="publish-grid">
        <section className="panel folder-card">
          <div className="folder-head"><span className="folder-icon"><FolderOutput size={24} /></span><div><small>目标目录</small><strong>D:\案件工作区\建设工程合同纠纷\02_Agent脱敏材料</strong></div></div>
          <div className="tree" aria-label="Agent 输出目录结构">
            <p>02_Agent脱敏材料/</p>
            <p className="indent">├─ AGENTS.md <span>Agent 使用边界</span></p>
            <p className="indent">├─ 案件材料索引.md <span>脱敏后材料导航</span></p>
            <p className="indent">├─ documents/ <span>3 份 Markdown</span></p>
            <p className="indent">├─ tables/ <span>证据表格</span></p>
            <p className="indent">├─ manifest.json <span>文件哈希与版本</span></p>
            <p className="indent">└─ safety-report.json <span>脱敏检查报告</span></p>
          </div>
        </section>
        <section className="panel gates-card">
          <div className="panel-title"><strong>发布前安全门</strong><span>{ready ? '6 / 6 通过' : '5 / 6 通过'}</span></div>
          {[
            ['不含案件原件', true], ['不含 OCR 原始输出', true], ['不含身份映射表', true], ['仅发布白名单文件类型', true], ['全文残留敏感信息复扫', true], ['律师已完成全部复核', ready],
          ].map(([label, passed]) => (
            <div className={`gate ${passed ? '' : 'blocked'}`} key={String(label)}><span>{passed ? <Check size={14} /> : <CircleAlert size={14} />}</span><strong>{label}</strong><small>{passed ? '通过' : '待处理'}</small></div>
          ))}
        </section>
      </div>
      <section className={`release-banner ${published ? 'published' : ''}`}>
        <div className="release-icon">{published ? <FileCheck2 size={27} /> : <ShieldCheck size={27} />}</div>
        <div><strong>{published ? '演示发布已完成' : ready ? '材料目录已准备好' : '还有 1 项需要律师确认'}</strong><p>{published ? '已模拟生成 v1 安全材料目录；未写入任何真实案件文件。' : ready ? `将创建可供本地 Agent 使用的脱敏材料文件夹，包含 ${manualRuleCount} 条人工规则。` : `返回复核页确认审理法院；已保留 ${manualRuleCount} 条人工规则。`}</p></div>
        {ready ? <button type="button" className="primary-btn" onClick={() => setPublished(true)}>{published ? '重新演示发布' : '发布 Agent 材料目录'} <ArrowRight size={16} /></button> : <button type="button" className="outline-btn" onClick={goReview}>返回律师复核</button>}
      </section>
      <div className="exclusion-note"><LockKeyhole size={16} /> <strong>永不发布：</strong>原件、OCR 原文、可逆映射、内部日志、密钥与任何网络凭据。</div>
    </>
  );
}

export default function Home() {
  const [activeStage, setActiveStage] = useState(3);
  const [findings, setFindings] = useState(initialFindings);
  const [manualRules, setManualRules] = useState<ManualRedactionRule[]>([]);
  const [enabledCategories, setEnabledCategories] = useState<RedactionCategoryId[]>(
    redactionCategories.filter((category) => category.defaultEnabled).map((category) => category.id),
  );
  const ready = useMemo(() => findings.every((item) => (
    !enabledCategories.includes(item.category) || item.status !== 'pending'
  )), [enabledCategories, findings]);
  const toggleCategory = (category: RedactionCategoryId) => {
    setEnabledCategories((current) => current.includes(category)
      ? current.filter((item) => item !== category)
      : [...current, category]);
  };

  useEffect(() => {
    const modelContext = navigator.modelContext;
    if (!modelContext) return;
    modelContext.registerTool({
      name: 'show_demo_stage',
      description: '在法律文书脱敏助手 Demo 中切换到指定流程步骤。',
      inputSchema: { type: 'object', properties: { stage: { type: 'integer', enum: [1, 2, 3, 4] } }, required: ['stage'], additionalProperties: false },
      execute: async ({ stage }, context) => {
        if (context?.signal?.aborted) throw new DOMException('操作已取消', 'AbortError');
        if (![1, 2, 3, 4].includes(stage)) throw new Error('stage 必须是 1、2、3 或 4');
        setActiveStage(stage);
        return { content: [{ type: 'text', text: `已切换到步骤 ${stage}：${steps[stage - 1].label}` }] };
      },
    });
    return () => modelContext.unregisterTool?.('show_demo_stage');
  }, []);

  return (
    <main className="app-shell">
      <TopBar />
      <div className="workspace">
        <StepNav active={activeStage} onChange={setActiveStage} />
        <div className="content">
          {activeStage === 1 && <ImportStage next={() => setActiveStage(2)} />}
          {activeStage === 2 && <ParseStage next={() => setActiveStage(3)} />}
          {activeStage === 3 && (
            <ReviewStage
              findings={findings}
              setFindings={setFindings}
              enabledCategories={enabledCategories}
              onToggleCategory={toggleCategory}
              manualRules={manualRules}
              setManualRules={setManualRules}
              next={() => setActiveStage(4)}
            />
          )}
          {activeStage === 4 && <PublishStage ready={ready} manualRuleCount={manualRules.length} goReview={() => setActiveStage(3)} />}
        </div>
      </div>
    </main>
  );
}
