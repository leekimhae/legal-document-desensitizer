"""Shape folding: what the document looks like versus what the rules read (T05.6).

Every rule module in this package reads one string and reports offsets into it.
That is what makes the twelve categories comparable, and it is also the reason a
scanned exhibit defeats them: the *same* identity number is written `13800138000`
in a typed contract, `138 0013 8000` after a layout engine spaced the digits,
`138\n0013\n8000` when the column was narrow, `138OO13B000` when OCR read the
zeros as letters, and `１３８００１３８０００` when the font was full-width.  None
of those is a different number, and refusing to report four of them is a
disclosure, not caution.

T05.4 solved the mirror-image problem for *entity identity* by folding only font
differences and deliberately refusing to fold traditional characters, OCR
confusions and address abbreviations, because folding those is "merging entities
on the strength of a guess".  That refusal was correct where it applied - to
deciding whether two mentions are the same person - and it left this task open:
the same knowledge is quite sufficient for the much weaker claim "this run of
characters is the number `13800138000` written badly".  Guessing that two
*surnames* are one name invents an identity; folding `O` to `0` inside a run of
eleven digits invents nothing.

So the fold lives at the scanner, not in the rule modules, and it produces a
**projection** rather than a cleaned string:

``text``
    the folded string the rules are run over;
``origin``
    ``origin[i]`` is the index in the original text that produced ``text[i]``.
    Character folds are one-to-one, so they need no mapping at all; only a
    deleted separator shifts an index, and that is why ``origin`` exists.
``kinds``
    ``kinds[i]`` records which character fold produced ``text[i]``
    (``traditional`` or ``ocr``), so a finding can be told apart from the same
    bytes read straight off the page instead of being merely shorter than the
    original.
``gaps``
    the separators that were deleted, by folded position, so a match can be
    widened back over them.  A redaction that replaced `13800138000` but left
    the spaces of `138 0013 8000` behind would still leak nothing - but a
    receipt whose span did not cover its own finding would be wrong about the
    document, and `redacted_text` would leave those bytes untouched.

Two properties decide whether this is honest or merely convenient.

**A fold must never join two things the writer separated.**  A single space
between two runs of digits is a layout artefact (`138 0013 8000`); a *column* of
space is layout (`0755        12345678`), and so is a table cell delimiter
(`| 0755 | 12345678 |`).  The fold therefore removes at most **one** separator
character between two digits, so padding and cell borders end the run instead of
bridging it: `0755 12345678` folds (and is reported as the landline it is),
`0755        12345678` and `| 0755 | 12345678 |` do not.  A blank line ends a
run where a single newline does not, which is exactly the boundary between "one
paragraph wrapped narrow" and "two regions", so a value split across two OCR
regions is not silently sewn back together.

**A fold may only rewrite characters no category in this engine treats as
meaningful.**  The digit confusions are limited to `O/o`, `I/l/i`, `S/s` and
`Z/z` - the letters GB 32100 *excludes* from a unified social credit code and
that no structured category here admits as a value character.  `B`, `G`, `D`,
`Q` and `A` are equally common OCR errors and are deliberately **not** folded:
they are legal credit-code characters, so folding one would rewrite a code whose
check character then fails - turning a verified find into a demoted one and
losing evidence the document actually carried.  The same reasoning keeps
whitespace out of the fold between ideographs: a space between two Chinese
characters in a legal document is far more often a word boundary than a layout
artefact, and folding it would merge two names into one run.  `PDF 里「被告
人 张 三」这类汉字间空格因此仍不识别，登记为已知限制并交由 T06.6 的人工选词规则。`

Folding is opt-out for the acceptance only.  ``project(text, folds)`` takes the
set of folds to apply, so a board can run the same corpus with one fold disabled
and require *that* fold's cases to disappear - the attribution rule this
repository uses everywhere.  A caller that omits the argument gets every fold.
"""
import sys
sys.dont_write_bytecode = True

from bisect import bisect_right
import re

FOLDING_VERSION = 'sensitive-folding-v1'

# The fold kinds, in the order a finding reports them when more than one
# applied.  A line break is the strongest evidence that a value was laid out
# rather than written (`138\n0013`), then a single space, then a character that
# was replaced, then a traditional form - which is a different *writing* of the
# same character, not a damaged one.
FOLD_KINDS = ('space', 'newline', 'ocr', 'traditional')
FOLD_STATES = ('none',) + FOLD_KINDS
FOLD_PRIORITY = ('newline', 'space', 'ocr', 'traditional')
DEFAULT_FOLDS = ('space', 'newline', 'ocr', 'traditional')

# --------------------------------------------------------------------------
# 字符级折叠：一对一，长度不变，故偏移不需要映射
# --------------------------------------------------------------------------
# 繁体字。**只收录本引擎自己的词表用到的字**——姓氏表、组织形式后缀、法院层级词、
# 案由代字、地址层级词与上下文标签。名单小不是因为繁体字少，而是因为：
# 折叠只能帮助识别，而识别只发生在这些词表上；把整个繁简表搬进来，只会让
# 「折錯一个字」变成不可审查的规模。
TRADITIONAL_PAIRS = tuple(
    # 姓氏：只列两体不同的，同形的（如「林」「徐」「朱」）不进来。
    '張张 陳陈 劉刘 楊杨 黃黄 趙赵 吳吴 鄭郑 孫孙 馬马 羅罗 謝谢 韓韩 葉叶 許许 馮冯 鄒邹 '
    '鄧邓 鍾钟 範范 陸陆 譚谭 韋韦 賈贾 蕭萧 顧顾 龔龚 盧卢 萬万 歐欧 陽阳 陰阴 雲云 蘇苏 '
    '魯鲁 鳳凤 鮑鲍 費费 賀贺 湯汤 畢毕 鄔邬 樂乐 時时 齊齐 龐庞 紀纪 項项 藍蓝 閔闵 強强 '
    '婁娄 顏颜 駱骆 繆缪 應应 賁贲 單单 諸诸 鈕钮 榮荣 儲储 烏乌 車车 宮宫 寧宁 欒栾 歷历 '
    '龍龙 賴赖 藺蔺 喬乔 蒼苍 雙双 聞闻 黨党 貢贡 勞劳 酈郦 壽寿 邊边 郟郏 農农 溫温 別别 '
    '莊庄 閻阎 連连 習习 魚鱼 終终 滿满 國国 廣广 祿禄 闕阙 東东 師师 鞏巩 厙厍 聶聂 闞阚 '
    '簡简 饒饶 養养 須须 豐丰 關关 後后 荊荆 紅红 權权 蓋盖 區区 鄺邝 麥麦 帥帅 門门 貝贝 '
    '計计 談谈 懷怀 薊蓟 從从 '
    # 组织形式与机构后缀（ORG_SUFFIXES）
    '責责 業业 資资 經经 營营 獨独 個个 師师 務务 會会 稅税 專专 機机 構构 衛卫 預预 學学 '
    '檢检 驗验 實实 證证 處处 級级 職职 術术 訓训 團团 設设 兒儿 園园 醫医 報报 雜杂 誌志 '
    '電电 視视 訊讯 體体 聯联 進进 銀银 辦办 廠厂 賓宾 館馆 飯饭 場场 鐵铁 運运 輸输 識识 '
    '網网 軍军 層层 墾垦 礦矿 華华 縣县 鎮镇 鄉乡 組组 號号 棟栋 樓楼 鋪铺 鄰邻 貫贯 臺台 '
    '橋桥 灣湾 滬沪 贛赣 閩闽 晉晋 陝陕 粵粤 '
    # 程序与文书用语（本引擎标签、地址层级词与语料实际用字）
    '書书 離离 為为 於于 買买 賣卖 險险 統统 碼码 話话 郵邮 繫系 傳传 記记 帳账 賬账 戶户 '
    '編编 頁页 總总 檔档 規规 則则 條条 項项 補补 刪删 訂订 續续 費费 貴贵 價价 '
    '錢钱 長长 員员 負负 債债 額额 財财 審审 訴诉 '
    '訟讼 執执 轉转 監监 轄辖 罰罚 賠赔 協协 凍冻 結结 劃划 撥拨 銷销 駁驳 決决 '
    '約约 質质 擔担 繼继 遺遗 囑嘱 贈赠 與与 標标 '
    '斷断 當当 間间 讓让 夥伙 規规 迴回 現现 稱称 請请 無无 '
    '將将 該该 來来 陳陈'.split())
# 汉字形近字（OCR 混淆）。方向是「异体→本引擎词表用的正体」：识别发生在词表上，
# 所以只要能把 OCR 读错的那个字折回词表里的字就够了。收录判据是「该字对出现在
# 本引擎自己的词表或其紧邻上下文里」，不是「所有形近字」。
OCR_CJK_PAIRS = tuple('氏民 己已 巳已 末未 曰日 候侯'.split())
# 拉丁字母与数字的形近。**刻意只有四个目标数字**：GB 32100 的统一社会信用代码字母表
# 是 0123456789ABCDEFGHJKLMNPQRTUWXY，I、O、S、V、Z 被排除，正因为它们与数字形近。
# 折叠被排除的字母是安全的；折叠 B/G/D/Q/A（同为常见 OCR 错误，且是合法代码字符）
# 会把一条校验通过的代码改写成一个校验失败的候选。
OCR_DIGIT_PAIRS = tuple('O0 o0 I1 l1 i1 S5 s5 Z2 z2'.split())
# 全角与半角。扫描件与排版引擎把半角数字打成全角很常见；全角字符不能是别的东西，
# 所以这是「字体差异」而非猜测，与 OCR 形近字一并归入 ocr 一类。
FULLWIDTH_PAIRS = tuple(
    ['%s%s' % (chr(0xFF10 + index), str(index)) for index in range(10)]
    + ['%s%s' % (chr(0xFF21 + index), chr(0x41 + index)) for index in range(26)]
    + ['%s%s' % (chr(0xFF41 + index), chr(0x61 + index)) for index in range(26)])

SEPARATOR_CHARS = frozenset(' \u3000')
NEWLINE_UNITS = ('\r\n', '\n', '\r')
# 少于四个数字的串不折叠：本目录里最短的号码是七位本地号，四位数不可能是任何一类号码，
# 折叠它什么也换不来，却可能把两个无关的数字缝在一起。
MIN_RUN_DIGITS = 4
# 国家码前缀：折叠把「+86 138 0013 8000」读成「8613800138000」，若不管「+」，
# 已写出的国家码会留在明文里（少了「+」仍指向同一个号码段）。折叠不越过它。
LEAD_CHARS = frozenset('+')
_FIELD_LABEL = re.compile(r'([A-Za-z]+)[ \t]*[:：]')


def _pairs(entries):
    """One character per key.  A repeat that agrees is harmless (the literal
    groups characters by the vocabulary they serve, so `權`/`权` is listed under
    both the surname list and the legal-terms list); a repeat that disagrees, or
    a pair that maps a character to itself, is a table defect."""
    table = {}
    for entry in entries:
        if len(entry) != 2 or entry[0] == entry[1]:
            raise RuntimeError('SENSITIVE_FOLD_TABLE_INVALID')
        if table.setdefault(entry[0], entry[1]) != entry[1]:
            raise RuntimeError('SENSITIVE_FOLD_TABLE_INVALID')
    return table


TRADITIONAL_MAP = _pairs(TRADITIONAL_PAIRS)
OCR_CJK_MAP = _pairs(OCR_CJK_PAIRS)
OCR_DIGIT_MAP = _pairs(OCR_DIGIT_PAIRS)
FULLWIDTH_MAP = _pairs(FULLWIDTH_PAIRS)
# 一张字只能由一种折叠改写，否则「这次命中靠的是哪种折叠」就不再可归因。
if set(TRADITIONAL_MAP) & set(OCR_CJK_MAP) or set(TRADITIONAL_MAP) & set(FULLWIDTH_MAP):
    raise RuntimeError('SENSITIVE_FOLD_TABLE_INVALID')


class Projection(object):
    """A folded view of one document, plus the route back to the bytes."""

    __slots__ = ('text', 'origin', 'kinds', '_gap_positions', '_gaps')

    def __init__(self, text, origin, kinds, gaps):
        self.text = text
        self.origin = origin
        self.kinds = kinds
        self._gaps = gaps
        self._gap_positions = {kind: tuple(sorted(gap[0] for gap in gaps if gap[2] == kind))
                               for kind in FOLD_KINDS}

    def span(self, start, end):
        """``(originalStart, originalEnd, fold)`` for a match over the projection.

        A folded match that begins or ends on a digit maps back to the original
        characters that produced those digits, which is what puts the deleted
        separators *inside* the reported span; the fold kind is the
        highest-priority fold that span **contains**, in `FOLD_PRIORITY` order.
        """
        if not 0 <= start < end <= len(self.text):
            raise ValueError('SENSITIVE_FOLD_SPAN_INVALID')
        return self.origin[start], self.origin[end - 1] + 1, self.fold_of(start, end)

    def fold_of(self, start, end):
        """The highest-priority fold this span contains, `none` if it contains none.

        An observation about the span, **not** a claim that the fold was
        needed: the landline rule tolerates one separator of its own, so
        `0755 12345678` is still found with the space fold switched off and only
        its attribution changes.  Necessity is measured, not inferred - an
        acceptance re-runs the document with one fold disabled and requires that
        fold's findings to disappear (`folds` exists for exactly that).
        """
        for kind in FOLD_PRIORITY:
            if kind in ('newline', 'space'):
                positions = self._gap_positions[kind]
                index = bisect_right(positions, start)
                if index < len(positions) and positions[index] < end:
                    return kind
            elif kind in self.kinds[start:end]:
                return kind
        return 'none'

    def has_merged_runs(self):
        """Whether the fold joined anything, i.e. whether it deleted a separator.

        True means the document carries a run whose layout the rules never see,
        and therefore that a rule can lose a candidate it would have kept: the
        grouped bank card whose grouping was folded away is reported and the
        same digits without it are not (see `scan._unmade_runs`).  A projection
        that joined nothing needs no second pass, which is why the scanner asks.
        """
        return bool(self._gaps)


def _is_digit(char):
    """ASCII digits only: `'９'.isdigit()` is true, and a full-width nine is not a nine."""
    return '0' <= char <= '9'


def _char_fold(text, enabled):
    """Length-preserving fold: traditional forms and OCR confusions."""
    if not (enabled & {'traditional', 'ocr'}) or not text:
        return text, ('none',) * len(text)
    traditional = 'traditional' in enabled
    ocr = 'ocr' in enabled
    characters, kinds = [], []
    for char in text:
        kind = 'none'
        if traditional and char in TRADITIONAL_MAP:
            char, kind = TRADITIONAL_MAP[char], 'traditional'
        elif ocr and (char in OCR_CJK_MAP or char in FULLWIDTH_MAP):
            char, kind = (OCR_CJK_MAP.get(char) or FULLWIDTH_MAP[char]), 'ocr'
        characters.append(char)
        kinds.append(kind)
    return ''.join(characters), tuple(kinds)


def _run_fold(text, kinds, enabled):
    """Drop one separator between two digits and fold OCR digit confusions."""
    if not (enabled & {'space', 'newline', 'ocr'}) or not text:
        return text, tuple(range(len(text))), kinds, ()
    run_char = lambda char: _is_digit(char) or ('ocr' in enabled and char in OCR_DIGIT_MAP)
    characters, origin, out_kinds, gaps = [], [], [], []
    index, length = 0, len(text)

    def continues_after_gap(position):
        if position >= length or not run_char(text[position]):
            return False
        if _is_digit(text[position]):
            return True
        # A field label such as "ID:" starts a new field even though its "I"
        # resembles a digit. A wrapped fragment such as "OOO" may still be zeros.
        label = _FIELD_LABEL.match(text, position)
        return label is None or all(char in OCR_DIGIT_MAP for char in label[1])

    pending = None
    while index < length:
        if not run_char(text[index]):
            # 国家码前缀不属于数字串，但属于这个号码：折叠把它带进来（否则「+86」
            # 会留在明文里），所以要等看清后面是不是号码再决定怎么处置它。
            if text[index] in LEAD_CHARS and index + 1 < length and run_char(text[index + 1]):
                pending = index
                index += 1
                continue
            characters.append(text[index])
            origin.append(index)
            out_kinds.append(kinds[index])
            index += 1
            continue
        entries, cursor, digits = [], index, 0
        while cursor < length:
            char = text[cursor]
            if _is_digit(char):
                entries.append((char, cursor, 'none'))
                digits += 1
                cursor += 1
                continue
            if 'ocr' in enabled and char in OCR_DIGIT_MAP:
                entries.append((OCR_DIGIT_MAP[char], cursor, 'ocr'))
                digits += 1
                cursor += 1
                continue
            # 至多一个分隔符，且它后面必须紧跟数字串字符：两个空格是列排版，
            # 空行是另一个区域，`|` 是表格单元格——它们都必须终止这一次折叠。
            if 'newline' in enabled and cursor + 1 < length and text[cursor:cursor + 2] == '\r\n' \
                    and continues_after_gap(cursor + 2):
                entries.append((None, cursor, 'newline'))
                cursor += 2
                continue
            single = text[cursor:cursor + 1]
            if 'newline' in enabled and single in ('\n', '\r') and cursor + 1 < length \
                    and continues_after_gap(cursor + 1):
                entries.append((None, cursor, 'newline'))
                cursor += 1
                continue
            if 'space' in enabled and single in SEPARATOR_CHARS and cursor + 1 < length \
                    and continues_after_gap(cursor + 1):
                entries.append((None, cursor, 'space'))
                cursor += 1
                continue
            break
        if pending is not None:
            # 前缀始终跟着走：号码被接受时它属于这个号码，被拒绝时它属于原文。
            characters.append(text[pending])
            origin.append(pending)
            out_kinds.append(kinds[pending])
            pending = None
        if digits >= MIN_RUN_DIGITS:
            for char, position, kind in entries:
                if char is None:
                    gaps.append((len(characters), position, kind))
                else:
                    characters.append(char)
                    origin.append(position)
                    out_kinds.append(kind)
        else:
            for position in range(index, cursor):
                characters.append(text[position])
                origin.append(position)
                out_kinds.append(kinds[position])
        index = cursor
    return ''.join(characters), tuple(origin), tuple(out_kinds), tuple(gaps)


def project(text, folds=DEFAULT_FOLDS):
    """The folded view of `text`, with the route back and what each文字 depended on."""
    if type(text) is not str:
        raise TypeError('SENSITIVE_FOLD_TEXT_INVALID')
    enabled = frozenset(DEFAULT_FOLDS if folds is None else folds)
    unknown = enabled - set(FOLD_KINDS)
    if unknown:
        raise ValueError('SENSITIVE_FOLD_KIND_UNKNOWN')
    folded, kinds = _char_fold(text, enabled)
    folded, origin, kinds, gaps = _run_fold(folded, kinds, enabled)
    return Projection(folded, origin, kinds, gaps)


def contract():
    """The pinned folding vocabulary, for the cross-language contract.

    The tables themselves are *not* pinned: the renderer never applies a fold,
    it only says which one a finding depended on.  What both sides must agree on
    is the vocabulary and the parameters - a receipt naming a fold the renderer
    does not know would be an unexplained finding, and a renderer offering a
    fold the engine does not implement would be a promise nothing keeps.
    """
    return {'schemaVersion': 1, 'foldingVersion': FOLDING_VERSION,
            'kinds': list(sorted(FOLD_KINDS)), 'states': list(sorted(FOLD_STATES)),
            'priority': list(FOLD_PRIORITY), 'defaultFolds': list(sorted(DEFAULT_FOLDS)),
            'singleSeparators': list(sorted(SEPARATOR_CHARS)), 'newlineUnits': list(NEWLINE_UNITS),
            'minRunDigits': MIN_RUN_DIGITS, 'leadChars': list(sorted(LEAD_CHARS)),
            'tables': {'traditional': len(TRADITIONAL_MAP), 'ocrCjk': len(OCR_CJK_MAP),
                       'ocrDigit': len(OCR_DIGIT_MAP), 'fullwidth': len(FULLWIDTH_MAP)},
            'pairs': {'traditional': sorted(key + value for key, value in TRADITIONAL_MAP.items()),
                      'ocrCjk': sorted(key + value for key, value in OCR_CJK_MAP.items()),
                      'ocrDigit': sorted(key + value for key, value in OCR_DIGIT_MAP.items()),
                      'fullwidth': sorted(key + value for key, value in FULLWIDTH_MAP.items())}}
