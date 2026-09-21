import { ERROR_MESSAGES, type ErrorCode } from '../../shared/ipc-contract.ts';

export const stages = [
  { id: 'import', label: '导入材料', note: '添加待处理的案件文件', heading: '从案件材料开始',
    title: '导入案件材料', description: '建立一份仅在本机处理的安全工作副本，再进入脱敏流程。',
    detail: '材料仅在本机处理，不会上传互联网。导入时创建只读副本，并保存 SHA-256 来源记录。',
    empty: '将材料放入安全工作区', hint: '尚未读取任何案件文件。', action: '选择文件',
    prerequisite: '请先创建或打开工作区', available: false },
  { id: 'recognize', label: '解析与识别', note: '本地解析与受控重试', heading: '查看解析状态与重试',
    title: '解析与识别', description: '查看路由原因、引擎尝试与历史；MinerU 仅开放合成材料验收。',
    detail: '仅处理已安全导入的内部副本。识别建议不等于最终脱敏决定。',
    empty: '等待导入材料', hint: '没有可供解析的材料，尚未执行识别。', action: '开始解析',
    prerequisite: '须先导入材料；敏感信息识别尚未开放', available: false },
  { id: 'review', label: '律师复核', note: '只读：写入暂不可用', heading: '每一处替换，由你确认',
    title: '律师复核', description: '核对识别建议与上下文，逐项确认替换结果。',
    detail: '律师保留最终决定权。未经确认的材料不能进入发布区。本步当前只读：决定与批量的写入入口不可用，原因见面板说明。',
    empty: '等待识别结果', hint: '暂无待复核内容，尚未产生替换结果。', action: '确认复核',
    prerequisite: '须先完成解析与识别；决定写入暂不可用：重新分组的绑定规则尚未实施', available: false },
  { id: 'publish', label: '发布给 Agent', note: '仅发布脱敏后的材料', heading: '只交付已确认的材料',
    title: '受控发布给 Agent', description: '在安全检查通过后，仅发布经律师确认的脱敏材料。',
    detail: '原始材料与映射表保留在内部区，Agent 不得读取。切换到本页不会执行发布。',
    empty: '等待律师复核', hint: '没有可发布版本，尚未向 Agent 提供任何材料。', action: '发布材料',
    prerequisite: '须先完成律师复核及安全检查；发布能力尚未开放', available: false },
] as const;

export function stageFromHash(hash: string): (typeof stages)[number] {
  return stages.find((stage) => `#${stage.id}` === hash) ?? stages[0];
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
