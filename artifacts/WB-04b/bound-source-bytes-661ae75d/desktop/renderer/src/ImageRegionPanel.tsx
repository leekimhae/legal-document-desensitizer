import { useEffect, useMemo, useRef, useState } from 'react';
import './region.css';
import type { FinalRegionPlan } from '../../shared/final-region-contract.ts';
import type { RegionManifest } from '../../shared/region-render-contract.ts';
import { sensitiveCategoryCatalog } from '../../shared/sensitive-contract.ts';
import {
  regionBoxRect, regionCoveragePermille, sensitiveRegionMessages, sensitiveRegionPreviewSchema,
  SENSITIVE_REGION_FILL, type SensitiveRegionCode, type SensitiveRegionMaterial,
  type SensitiveRegionPage, type SensitiveRegionPreview,
} from '../../shared/region-contract.ts';

// ---------------------------------------------------------------------------
// T06.5 - the image-region review, as the lawyer's screen.
//
// The screen exists to answer the question the text panes cannot: *the words for
// these values are gone from the draft - is the picture gone with them, and
// exactly where?*  Everything below follows from how that is answered.
//
//   * The screen is drawn from a preview it was **handed**, and it validates that
//     preview before drawing anything.  It cannot build one: building one means
//     decoding a PNG and painting rectangles over the pixels, and this process has
//     no decoder.  So the strongest claim available here is the one that matters
//     anyway - that the document being shown satisfies the contract - and a
//     document that does not is refused whole, by name, rather than rendered
//     partially.  A half-drawn region review would be a picture of a page with
//     some of its boxes missing, which is the failure this board exists to make
//     visible.
//   * The overlay rectangles are computed from the coordinates with
//     `regionBoxRect`, never by scaling a copy of the picture.  The same formula
//     runs in the engine and in the acceptance, so what the lawyer sees on top of
//     the page is the rectangle the engine measured and not a second opinion
//     about where it probably is.
//   * The text has two coordinate systems and the screen keeps them apart.  The
//     engine's `ocrStart`/`ocrEnd` index the *material's* text - a two-page
//     document's second page begins at an offset no block could explain - while
//     the block's own `textStart` says where that block begins in the same text.
//     The highlight inside a block is therefore `ocrStart - textStart`, and both
//     pairs of numbers are printed, so "偏移 11–29" on the button and the marked
//     run in the paragraph can be checked against each other.  Slicing the block
//     with the material's offsets directly - which is what this panel did before
//     the coordinate bridge existed - marks a run that is not the value at all,
//     and does it while looking entirely plausible.
//   * The four pixel counts are shown, not summarised.  "该页有 2 个遮框，改变了
//     1320 个像素，其中 1320 个是填充色，框外 0 个像素被改动" is the sentence this
//     screen exists to make checkable; "已脱敏" is the sentence it exists to
//     replace.  The pixel digests are shown beside them, so "the picture moved" is
//     a comparison rather than a claim.
//   * Nothing here decides anything.  It is a *reader*: the lawyer looks, and the
//     decision about a row is T06.3 and the bulk act is T06.4.  The footer says so
//     rather than leaving a missing button to be guessed at.
//
// What this panel deliberately does not have is the original page.  The document
// carries the fingerprint of the picture the boxes were planned against, not the
// picture itself, so the overlay is drawn on the page the engine *produced* - the
// one whose pixels it measured - and the block text beside it carries the offsets
// and the values.  The comparison the lawyer makes is therefore "the black
// rectangle is where the highlighted value was", which is the comparison the
// coordinates were kept for.
const categoryLabels: Record<string, string> = Object.fromEntries(
  sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.label]));
const riskShort: Record<string, string> = {
  'pending-decision': '待确认', unverified: '未验证', verified: '已验证',
};
const refusalCodes = new Set<string>(Object.keys(sensitiveRegionMessages));
function codeOf(error: unknown): SensitiveRegionCode {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'string' && refusalCodes.has(code)
    ? code as SensitiveRegionCode : 'SENSITIVE_REGION_INPUT_INVALID';
}
const permilleToPercent = (permille: number) => `${permille / 10}%`;

// A block's text with the ranges the occurrences cover marked.  The marks are cut
// out of the string rather than rendered beside it, so the pane's own text is the
// recognised text the offsets were measured in.
//
// The numbers a mark carries are the two coordinate systems, and they are kept
// apart on purpose.  `ocrStart`/`ocrEnd` index the *material's* text - they are
// what the engine measured and what the offset button beside the block prints -
// and they are not offsets into this paragraph.  The position inside the
// paragraph is the block's own, obtained by subtracting the `textStart` the block
// declares; that subtraction is the whole reason the block carries it, and it is
// the contract, not this function, that guarantees the range lands inside.
function blockRuns(text: string,
  spans: readonly { rowId: string; start: number; end: number; ocrStart: number; ocrEnd: number }[],
  selected: string | null): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (const span of [...spans].sort((left, right) => left.start - right.start)) {
    if (span.start < cursor || span.end > text.length) continue;
    if (span.start > cursor) nodes.push(text.slice(cursor, span.start));
    nodes.push(<mark key={span.rowId} data-row-id={span.rowId}
      data-block-start={span.start} data-block-end={span.end}
      data-ocr-start={span.ocrStart} data-ocr-end={span.ocrEnd}
      data-selected={selected === span.rowId ? 'true' : 'false'}>
      {text.slice(span.start, span.end)}
    </mark>);
    cursor = span.end;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function PageOverlay({ page, selected }: { page: SensitiveRegionPage; selected: string | null }) {
  return (
    <div className="region-overlay" data-overlay-page={page.page}
      style={{ aspectRatio: `${page.width} / ${page.height}` }}>
      {page.output
        ? <img className="region-picture" data-page-picture={page.page}
          src={`data:image/png;base64,${page.output.image}`} width={page.width} height={page.height}
          alt={`第 ${page.page} 页的脱敏输出（${page.width}×${page.height}）`} />
        : <p className="region-withheld" data-page-withheld={page.page}>
          第 {page.page} 页没有输出图片：{sensitiveRegionMessages.SENSITIVE_REGION_AGENT_UNPUBLISHABLE}
        </p>}
      {page.boxes.map((box, index) => {
        const rect = regionBoxRect(box.bbox, page.width, page.height);
        const named = box.rowIds.includes(selected ?? '');
        return (
          <span key={`${box.blockId}-${index}`} className="region-box" data-box-page={page.page}
            data-box-block={box.blockId} data-box-row-ids={box.rowIds.join(' ')}
            data-box-selected={named ? 'true' : 'false'} data-box-bbox={box.bbox.join(',')}
            style={{ left: permilleToPercent(rect.leftPermille), top: permilleToPercent(rect.topPermille),
              width: permilleToPercent(rect.widthPermille), height: permilleToPercent(rect.heightPermille) }}
            title={`${box.blockId} ${JSON.stringify(box.bbox)} 覆盖 ${box.rowIds.length} 处`} />
        );
      })}
    </div>
  );
}

/** The case channel supplies only a verified safe PNG. No original-page URL or
 * filesystem path is accepted by this view. */
export function VerifiedSafePage({ page, output, image }: {
  page: FinalRegionPlan['materials'][number]['pages'][number];
  output: RegionManifest['pages'][number] | null;
  image: string;
}): React.JSX.Element {
  return <section className="region-page" data-verified-safe-page={page.page}>
    <h4>{`安全衍生页 ${page.page} · ${page.width}×${page.height}`}</h4>
    <div className="region-overlay" style={{ aspectRatio: `${page.width} / ${page.height}` }}>
      <img className="region-picture" data-safe-picture={page.page}
        src={`data:image/png;base64,${image}`} width={page.width} height={page.height}
        alt={`第 ${page.page} 页已核验的安全衍生图片`} />
      {page.boxes.map((box) => {
        const rect = regionBoxRect(box.bbox, page.width, page.height);
        return <span key={box.blockId} className="region-box"
          data-safe-box={box.blockId} data-box-bbox={box.bbox.join(',')}
          style={{ left: permilleToPercent(rect.leftPermille),
            top: permilleToPercent(rect.topPermille),
            width: permilleToPercent(rect.widthPermille),
            height: permilleToPercent(rect.heightPermille) }}
          title={`${box.blockId} · 行 ${box.rowIds.join('、')} · 人工规则 ${box.ruleIds.join('、')}`} />;
      })}
    </div>
    {output ? <p data-safe-pixels>{`遮框 ${output.boxCount} 个 · 框内 ${output.boxPixelCount} 像素 · `
      + `实际改变 ${output.changedPixelCount} 像素 · 填充色 ${output.filledPixelCount} 像素 · `
      + `框外变化 ${output.outsideChangedPixelCount} 像素`}</p>
      : <p>重启后按当前清单与来源重新核验此页。</p>}
    {output ? <p>{`图片摘要 ${output.sha256.slice(0, 16)}…`}</p> : null}
  </section>;
}

function PageColumn({ material, page, selected, onSelect }: {
  material: SensitiveRegionMaterial; page: SensitiveRegionPage; selected: string | null;
  onSelect: (rowId: string) => void;
}) {
  const output = page.output;
  const moved = output ? output.inputPixelSha256 !== output.outputPixelSha256 : false;
  // The occurrences as they sit in *this block*: the engine's offsets are in the
  // material's text, and the block's declared `textStart` is what turns them into
  // positions inside the paragraph below.  Both pairs travel with the mark, so the
  // reader can see that the number on the offset button and the highlight are the
  // same span of the same text and not two independent claims.
  const spansOf = (blockId: string, textStart: number) => page.occurrences
    .filter((occurrence) => occurrence.blockId === blockId)
    .map((occurrence) => ({ rowId: occurrence.rowId,
      start: occurrence.ocrStart - textStart, end: occurrence.ocrEnd - textStart,
      ocrStart: occurrence.ocrStart, ocrEnd: occurrence.ocrEnd }));
  return (
    <section className="region-page" data-region-page={page.page} data-page-material={material.documentId}>
      <header className="region-page-head">
        <h3>第 {page.page} 页 · {page.width}×{page.height} · {page.channels === 4 ? 'RGBA' : 'RGB'}</h3>
        <p className="region-page-facts" data-page-facts={page.page}>
          {`识别区块 ${page.blocks.length} 个 · 命中 ${page.occurrences.length} 处 · 遮框 ${page.boxes.length} 个`}
          {output ? ` · 图片指纹 ${page.imageSha256.slice(0, 12)}…` : ''}
        </p>
      </header>
      <PageOverlay page={page} selected={selected} />
      <div className="region-outs" data-page-output={page.page} data-page-moved={moved ? 'true' : 'false'}>
        {output === null ? (
          <p className="region-refusal" role="status" data-page-refusal={page.refusalCode}>
            {`${page.refusalCode}：${sensitiveRegionMessages.SENSITIVE_REGION_AGENT_UNPUBLISHABLE}`}
          </p>
        ) : (
          <>
            <p className="region-verdict" data-page-verdict={moved ? 'pixels-changed' : 'pixels-same'}>
              {moved
                ? `图片真的改了：框内 ${output.changedPixelCount} 个像素变了，框外 ${output.outsideChangedPixelCount} 个`
                : `图片没有改：这一页没有遮框，逐字节原样返回（未重新编码）`}
            </p>
            <dl className="region-measures" data-page-measures={page.page}>
              <div><dt>遮框</dt><dd data-measure="boxCount">{output.boxCount}</dd></div>
              <div><dt>框内像素</dt><dd data-measure="boxPixelCount">{output.boxPixelCount}</dd></div>
              <div><dt>被改动</dt><dd data-measure="changedPixelCount">{output.changedPixelCount}</dd></div>
              <div><dt>已成填充色</dt><dd data-measure="filledPixelCount">{output.filledPixelCount}</dd></div>
              <div><dt>框外被改动</dt><dd data-measure="outsideChangedPixelCount">{output.outsideChangedPixelCount}</dd></div>
              <div><dt>重新编码</dt><dd data-measure="reencoded">{output.reencoded ? '是' : '否'}</dd></div>
              <div><dt>输出字节</dt><dd data-measure="bytes">{output.bytes}</dd></div>
            </dl>
            <p className="region-digests" data-page-digests={page.page}>
              {`像素摘要 ${output.inputPixelSha256.slice(0, 12)}… → ${output.outputPixelSha256.slice(0, 12)}…`
                + `（${moved ? '不同' : '相同'}）· 文件摘要 ${page.imageSha256.slice(0, 12)}… → `
                + `${output.outputSha256.slice(0, 12)}…（文件摘要只作记录，判据是像素）`}
            </p>
          </>
        )}
      </div>
      <div className="region-blocks">
        {page.blocks.map((block) => (
          <article key={block.blockId} className="region-block" data-block-page={page.page}
            data-block-id={block.blockId} data-block-bbox={block.bbox.join(',')}
            data-block-text-start={block.textStart} data-block-covered={block.rowIds.length}>
            <h4>
              <span className="region-block-id">{block.blockId}</span>
              <span className="region-block-bbox">{`[${block.bbox.join(', ')}]`}</span>
              <span className="region-block-span" data-block-span={block.blockId}>
                {`材料文本 [${block.textStart}, ${block.textStart + block.text.length})`}
              </span>
              <span className="region-block-covered">
                {block.rowIds.length ? `被 ${block.rowIds.length} 处命中覆盖` : '未被命中'}
              </span>
            </h4>
            <p className="region-text" data-block-text={block.blockId}>
              {blockRuns(block.text, spansOf(block.blockId, block.textStart), selected)}
            </p>
            <ul className="region-offsets" data-block-offsets={block.blockId}>
              {page.occurrences.filter((occurrence) => occurrence.blockId === block.blockId)
                .map((occurrence) => (
                  <li key={occurrence.rowId}>
                    <button type="button" data-offset-row={occurrence.rowId}
                      data-offset-ocr={`${occurrence.ocrStart}-${occurrence.ocrEnd}`}
                      data-offset-bbox={occurrence.bbox.join(',')}
                      data-offset-placed={occurrence.placed ? 'true' : 'false'}
                      aria-pressed={selected === occurrence.rowId}
                      onClick={() => onSelect(occurrence.rowId)}>
                      {`${categoryLabels[occurrence.categoryId] ?? occurrence.categoryId}`
                        + ` · 偏移 ${occurrence.ocrStart}–${occurrence.ocrEnd}`}
                      <span className="region-offset-text">{occurrence.text}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

export function ImageRegionPanel({ preview, documentLabels, disabled }: {
  preview: unknown; documentLabels?: Record<string, string>; disabled?: boolean;
}): React.JSX.Element {
  const [selected, setSelected] = useState<string | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const refusal = useRef<HTMLParagraphElement>(null);

  // A document this layer cannot vouch for produces no screen at all - never a
  // partial one.  The failure is named with the layer's own vocabulary, so the
  // lawyer reads one kind of message whichever side refused.
  const built = useMemo(() => {
    const parsed = sensitiveRegionPreviewSchema.safeParse(preview);
    return parsed.success
      ? { document: parsed.data as SensitiveRegionPreview, code: null as SensitiveRegionCode | null }
      : { document: null, code: 'SENSITIVE_REGION_INPUT_INVALID' as SensitiveRegionCode };
  }, [preview]);
  const document: SensitiveRegionPreview | null = built.document;
  // A refusal always has a name.  When the document parsed there is none to show,
  // and when it did not the name is the layer's own - so the screen never renders
  // a refusal that cannot say what it refused.
  const code: SensitiveRegionCode = built.code ?? 'SENSITIVE_REGION_INPUT_INVALID';
  useEffect(() => { if (!document) refusal.current?.focus(); }, [document]);

  const shownId = useMemo(() => {
    if (!document) return null;
    if (chosenId && document.materials.some((entry) => entry.documentId === chosenId)) return chosenId;
    return document.materials[0]?.documentId ?? null;
  }, [document, chosenId]);
  const shown: SensitiveRegionMaterial | null =
    document?.materials.find((entry) => entry.documentId === shownId) ?? null;
  const coverage = document ? regionCoveragePermille(document.materials) : 0;

  if (!document) {
    return (
      <div className="region-panel" data-region-panel="refused">
        <p className="region-refusal" role="alert" tabIndex={-1} ref={refusal} data-region-refusal={code}>
          {`${code}：${sensitiveRegionMessages[code]}`}
        </p>
      </div>
    );
  }

  const totals = document.stats;
  return (
    <div className="region-panel" data-region-panel="preview"
      data-region-version={document.regionVersion} data-region-publishable={document.publishable ? 'true' : 'false'}
      data-region-fill={document.fill.join(',')} data-region-coverage={coverage}
      data-region-digest={document.regionDigest}>
      <header className="region-head">
        <h2>图片区域复核</h2>
        <p className="region-summary" data-region-summary>
          {`${document.materials.length} 份材料 · ${totals.pageCount} 页 · ${totals.blockCount} 个识别区块 · `
            + `${totals.occurrenceCount} 处命中 · ${totals.boxCount} 个遮框 · `
            + `计划遮盖 ${totals.plannedBoxPixelCount} 个像素，实际改动 ${totals.changedPixelCount} 个`}
        </p>
        <p className="region-legend" data-region-legend>
          {`遮框填充色 rgba(${SENSITIVE_REGION_FILL.join(', ')})，alpha ${SENSITIVE_REGION_FILL[3]}：`
            + `值是从文件里消失的，不是被半透明盖住的。整份材料被遮盖 ${coverage / 10}%。`}
        </p>
        {document.publishable ? null : (
          <p className="region-refusal" role="status" data-region-blocking={document.blockingRowIds.length}>
            {`本案仍有 ${document.blockingRowIds.length} 处未定论（${document.blockingRowIds.join('、')}），`
              + '因此坐标与遮框照常给出、逐页拒绝输出图片——一张已干净的图片旁边的草稿仍然带着原值，'
              + '比少一张图片更难被发现。'}
          </p>
        )}
      </header>
      <nav className="region-documents" aria-label="材料">
        {document.materials.map((material) => (
          <button key={material.documentId} type="button" data-region-document={material.documentId}
            aria-pressed={material.documentId === shownId} disabled={disabled}
            onClick={() => setChosenId(material.documentId)}>
            {documentLabels?.[material.documentId] ?? material.documentId}
            <span className="region-document-facts">
              {`${material.pages.length} 页 · `
                + `${material.pages.reduce((total, page) => total + page.boxes.length, 0)} 个遮框`}
            </span>
          </button>
        ))}
      </nav>
      {shown
        ? shown.pages.map((page) => (
          <PageColumn key={page.page} material={shown} page={page} selected={selected} onSelect={setSelected} />
        ))
        : null}
      <footer className="region-footer">
        <p>这一层只读：是否保留某一处、换成什么代称，属于逐条决定与批量复核，本面板不代为处置。</p>
        <p>
          坐标指向的是识别文本中的偏移与识别区块的矩形；原文图片不随本文件下发，只带指纹，
          因此遮框画在引擎产出的那一页上——对照它旁边高亮的值，就能看出矩形是否落在值原本的位置。
        </p>
      </footer>
    </div>
  );
}
