"""Selectable desensitization categories and the lawyer's policy (`sensitive-policy-v2`).

The catalogue is data, not logic.  It is the single source of truth that the
TypeScript contract and the checked-in `contracts/sensitive/category-catalog-v1.json`
are both compared against, so the renderer can never offer a category the
engine would silently ignore.

Two failure modes are deliberate:

* an unknown category id is refused instead of dropped, because silently
  ignoring a typo would leave a category the lawyer believes is covered;
* a category that has no rule yet (`implemented` false) is refused instead of
  accepted, because accepting it would return a clean scan for text that was
  never examined (product principle 4.2, fail closed).

An empty selection is refused for the same reason: a task that redacts nothing
is not a completed review.
"""
import sys
sys.dont_write_bytecode = True

POLICY_VERSION = 'sensitive-policy-v2'
# T05.3 bumps both versions, and the reason is the same one T05.2 gave for
# bumping the rule set rather than reinterpreting it quietly:
#
#   * the *policy* contract is "which categories a lawyer may select".  It went
#     from six to twelve, so a stored `sensitive-policy-v1` document means
#     something different now - `{'enabled': ['name']}` used to be a refusal and
#     is now a valid request, and a v1 receipt's `disabled` list no longer names
#     every category.  Reading it under the same expectations would be wrong.
#   * the *rule set* changed again: two evidence properties were added, and six
#     new categories with their own variants appeared.
RULE_SET_VERSION = 'sensitive-rules-v5'
SUPPORTED_RULE_SET_VERSIONS = ('sensitive-rules-v4', RULE_SET_VERSION)

_POLICY_KEYS = frozenset(('policyVersion', 'enabled'))

# Ordered by `priority`: lower wins when two categories claim the same span.
# Priority is structural, not a score: an all-digit 18-character run is a
# resident ID, a social credit code, or a bare account number depending on
# which characters are letters, so the more specific shape goes first.
#
# T05.3 makes the whole catalogue selectable.  The `implemented` flag stays,
# because a future category must be declarable before its rule lands and
# selecting it must then be a named refusal - but `sensitive/__init__.py` now
# asserts that the flag and the rule registry agree, so "declared implementable
# but no rule" cannot reach a lawyer.
CATEGORIES = (
    {'id': 'id_card', 'label': '身份证号', 'implemented': True, 'priority': 10,
     'tokenLabel': '身份证', 'description': '居民身份证号码：18 位（末位可为 X）或 15 位旧证号，校验行政区划码、出生日期与 ISO 7064 MOD 11-2 校验位'},
    {'id': 'credit_code', 'label': '统一社会信用代码', 'implemented': True, 'priority': 20,
     'tokenLabel': '信用代码', 'description': '18 位统一社会信用代码（GB 32100-2015 字符集），校验 MOD 31-2 校验位'},
    {'id': 'bank_card', 'label': '银行卡号', 'implemented': True, 'priority': 30,
     'tokenLabel': '银行卡', 'description': '银行卡号：15–19 位，可含每 4 位一个空格或连字符，校验 Luhn 校验位'},
    {'id': 'plate', 'label': '车牌号', 'implemented': True, 'priority': 40,
     'tokenLabel': '车牌', 'description': '车牌号码：普通、新能源与使领馆号牌，校验省份字与号牌字母表'},
    {'id': 'phone', 'label': '电话', 'implemented': True, 'priority': 50,
     'tokenLabel': '电话', 'description': '电话号码：手机号（含 +86）与固定电话（含区号和分机），校验区号结构与本地号长度'},
    {'id': 'email', 'label': '电子邮箱', 'implemented': True, 'priority': 60,
     'tokenLabel': '邮箱', 'description': '电子邮件地址，校验本地部分、域名与顶级域结构'},
    {'id': 'name', 'label': '姓名', 'implemented': True, 'priority': 70,
     'tokenLabel': '姓名', 'description': '自然人姓名：姓氏词表＋称谓标签＋非姓名用字边界；无称谓的姓氏开头词组不报告，已写「某」的姓名不重复脱敏'},
    {'id': 'organization', 'label': '企业名称', 'implemented': True, 'priority': 80,
     'tokenLabel': '企业', 'description': '企业与社会组织名称：须有字号与组织形式后缀（公司、事务所、合伙企业、协会等）；无字号的国家机关名称不在本类'},
    {'id': 'court', 'label': '法院名称', 'implemented': True, 'priority': 90,
     'tokenLabel': '法院', 'description': '人民法院与专门法院名称：须有法院后缀与层级、行政区划或专门化限定语'},
    {'id': 'case_number', 'label': '案号', 'implemented': True, 'priority': 100,
     'tokenLabel': '案号', 'description': '法院案号：（年度）＋法院代字＋案件类型代字＋编号＋号，校验年份窗口与案件类型代字表'},
    {'id': 'address', 'label': '地址', 'implemented': True, 'priority': 110,
     'tokenLabel': '地址', 'description': '住所地、经常居住地等地址：须两级以上行政区划，或一级行政区划加道路／村组／门牌，或道路加门牌'},
    {'id': 'account', 'label': '银行账户', 'implemented': True, 'priority': 120,
     'tokenLabel': '账户', 'description': '银行账户及其他支付账号：8–32 位数字（可分组），须有账号类标签；补上裸数字串且非 Luhn 时银行卡类别丢弃的那一档'},
)

INDICES = {entry['id']: index for index, entry in enumerate(CATEGORIES)}
BY_ID = {entry['id']: entry for entry in CATEGORIES}
IMPLEMENTED_IDS = tuple(entry['id'] for entry in CATEGORIES if entry['implemented'])


class CategoryError(Exception):
    """A policy that cannot be honoured.  Every code is a named refusal."""

    CODES = ('SENSITIVE_POLICY_INVALID', 'SENSITIVE_CATEGORY_UNKNOWN',
             'SENSITIVE_CATEGORY_NOT_IMPLEMENTED', 'SENSITIVE_POLICY_EMPTY')

    def __init__(self, code='SENSITIVE_POLICY_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_POLICY_INVALID'
        super().__init__(self.code)


def category_ids():
    """IDs in catalogue order (the order the engine scans in)."""
    return tuple(entry['id'] for entry in CATEGORIES)


def catalog():
    """JSON-safe catalogue for the TypeScript contract cross-check."""
    return {'schemaVersion': 1, 'policyVersion': POLICY_VERSION, 'ruleSetVersion': RULE_SET_VERSION,
            'categories': tuple({'id': entry['id'], 'label': entry['label'],
                                 'tokenLabel': entry['tokenLabel'], 'priority': entry['priority'],
                                 'implemented': entry['implemented'],
                                 'description': entry['description']} for entry in CATEGORIES)}


def resolve_policy(raw, entries=CATEGORIES):
    """Return the resolved policy or raise `CategoryError`.

    Unknown keys, unknown IDs, duplicated IDs, not-yet-implemented IDs and an
    empty selection are all refusals.  The resolved `enabled` list is always in
    catalogue order so the engine output cannot depend on the UI's click order.

    ``entries`` is the catalogue to resolve against.  Production always uses the
    module catalogue; the parameter exists because the fail-closed refusal for a
    **declared but unimplemented** category must stay testable at a time when
    every declared category happens to be implemented.  Without it, T05.3 would
    have had to delete the rule it inherited from T05.1 - and the rule is what
    stops a lawyer from getting a clean-looking result for a category nobody
    scanned.
    """
    by_id = {entry['id']: entry for entry in entries}
    order = {entry['id']: index for index, entry in enumerate(entries)}
    if type(raw) is not dict or any(key not in _POLICY_KEYS for key in raw):
        raise CategoryError()
    if 'policyVersion' in raw and raw['policyVersion'] != POLICY_VERSION:
        raise CategoryError()
    enabled = raw.get('enabled')
    if type(enabled) not in (list, tuple) or not enabled:
        raise CategoryError('SENSITIVE_POLICY_EMPTY' if type(enabled) in (list, tuple) else None)
    requested = []
    for value in enabled:
        if type(value) is not str:
            raise CategoryError()
        entry = by_id.get(value)
        if entry is None:
            raise CategoryError('SENSITIVE_CATEGORY_UNKNOWN')
        if not entry['implemented']:
            raise CategoryError('SENSITIVE_CATEGORY_NOT_IMPLEMENTED')
        if value in requested:
            raise CategoryError()
        requested.append(value)
    implemented = tuple(entry['id'] for entry in entries if entry['implemented'])
    return {'policyVersion': POLICY_VERSION, 'ruleSetVersion': RULE_SET_VERSION,
            'enabled': tuple(sorted(requested, key=order.__getitem__)),
            'disabled': tuple(cid for cid in implemented if cid not in requested)}


def scan_priority(category_id):
    entry = BY_ID.get(category_id)
    if entry is None:
        raise CategoryError('SENSITIVE_CATEGORY_UNKNOWN')
    return entry['priority']


def token_label(category_id):
    entry = BY_ID.get(category_id)
    if entry is None:
        raise CategoryError('SENSITIVE_CATEGORY_UNKNOWN')
    return entry['tokenLabel']
