// The synthetic case the P06 findings list is exercised on, written down once.
//
// Two properties matter here, and both are why this is a module rather than a
// literal buried in a fixture.
//
// **It has to carry all three risk levels at once.**  The engine's own case
// corpus happens to produce `verified` rows plus the demoted card, and the
// `unplaced-name` probe produces the abstention; a workbench is only interesting
// when both kinds of "awaiting confirmation" are on the same list as rows that
// are settled, because that is the list a filter is tempted to shorten.  So the
// occurrences below are chosen for what they make visible: an identifier that
// anchors a name, a name spoken for by two identifiers, a name no identifier
// speaks for, and a card whose check character fails.
//
// **Both languages have to read the same bytes.**  The Python harness resolves
// these documents into the receipt, and the browser fixture renders the receipt
// that Python produced, so neither side may paraphrase the case.  The checked-in
// `findings-case-receipt.json` is the frozen output, and a test re-resolves this
// list and fails if the engine's answer moved.
export const findingsDocuments = [
  { documentId: 'd1', text: '被告人张三，身份证号 110101198503050039。' },
  { documentId: 'd2', text: '被害人张三，身份证号为 110101199003070011。' },
  { documentId: 'd3', text: '另有证人张三到庭陈述。' },
  { documentId: 'd4', text: '涉案卡号为 6222 0202 0000 0000，开户行为某支行。' },
];

// Display labels for the file axis.  The resolution receipt carries ids only -
// P05 never learned a filename - so the workbench is handed the labels
// separately and falls back to the id when it has none.
export const findingsDocumentNames = {
  d1: '合成·起诉意见书.txt',
  d2: '合成·询问笔录.txt',
  d3: '合成·证人名单.txt',
  d4: '合成·银行流水.txt',
};
