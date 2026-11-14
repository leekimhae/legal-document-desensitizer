"""Context rules: what the words immediately before a candidate say about it.

Three verdicts, and the precedence between them is the whole point:

``confirmed``
    the candidate is introduced by a label belonging to its own category
    (`身份证号`, `联系电话`, `被告人`, `账号`, ...).  The label corroborates the
    finding; it never substitutes for the number's own evidence.
``vetoed``
    the candidate is introduced by a label that says it is *not* this category:
    a record descriptor such as `编号`/`序号`, or a label belonging to a
    **shape-similar** category.  The second case is what fixes T05.1's "same
    digits, possibly the wrong category" limitation from the text side.
``none``
    no label, or a label that says nothing either way.

Two properties of this module are deliberate, and T05.3 changed the second one.

**A verdict is only consulted for a candidate whose own evidence is
incomplete.**  The scanner owns that decision: context is weaker evidence than a
check character, so a label must never override a number that verified itself.  A
verified resident ID preceded by `编号` is still a resident ID.

**A foreign label only vetoes within its own shape group.**  T05.2 compared each
category against *every* other category's labels, which was survivable with six
numeric categories.  With twelve it is not: `原告 13800138000` would be vetoed by
the name label `原告` if a court or a company happened to be named nearby, and
`被告人张三，13800138000` would lose a real phone number.  The veto is therefore
narrowed to categories that can produce the *same shape* - a digit run can be a
resident ID, a credit code, a card number, an account, a case number or a
telephone number, so a label naming one of those really does say "not the
other".  A court label says nothing about whether an 18-digit run is a resident
ID, so it is not consulted.

T05.3 also inverts the role of the label for the two open-set categories.  For
`name` and `account` the label in front is a **definitional condition** rather
than weak evidence: `张三` is a name only where the text introduces it as one,
because every surname character is also an ordinary word.  Those modules
therefore consult this vocabulary themselves and drop the candidate before the
scanner sees it, which is why the scanner's veto counter never moves for them -
there is no candidate to veto.

The window is deliberately narrow - the label token immediately before the
candidate, not the surrounding sentence.  A wider window would let a word like
`电话` elsewhere in the sentence "confirm" an unrelated number, which is worse
than no context rule at all.
"""
import sys
sys.dont_write_bytecode = True

# Separators end a label.  A label never spans punctuation, so `，号牌 湘A12345`
# yields `号牌` rather than the whole preceding clause.
SEPARATORS = ' \t\u3000\r\n:：,，、;；.。!！?？(（)）[【]】"“”\'‘’/|'
LABEL_CHARS = 14

# The words a legal document actually puts in front of each category.
PII_LABELS = {
    'id_card': ('身份证', '身份号码', '公民身份', '证件号'),
    'credit_code': ('统一社会信用代码', '社会信用代码', '信用代码'),
    'bank_card': ('银行卡', '信用卡', '借记卡', '卡号'),
    'plate': ('车牌', '号牌', '牌照'),
    'phone': ('电话', '手机', '座机', '固话', '传真', '联系方式', '手机号'),
    'email': ('邮箱', '邮件', '电邮', 'email'),
    # 称谓。自然人姓名没有形态可依，这些称谓就是它的定义性字段（见模块文档）。
    'name': ('姓名', '被告人', '被告', '原告', '上诉人', '被上诉人', '申请人', '被申请人',
             '申请执行人', '被执行人', '证人', '被害人', '受害人', '自诉人', '第三人',
             '当事人', '委托诉讼代理人', '诉讼代理人', '代理人', '辩护人', '律师',
             '审判长', '审判员', '书记员', '人民陪审员', '法定代表人', '法定代理人',
             '负责人', '监护人', '继承人', '委托人', '受托人', '担保人', '保证人',
             '采购方', '供货方',
             '股东', '董事', '监事', '经理', '甲方', '乙方', '丙方', '出租人', '承租人',
             '买受人', '出卖人', '借款人', '出借人', '债权人', '债务人', '投保人',
             '被保险人', '受益人', '立遗嘱人', '遗赠人', '受遗赠人', '经办人',
             '授权代表', '联系人', '自然人', '公民', '居民'),
    'organization': ('公司名称', '企业名称', '单位名称', '用人单位', '申请执行人',
                     '被执行人', '案外人', '第三人', '债权人', '债务人', '担保人',
                     '抵押人', '出质人', '承包方', '发包方', '甲方', '乙方', '公司', '企业'),
    'court': ('审理法院', '受诉法院', '管辖法院', '执行法院', '一审法院', '二审法院', '再审法院'),
    # 案号、企业、法院、地址的形态本身就是证据，标签只用于确认识别结果。
    'case_number': ('案号', '立案号'),
    'address': ('住址', '地址', '住所地', '户籍地', '经常居住地', '住所', '现住址',
                '送达地址', '联系地址', '注册地址', '经营地址', '所在地'),
    # 账号类标签。这是账户类别的定义性字段，与姓名同理（见 account.py）。
    # 刻意不含「卡号」：那属于银行卡类别，且会让账户规则抢走银行卡的候选。
    'account': ('账号', '帐号', '账户', '帐户', '银行账号', '银行帐号', '对公账号', '对公账户',
                '开户账号', '开户帐号', '收款账号', '收款账户', '付款账号', '付款账户',
                '结算账号', '结算账户', '资金账户', '基本户', '一般户', '专用户'),
}
# A record descriptor: these introduce an internal identifier, never personal
# data of any category.
NON_PII_LABELS = ('编号', '序号', '档案号', '页码', '版本', '金额', '单价',
                  '数量', '规格', '批次', '流水号', '统计', '合计', '总计')
# Categories whose candidates can be confused with each other because they share
# a shape.  Only a same-group label is evidence of a wrong classification.
SHAPE_GROUPS = (
    ('id_card', 'credit_code', 'bank_card', 'account', 'case_number', 'phone'),
    ('name', 'organization', 'court', 'address'),
)
_FOREIGN_LABELS = {
    category_id: tuple(token for other in group if other != category_id
                       for token in PII_LABELS.get(other, ()))
    for group in SHAPE_GROUPS for category_id in group
}


def label_before(text, start, limit=LABEL_CHARS):
    """The label token immediately preceding `start`, separators skipped.

    Only the last `limit` characters of that token are returned: the closest
    words are the ones that describe the candidate.
    """
    index = start
    while index > 0 and text[index - 1] in SEPARATORS:
        index -= 1
    begin = index
    while begin > 0 and text[begin - 1] not in SEPARATORS and index - begin < limit:
        begin -= 1
    return text[begin:index]


def verdict(text, start, category_id):
    """`confirmed`, `vetoed` or `none` for a candidate at `start`."""
    label = label_before(text, start).lower()
    if not label:
        return 'none'
    if any(token in label for token in PII_LABELS.get(category_id, ())):
        return 'confirmed'
    if any(token in label for token in NON_PII_LABELS):
        return 'vetoed'
    if any(token in label for token in _FOREIGN_LABELS.get(category_id, ())):
        return 'vetoed'
    return 'none'
