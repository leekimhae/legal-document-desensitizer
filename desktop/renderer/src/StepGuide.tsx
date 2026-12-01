import type { stages } from './shell-model.ts';

type StageId = typeof stages[number]['id'];

const guides = {
  import: {
    title: '01 添加材料',
    basic: ['创建工作区，或打开已有案件（直接选项目文件夹或发布目录即可）。', '点「选择文件」，选中要处理的材料。', '核对文件清单，再进入「自动解析」。'],
    advanced: ['新建工作区时，发布父目录下会按本地时间创建文件夹，例如 2026-11-29_23-06。', '一批材料在同一目录时，可以点「选择文件夹」。', '有文件未导入时，展开「查看未导入原因」逐项检查。']
  },
  recognize: {
    title: '02 自动解析',
    basic: ['点「解析全部待处理」，等材料解析完成。', '读取类别与识别状态，勾选要查找的信息。', '改过类别就先保存，再点「运行识别」。', '看到识别结果后，进入「复核结果」。'],
    advanced: ['解析失败时，可点「重试失败项」。', '暂时跳过失败材料，可点「移除全部失败项」，稍后可恢复显示。']
  },
  review: {
    title: '03 复核结果',
    basic: ['如有提示，先点「生成替换建议」。', '逐份对照原文与脱敏稿，检查高亮处。', '可逐项选择替换或保留原文；有例外时，先单独处理例外。', '其余待处理且有替换建议的项目若均合适，可点「全部采用建议替换」，无需先逐条处理。', '核对完成后，点「确认脱敏结果」。'],
    advanced: ['点「手动补充脱敏」，可同时添加姓名、企业名称和身份证号等不同类别。用顿号、逗号、分号或换行隔开，也可在左栏逐次划词并点「＋ 加入待添加」。', '核对待添加清单中每个词的预选类别，可逐条调整，也可统一设置。批量添加后，各词按各自类别分配代称，全案生效。', '企业全称和简称指向同一家时，可用「合并同名实体」统一代称。']
  },
  publish: {
    title: '04 导出材料',
    basic: ['核对导出检查和文件清单。', '填写复核人标识，点「导出已确认材料」。', '点「一键复制发布目录」，将路径粘贴到 Agent 中作为工作空间。'],
    advanced: ['导出检查列出阻断项时，按提示返回相应步骤处理，再刷新检查。', '展开「高级发布与审计工具」，可以签署当前版本、授权读取或查看审计记录。']
  },
  restore: {
    title: '05 产物复敏',
    basic: ['在本机项目列表中，选中产物对应的案件代号。', '切到「导入文件」，点「选择多个文件（可多选）」或「选择产物文件夹」；也可在「粘贴文本」直接还原。', '选择输出格式，默认「Word 文档（.docx）」；也可保留文本 / Markdown 原方式。', '批量复敏只需选一次私有输出目录，再逐份核对复敏报告。粘贴结果可复制，或按所选格式另存。'],
    advanced: ['每批最多 64 份，支持 Markdown、TXT 和 DOCX。Word 输出支持标题、段落、常见加粗、列表和可编辑表格，TXT 保留普通段落；复杂版式、图片、页眉页脚、文本框等不保留，请核对后使用。原方式仍将 Word 正文和表格另存为 Markdown。复敏结果含真实信息，请保存在所有案件发布目录之外的私有目录。', '出现匹配提醒时，先核对案件代号。选错可跳过并换项目。歧义或未匹配的代称会保留原样。', '需解锁时，点「前往步骤 04 恢复内部映射」。旧格式项目可点「打开本案迁移工具」创建新版副本。']
  }
} satisfies Record<StageId, { title: string; basic: string[]; advanced: string[] }>;

export function StepGuide({ stage, compact }: { stage: StageId; compact?: boolean }) {
  const guide = guides[stage];
  const content = <>
    <p className="step-guide-title" data-guide-title>{guide.title}</p>
    <section><h3>基础步骤</h3><ol>{guide.basic.map(line => <li key={line}>{line}</li>)}</ol></section>
    <section><h3>高级操作</h3><ul>{guide.advanced.map(line => <li key={line}>{line}</li>)}</ul></section>
  </>;
  return <aside className="step-guide" data-step-guide data-stage={stage} aria-label="步骤操作指南">
    {compact ? <details><summary data-guide-toggle>步骤操作指南</summary>{content}</details>
      : <><h2>步骤操作指南</h2>{content}</>}
  </aside>;
}
