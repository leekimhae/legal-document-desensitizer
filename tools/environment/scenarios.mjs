// T09.2 offline and permission scenarios: what has to be *present* before a
// reading about a hostile environment means anything.
//
// The five names below are quoted from the T09.2 row of the task book and the
// runner checks them against that row rather than trusting this file.  The
// ordering is the task book's ordering, so a reader can diff the two lists.
//
// Every scenario carries two different kinds of probe, and the difference is the
// point of the board:
//
//   condition  - measures the hostile condition itself.  A behaviour reading
//                taken without one is unfalsifiable: "the app works without a
//                network" is satisfied by a test whose network was already up,
//                "long paths work" by a path that was only 80 characters, and
//                "no half-written file survived a full disk" by a disk that was
//                never full.  So a condition probe is a *negative* reading in
//                most cases: the plain OS call must fail, or the counter must
//                move, before the product's success is worth anything.
//
//   behaviour  - measures the product on that subject with the condition in
//                force.
//
// `method` says how the condition was realized, and it is not decoration:
//   real      - the operating system produced it (a real lock, a real refusal,
//               a real 700-character path, a real socket denial).
//   injected  - this machine cannot produce it without privileges or without
//               risking other data (a full disk), so the failure is raised
//               inside the measured process at the narrowest seam available,
//               carrying the real OS error code, and the artifact says so.
// A reader has to be able to tell those two apart, so every injected probe also
// names `injectedCode`, and the runner refuses an injected probe that does not.
//
// `expects` is written before the run and compared against what was measured.
// The comparison is not a formality: it is the only thing that makes "the
// declaration still describes the run" a checkable statement, and it is what the
// mutation runner aims at when it changes a threshold here.

/** The five names, quoted from the T09.2 acceptance cell. Checked by the runner. */
export const SCENARIO_NAMES = ['断网', '普通用户权限', '中文长路径', '磁盘不足', '杀毒拦截'];

/** The comparison operators the runner understands.  A closed vocabulary: a new
 *  one has to be added here deliberately, because an operator nobody implemented
 *  would silently pass every probe that used it. */
export const COMPARATORS = ['equals', 'atLeast', 'atMost', 'oneOf', 'isTrue', 'setEquals'];

export const PROBES = [
  // ---------------------------------------------------------------- 断网 ---
  {
    id: 'offline-ambient-network-is-reachable',
    scenario: '断网',
    kind: 'condition',
    method: 'real',
    subject: '本机当前会话的对外网络（读数，不是被测量对象）',
    // The value of this probe is that it can *fail* on a machine that happens to
    // be offline.  That matters in both directions: on an already-offline machine
    // the two probes below would be vacuous, and this reading is how the artifact
    // says which of the two situations a reader is looking at.
    expects: [{ key: 'nameResolutionSucceeded', comparator: 'isTrue' }, { key: 'tcpConnectSucceeded', comparator: 'isTrue' },
      { key: 'tcpConnectAttempts', comparator: 'atLeast', value: 1 }],
  },
  {
    id: 'offline-python-engine-completes-with-sockets-denied',
    scenario: '断网',
    kind: 'behaviour',
    method: 'real',
    subject: 'python-core 敏感引擎（scan／audit）在 socket 被拒的子进程里',
    expects: [
      { key: 'workCompleted', comparator: 'isTrue' },
      { key: 'connectionAttemptsDuringWork', comparator: 'equals', value: 0 },
      { key: 'connectionAttemptsAfterControl', comparator: 'equals', value: 1 },
      { key: 'controlAttemptWasRefused', comparator: 'isTrue' },
      { key: 'guardCountedTheControlAttempt', comparator: 'isTrue' },
    ],
  },
  {
    id: 'offline-node-workspace-completes-with-sockets-denied',
    scenario: '断网',
    kind: 'behaviour',
    method: 'real',
    subject: 'desktop/electron 路径代理与原子写（真实 PathBroker.exe）在 socket 被拒的子进程里',
    expects: [
      { key: 'workCompleted', comparator: 'isTrue' },
      { key: 'connectionAttemptsDuringWork', comparator: 'equals', value: 0 },
      { key: 'connectionAttemptsAfterControl', comparator: 'equals', value: 1 },
      { key: 'controlAttemptWasRefused', comparator: 'isTrue' },
      { key: 'guardCountedTheControlAttempt', comparator: 'isTrue' },
    ],
  },

  // ------------------------------------------------------- 普通用户权限 ---
  {
    id: 'permission-token-holds-no-administrator-rights',
    scenario: '普通用户权限',
    kind: 'condition',
    method: 'real',
    subject: '本验收台自身的进程令牌（读数）',
    // Two independent readings, because either one alone can lie.  An integrity
    // level below High is what "not elevated" means, and it is read from the
    // token's own SID (`S-1-16-8192` medium, `S-1-16-4096` low) rather than from
    // a localised label: `whoami` prints this machine's Chinese console text as
    // mojibake, and a check that matched on wording would be reading the code
    // page.  The refused write is the behavioural half - a token can carry a
    // group without the process being able to use it.
    //
    // The machine's account *is* an administrator; the process is filtered
    // (Administrators listed as deny-only), which is the ordinary UAC state and
    // the honest description of this reading.
    expects: [
      { key: 'integritySid', comparator: 'oneOf', value: ['S-1-16-4096', 'S-1-16-8192'] },
      { key: 'writeToProgramFilesRefused', comparator: 'isTrue' },
    ],
  },
  {
    id: 'permission-workspace-is-built-and-acl-granted-without-elevation',
    scenario: '普通用户权限',
    kind: 'behaviour',
    method: 'real',
    subject: 'desktop/electron/workspace/layout.ts 与 PathBroker 的 mkdir／write／acl',
    // The workspace root is *chosen by the user* in this product
    // (`workspace-controller.ts` takes it from a dialog), so there is no
    // "the app puts its data under the profile" claim to measure.  What can be
    // measured is the pair that actually matters: the shipped layout and the
    // ACL path work with an ordinary token, and a machine-wide location is
    // refused with a permission error rather than accepted or crashed into.
    expects: [
      { key: 'workspaceCreated', comparator: 'isTrue' },
      { key: 'fixedLayoutDirectoryCount', comparator: 'equals', value: 6 },
      { key: 'aclGrantedAndRevoked', comparator: 'isTrue' },
      { key: 'scratchUnderUserProfile', comparator: 'isTrue' },
      { key: 'machineWideLocationRefused', comparator: 'isTrue' },
      { key: 'machineWideRefusalCode', comparator: 'oneOf', value: ['EPERM', 'EACCES'] },
    ],
  },
  {
    id: 'permission-denying-ace-is-a-real-condition',
    scenario: '普通用户权限',
    kind: 'condition',
    method: 'real',
    subject: '被 icacls 显式拒绝写入的目录（真实 ACL）',
    expects: [
      { key: 'denyAceApplied', comparator: 'isTrue' },
      { key: 'plainWriteRefused', comparator: 'isTrue' },
      { key: 'refusalCode', comparator: 'oneOf', value: ['EACCES', 'EPERM'] },
    ],
  },
  {
    id: 'permission-denied-write-is-named-and-leaves-nothing',
    scenario: '普通用户权限',
    kind: 'behaviour',
    method: 'real',
    subject: 'atomic-file.ts 在被拒绝写入的目录里',
    expects: [
      { key: 'threwNamedOsError', comparator: 'isTrue' },
      { key: 'temporaryFilesLeftBehind', comparator: 'equals', value: 0 },
      { key: 'targetCreated', comparator: 'equals', value: false },
    ],
  },

  // ------------------------------------------------------- 中文长路径 ---
  {
    id: 'longpath-condition-exceeds-the-legacy-limit',
    scenario: '中文长路径',
    kind: 'condition',
    method: 'real',
    subject: '本次构造的绝对路径与操作系统的长路径开关',
    expects: [
      { key: 'pathLength', comparator: 'atLeast', value: 261 },
      { key: 'componentsWithChinese', comparator: 'equals', value: 'all' },
      { key: 'componentCount', comparator: 'atLeast', value: 4 },
    ],
  },
  {
    id: 'longpath-broker-operations-complete-at-that-path',
    scenario: '中文长路径',
    kind: 'behaviour',
    method: 'real',
    subject: 'PathBroker 在超长中文路径上的 mkdir／write／read／hash／move／删除',
    expects: [
      { key: 'nestedDirectoriesCreated', comparator: 'isTrue' },
      { key: 'hashMatchesFilesystemHash', comparator: 'isTrue' },
      { key: 'identityRoundTripped', comparator: 'isTrue' },
      { key: 'atomicCreateAndReplaceSucceeded', comparator: 'isTrue' },
      { key: 'removeSucceeded', comparator: 'isTrue' },
    ],
  },
  {
    id: 'longpath-acl-and-tree-walk-hold-at-that-path',
    scenario: '中文长路径',
    kind: 'behaviour',
    method: 'real',
    subject: 'PathBroker 的 ACL 授予与整树校验（.NET 目录枚举）在超长中文路径上',
    expects: [
      { key: 'aclGrantSucceeded', comparator: 'isTrue' },
      { key: 'aclRevokeSucceeded', comparator: 'isTrue' },
      { key: 'treeValidationSucceeded', comparator: 'isTrue' },
    ],
  },
  {
    id: 'longpath-boundaries-are-refused-by-name',
    scenario: '中文长路径',
    kind: 'behaviour',
    method: 'real',
    subject: 'PathBroker.Validate 的长度与成员名边界',
    expects: [
      { key: 'overLengthRefused', comparator: 'oneOf', value: ['PATH_INVALID'] },
      { key: 'trailingDotRefused', comparator: 'oneOf', value: ['PATH_INVALID'] },
      { key: 'deviceNameRefused', comparator: 'oneOf', value: ['PATH_INVALID'] },
      { key: 'parentTraversalRefused', comparator: 'oneOf', value: ['PATH_INVALID'] },
    ],
  },

  // ------------------------------------------------------- 磁盘不足 ---
  {
    id: 'disk-full-volume-reading',
    scenario: '磁盘不足',
    kind: 'condition',
    method: 'real',
    subject: '本机暂存卷的可用字节（读数）',
    expects: [{ key: 'freeBytes', comparator: 'atLeast', value: 1 }],
  },
  {
    id: 'disk-full-atomic-replace-names-failure-and-keeps-the-old-bytes',
    scenario: '磁盘不足',
    kind: 'behaviour',
    method: 'injected',
    injectedCode: 'ENOSPC',
    subject: 'atomic-file.ts 的 replace 分支在写盘报 ENOSPC 时',
    expects: [
      { key: 'errorCode', comparator: 'equals', value: 'ENOSPC' },
      { key: 'targetBytesUnchanged', comparator: 'isTrue' },
      { key: 'temporaryFilesLeftBehind', comparator: 'equals', value: 0 },
      { key: 'directoryEntriesUnchanged', comparator: 'isTrue' },
    ],
  },
  {
    id: 'disk-full-atomic-create-leaves-no-target',
    scenario: '磁盘不足',
    kind: 'behaviour',
    method: 'injected',
    injectedCode: 'ENOSPC',
    subject: 'atomic-file.ts 的 create 分支在写盘报 ENOSPC 时',
    expects: [
      { key: 'errorCode', comparator: 'equals', value: 'ENOSPC' },
      { key: 'targetCreated', comparator: 'equals', value: false },
      { key: 'temporaryFilesLeftBehind', comparator: 'equals', value: 0 },
    ],
  },
  {
    id: 'disk-full-audit-append-is-named-and-writes-no-partial-line',
    scenario: '磁盘不足',
    kind: 'behaviour',
    method: 'injected',
    injectedCode: 'ENOSPC',
    subject: 'python-core 隐私审计日志的 append 在写盘报 ENOSPC 时',
    expects: [
      { key: 'errorCode', comparator: 'equals', value: 'SENSITIVE_AUDIT_WRITE_FAILED' },
      { key: 'completeLinesAfterFailure', comparator: 'equals', value: 0 },
      { key: 'bytesAfterFailure', comparator: 'equals', value: 0 },
    ],
  },
  {
    id: 'disk-full-audit-append-control-succeeds-without-the-injection',
    scenario: '磁盘不足',
    kind: 'condition',
    method: 'real',
    subject: '同一条 append 在没有注入时的读数（对照）',
    expects: [
      { key: 'appendedLines', comparator: 'equals', value: 1 },
      { key: 'completeLinesOnDisk', comparator: 'equals', value: 1 },
    ],
  },

  // ------------------------------------------------------- 杀毒拦截 ---
  {
    id: 'antivirus-exclusive-handle-is-real',
    scenario: '杀毒拦截',
    kind: 'condition',
    method: 'real',
    subject: '另一个进程以 FileShare.None 持有的真实文件句柄',
    expects: [
      { key: 'holderAcquiredHandle', comparator: 'isTrue' },
      { key: 'plainOpenRefusedWhileHeld', comparator: 'isTrue' },
      { key: 'refusalCode', comparator: 'oneOf', value: ['EBUSY', 'EPERM', 'EACCES'] },
      { key: 'plainOpenSucceededAfterRelease', comparator: 'isTrue' },
    ],
  },
  {
    id: 'antivirus-broker-names-the-contention',
    scenario: '杀毒拦截',
    kind: 'behaviour',
    method: 'real',
    subject: 'PathBroker 在文件被独占持有时（读与摘要）',
    expects: [
      { key: 'inspectCode', comparator: 'oneOf', value: ['PATH_BUSY'] },
      { key: 'hashCode', comparator: 'oneOf', value: ['PATH_BUSY'] },
    ],
  },
  {
    id: 'antivirus-atomic-replace-retries-and-recovers-after-release',
    scenario: '杀毒拦截',
    kind: 'behaviour',
    method: 'real',
    subject: 'atomic-file.ts 的 replace 重试循环与被独占持有的目标文件',
    expects: [
      { key: 'threwWhileHeld', comparator: 'isTrue' },
      { key: 'thrownCode', comparator: 'oneOf', value: ['EPERM', 'EACCES', 'EBUSY'] },
      { key: 'renameAttempts', comparator: 'atLeast', value: 6 },
      { key: 'targetBytesUnchangedAfterFailedAttempts', comparator: 'isTrue' },
      { key: 'temporaryFilesLeftBehind', comparator: 'equals', value: 0 },
      { key: 'sameWriteSucceededAfterRelease', comparator: 'isTrue' },
    ],
  },
  {
    id: 'antivirus-readonly-attribute-is-cleared-before-deletion',
    scenario: '杀毒拦截',
    kind: 'behaviour',
    method: 'real',
    subject: 'PathBroker 的删除路径与被杀毒软件置为只读的文件',
    expects: [
      { key: 'readonlyAttributeSet', comparator: 'isTrue' },
      { key: 'removalSucceeded', comparator: 'isTrue' },
      { key: 'entryGone', comparator: 'isTrue' },
    ],
  },
];

/** Limits a reader has to know before reading the green as more than it is. */
export const LIMITATIONS = [
  '本机无法在不申请管理员权限、不侵占其他卷数据的前提下制造真实的 ENOSPC：'
    + '磁盘不足一项由被测进程内、最窄接缝上的故障注入实现，注入值使用真实的 ENOSPC（errno 28），'
    + '并由 artifacts 逐条记录 method=injected 与 injectedCode。真实满盘复现需要专用暂存卷或虚拟机。',
  '断网一项不依赖本机是否联网：条件读数先记录本机当前**可以**对外连通，'
    + '再在子进程内拒绝对外 socket 并计数，因此绿的含义是「在被拒绝的网络下完成」，'
    + '不是「本机恰好没网」。这不是物理断网（拔网线／断网卡）的替代品。',
  '普通用户权限一项在**本机唯一交互账户的非提升进程**下测得（令牌完整性级别为中等，'
    + 'Administrators 组为仅用于拒绝），这是 UAC 下的常态，也是「无管理员权限」的真实形态；'
    + '没有第二个标准用户账户可登录，故这不是「另一名标准用户」的读数。'
    + '另外，本产品的**工作区位置由用户选择**（`workspace-controller.ts` 由对话框取得根目录），'
    + '不存在「应用固定写在用户目录下」这一可测主张，故本项测的是权限本身而不是落点，'
    + '并另行测量「机器级位置被拒绝且错误有名」。',
  '中文长路径一项的路径由本板块构造，长度超过 260；但本机注册表 LongPathsEnabled=1，'
    + '因此「普通 Win32 调用会失败」这一对照在本机不成立，本项判据落在产品自己的'
    + '前缀化与身份校验（PATH_CHANGED／PATH_INVALID／PATH_LIMIT）上，而不是落在操作系统阈值上。',
  '杀毒拦截一项用另一个进程以 FileShare.None 持有的真实句柄与只读属性代表杀毒软件的两种行为，'
    + '不是与某个真实杀毒产品的联调；被独占持有时的读数取自真实的 ERROR_SHARING_VIOLATION。',
  '本板块只测量与取证，不改动产品代码。若读数与产品原则（失败即关闭、原件不可变）冲突，'
    + '本板块登记为限制并把复现命令交给后续任务，不在本任务内改产品。',
];
