"""Recognise Chinese personal names in role fields and in narrative prose.

Role fields admit uncommon given names. Without a role we require evidence from
both the given name and the surrounding text. Surname plus 某 or 某某 has its
own distinctive legal-document form.
"""
import re
import sys
sys.dont_write_bytecode = True

from .. import context
from ._claim import claim
from ._evidence import evidence
from ._lexicon import COMPOUND_SURNAMES, NAME_GIVEN_MAX, NAME_MIN_CHARS, NAME_NON_NAME_CHARS, SURNAMES

CATEGORY = 'name'
VARIANTS = (('name-role', 880),)
_CONFIDENCE = dict(VARIANTS)
# Clues below are combined by find; shape alone does not decide a person.
PATTERNS = ()
LABEL_SKIP_MAX = 3

# Given-name evidence for unlabelled prose only. Names after an explicit role
# keep the existing open vocabulary. Put compounds first to keep 欧阳 together.
_GIVEN = ('一二三四五子小晓大文章文学德志国建军伟强勇刚华明亮辉光磊雷海涛鹏飞宇航'
          '博俊杰豪超峰锋凯瑞安宁平远宏斌彬健立新春秋冬阳洋浩然泽铭睿琪清心怡'
          '丽莉娜敏静晶欣馨婷芳芬萍英红霞燕艳娟玲琳玉兰梅秀珍慧倩妍莹雪蕾丹佳'
          '晨辰旭曦玮薇婧颖捷荣庆振林松柏云逸帆楠翔皓昊耀扬卓政宗毅信诚')
_SURNAME = '|'.join(sorted(COMPOUND_SURNAMES)) + '|[' + ''.join(sorted(SURNAMES)) + ']'
_CANDIDATE = re.compile('(?=(?P<surname>' + _SURNAME + ')(?P<given>某某?|[' + _GIVEN + ']{1,2}))')
_PERSON_PREFIXES = ('与', '向', '和', '及', '由', '对', '称', '据', '帮助', '通知', '联系',
                    '委托', '起诉', '传唤', '指控', '赔偿', '支付给', '采访')
_PERSON_PREDICATES = ('赴', '在', '曾', '被', '已', '向', '出差', '出庭',
                      '职场', '表示', '认为', '指出', '辩称', '提出', '起诉', '申请', '主张',
                      '到庭', '签字', '签署', '涉嫌', '承认', '拒绝', '说', '称', '分别', '等人')
_FIELD_NON_NAMES = frozenset('法律 规定 公司 企业 期间 实施 责任 北京 天津 杭州 上海 重庆 广州 深圳 '
                             '单位 行为 公安 居民 公民 国有'.split())
_NON_NAMES = _FIELD_NON_NAMES | frozenset(
    '平安 长安 延安 江南 华南 华北 山东 山西 云南 海南 河南 河北 湖南 四川 江苏 东北 东南 '
    '南方 东方 国立 马路 高明 安宁 安全 国民 明天 未来 光明 春秋 高新 海洋 文明 单一 '
    '桂林 安庆 金华 玉林 信阳 长春 南宁 贵阳 洛阳'.split())


def _masked_end(text, start):
    end = start + (2 if text.startswith('某某', start) else 1)
    if text.startswith(('某', '公司', '企业', '单位', '机构', '建筑', '科技', '银行',
                        '中心', '项目', '部门', '地区', '地方', '事务所'), end):
        return None
    if text[start - 1] in '向于从经' and text.startswith(('年', '月', '日', '时', '地', '处', '事'), end):
        return None
    return end


def _is_name_char(char):
    # Strong-role fields may contain Extension A/B+ given-name ideographs.
    # The unlabelled prose regex deliberately keeps its closed given-name list.
    return ('\u3400' <= char <= '\u4dbf' or '\u4e00' <= char <= '\u9fff'
            or '\U00020000' <= char <= '\U0002ee5f' or '\U00030000' <= char <= '\U000323af')


def _span(text, start):
    """``(start, end)`` of the name following a label, or None if there is none."""
    index = start
    skipped = 0
    while index < len(text) and text[index] in context.SEPARATORS:
        index += 1
        skipped += 1
        if skipped > LABEL_SKIP_MAX:
            return None
    surname = 0
    for length in (2, 1):
        table = COMPOUND_SURNAMES if length == 2 else SURNAMES
        if text[index:index + length] in table:
            surname = length
            break
    if not surname:
        return None
    cursor = index + surname
    if cursor >= len(text) or not _is_name_char(text[cursor]):
        return None
    if text[cursor] == '某':
        end = _masked_end(text, cursor)
        return (index, end) if end is not None else None
    if text[index:index + 2] in _FIELD_NON_NAMES:
        return None
    if text[cursor] in NAME_NON_NAME_CHARS:
        return None
    taken = 0
    while taken < NAME_GIVEN_MAX and cursor + taken < len(text):
        # The comparison phrase follows the name. Do not consume its first
        # character as a third name character; names such as 任不群 stay valid.
        if text.startswith(('不是同一人', '不是同一个人', '被', '赴', '职场'), cursor + taken):
            break
        char = text[cursor + taken]
        if not _is_name_char(char) or char in NAME_NON_NAME_CHARS:
            break
        taken += 1
    end = cursor + taken
    return (index, end) if end - index >= NAME_MIN_CHARS else None


def _postfix_spans(text):
    """Keep the deployed exact role suffix without mining partial Han runs."""
    for opening, closing in (('（', '）'), ('(', ')')):
        for role in ('采购方代表', '供货方代表'):
            label = opening + role + closing
            cursor = 0
            while True:
                end = text.find(label, cursor)
                if end < 0:
                    break
                cursor = end + len(label)
                start = end
                while start > 0 and _is_name_char(text[start - 1]):
                    start -= 1
                if start > 0 and text[start - 1] not in context.SEPARATORS:
                    continue
                if start < end and _span(text, start) == (start, end):
                    yield start, end


def _narrative_spans(text):
    for match in _CANDIDATE.finditer(text):
        start = match.start()
        given = match.start('given')
        masked = text[given] == '某'
        if not masked or match.group('surname') in ('向', '于', '从', '经', '查', '方', '对'):
            if start and _is_name_char(text[start - 1]) and not text.endswith(_PERSON_PREFIXES, 0, start):
                continue
        if masked:
            end = _masked_end(text, given)
            if end is not None:
                yield start, end
            continue
        for end in range(match.end('given'), given, -1):
            if text[start:end] in _NON_NAMES:
                continue
            if (end == len(text) or not _is_name_char(text[end])
                    or text.startswith(_PERSON_PREDICATES, end)
                    or text.startswith(('和', '与', '及'), end) and _CANDIDATE.match(text, end + 1)):
                yield start, end
                break


def find(text):
    hits = []
    for label in context.PII_LABELS[CATEGORY]:
        index = 0
        while True:
            found = text.find(label, index)
            if found < 0:
                break
            index = found + len(label)
            span = _span(text, index)
            if span is not None:
                hits.append((span[0], span[1], 'name-role',
                             evidence(lexicon='valid', structure='valid')))
    for start, end in _postfix_spans(text):
        hits.append((start, end, 'name-role',
                     evidence(lexicon='valid', structure='valid')))
    for start, end in _narrative_spans(text):
        hits.append((start, end, 'name-role',
                     evidence(lexicon='valid', structure='valid')))
    return claim(hits)
