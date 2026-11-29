import { ERROR_MESSAGES, type ErrorCode } from '../../shared/ipc-contract.ts';

export const stages = [
  { id: 'import', label: '添加材料', note: '导入案件文件', heading: '从案件材料开始',
    title: '导入案件材料', description: '在本机创建只读副本，原件保持不变。',
    detail: '材料仅在本机处理，不会上传互联网。',
    empty: '将材料放入安全工作区', hint: '尚未读取任何案件文件。', action: '选择文件',
    prerequisite: '请先创建或打开工作区', available: false },
  { id: 'recognize', label: '自动解析', note: '本机离线解析', heading: '解析与敏感信息识别',
    title: '解析与识别', description: 'PDF 默认使用本地离线 PaddleOCR 解析。',
    detail: '仅处理已导入的内部副本，识别建议需复核确认。',
    empty: '等待导入材料', hint: '没有可供解析的材料。', action: '开始解析',
    prerequisite: '须先导入并解析材料', available: false },
  { id: 'review', label: '复核结果', note: '逐项确认替换', heading: '复核脱敏结果',
    title: '律师复核', description: '核对识别建议，逐项确认替换或保留原文。',
    detail: '律师保留最终决定权。',
    empty: '等待识别结果', hint: '暂无待复核内容。', action: '确认复核',
    prerequisite: '须先完成解析与识别', available: false },
  { id: 'publish', label: '导出材料', note: '受控发布成果', heading: '导出已确认材料',
    title: '受控发布给 Agent', description: '安全检查通过后，仅导出已确认的脱敏材料。',
    detail: '原始材料与映射表保留在本机内部区。',
    empty: '等待律师复核', hint: '没有可发布版本。', action: '发布材料',
    prerequisite: '须先完成复核并通过安全检查', available: true },
  { id: 'restore', label: '产物复敏', note: '还原真实信息', heading: '在本机还原 Agent 产物',
    title: '产物复敏', description: '选择产物对应的脱敏项目，用该案已确认的代称还原正文。',
    detail: '含真实信息的结果仅供律师在本机使用。',
    empty: '等待本案的 Agent 产物', hint: '可粘贴正文，或批量选择文件和文件夹。', action: '本机还原真实信息',
    prerequisite: '选择已有已确认代称的项目', available: true },
] as const;

export const recoveryHash = '#publish/recover';

export function stageFromHash(hash: string): (typeof stages)[number] {
  const route = hash === recoveryHash ? '#publish' : hash;
  return stages.find((stage) => `#${stage.id}` === route) ?? stages[0];
}

export function networkSignal(value: unknown): 'online' | 'offline' | 'unknown' {
  return value === true ? 'online' : value === false ? 'offline' : 'unknown';
}

export function safeError(input: unknown): { code: ErrorCode; title: string; message: string; advice: string } {
  const code: ErrorCode = typeof input === 'string' && Object.hasOwn(ERROR_MESSAGES, input)
    ? input as ErrorCode : 'INTERNAL_ERROR';
  const title = code === 'TIMEOUT' ? '检查已超时' : code === 'TRANSPORT_ERROR' ? '应用连接暂不可用' : '操作未能完成';
  const advice = code === 'TIMEOUT' ? '本次检查已结束，可重试。没有执行任何材料处理。'
    : code === 'TRANSPORT_ERROR' ? '请重试；若仍无法连接，请重新打开应用。无需连接互联网。'
      : '可重试当前操作；若问题持续，请记录错误编号并重新打开应用。';
  return { code, title, message: ERROR_MESSAGES[code], advice };
}

// A display label must depend only on the source ID: OCR-only subsets and a
// later full-case preview can never re-number a material already shown.
export function materialLabel(documentId: string): string {
  const displayId = documentId.length > 24
    ? `${documentId.slice(0, 8)}…${documentId.slice(-8)}` : documentId;
  return `材料 ${displayId}`;
}
