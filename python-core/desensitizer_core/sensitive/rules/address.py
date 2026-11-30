"""Addresses: registered residence, habitual residence, service addresses.

An address is a *layered* name, and the layers are the definitional field.  The
rule accepts a run that either

* names at least two administrative levels (`广东省深圳市南山区`, `湖南省长沙市`), or
* names a road with a house number or a village group (`建国路88号`, `粤海街道
  科技园社区`).

One level is not an address (`深圳市` alone, `长安镇` alone), and neither is a
bare `省＋市`-style pair when it is serving as a jurisdictional phrase.  The
threshold is the whole precision mechanism here: `人民法院`, `市场监督管理
局` and `腾讯计算机系统有限公司` all sit next to administrative division words, and a
looser rule would report the location inside every organisation name.

Precision rests on `ADDRESS_BOUNDARY_CHARS`, used as a negated character class in
the prefix of every layer.  That single trick does two jobs at once: it stops the
match at punctuation, and it stops it at the descriptive words that introduce an
address (`住`, `户籍地`, `现住`, `住所地`), so `住北京市朝阳区建国路88号` reports
the address and not the word in front of it.  The set deliberately omits `上` and
`下`, because `上海市` and `下城区` begin with them - dropping a whole address to
trim one character would be a miss.

`ADDRESS_BOUNDARY_CHARS` also contains `人`, which is what makes the country's
own name a special case: `中华人民共和国` cannot be walked over character by
character, so it is admitted as a literal in the opening layer and removed again
by `ADDRESS_TRIM_PREFIXES`, the list that exists for exactly this form.

Known limitation, stated rather than hidden: the rule does not know the real
administrative divisions of China, so a two-level string that happens to *look*
like one (`东方市城关区`-style fabrications) is accepted, and a real address
written without any unit word is not.  A division-code table is not part of this
task; the corpus records the accepted fabrications as decoys or labels with their
reason.
"""
import sys
sys.dont_write_bytecode = True

import re

from .. import context
from ._claim import claim
from ._evidence import evidence
from ._lexicon import (ADDRESS_BOUNDARY_CHARS, ADDRESS_CITY, ADDRESS_COUNTY,
                       ADDRESS_COUNTY_NO_COMMUNITY, ADDRESS_MIN_LEVELS, ADDRESS_PREFIX_MAX,
                       ADDRESS_PROVINCE, ADDRESS_ROAD, ADDRESS_TOWN,
                       ADDRESS_TRIM_PREFIXES, ADDRESS_UNIT, ADDRESS_VILLAGE)

CATEGORY = 'address'
VARIANTS = (('address-detail', 840), ('address-area', 620),)
_CONFIDENCE = dict(VARIANTS)

_CUT = ''.join(sorted(set(context.SEPARATORS) | set(ADDRESS_BOUNDARY_CHARS)))
_PREFIX = '[^%s]{2,%d}' % (re.escape(_CUT), ADDRESS_PREFIX_MAX)
# The country name opens an address, and `人` is a boundary character, so
# `中华人民共和国广东省…` can never *start* a match: the prefix run stops at `人`
# and the match begins at `民`.  `ADDRESS_TRIM_PREFIXES` then never sees a span it
# could trim, and the finding begins three characters into the country's name.
# Admitting the literal in the opening layer is what makes the trim reachable.
# It is applied to the province layer only, so `中国` cannot appear between two
# administrative levels.
_COUNTRY = '(?:中华人民共和国|中国)?'
_LAYERS = (('province', ADDRESS_PROVINCE), ('city', ADDRESS_CITY), ('county', ADDRESS_COUNTY),
           ('town', ADDRESS_TOWN), ('road', ADDRESS_ROAD), ('village', ADDRESS_VILLAGE))
_TERMS = sorted(set(term for _name, terms in _LAYERS for term in terms)
                | set(ADDRESS_UNIT), key=len, reverse=True)
_UNIT = '(?:%s)' % '|'.join(sorted(ADDRESS_UNIT, key=len, reverse=True))


def _alternation(terms, overrides=None):
    """Longest-first alternation, with an optional regex override per term."""
    overrides = overrides or {}
    rendered = [(len(term), overrides.get(term, term)) for term in terms]
    return '|'.join(fragment for _length, fragment in sorted(rendered, reverse=True))


def _component(alternation, name, prefix=_PREFIX):
    return '(?:(?:%s)(?P<%s>%s))?' % (prefix, name, alternation)


_COUNTY = _alternation(ADDRESS_COUNTY, {'区': ADDRESS_COUNTY_NO_COMMUNITY})
_ALTERNATIONS = {'province': _alternation(ADDRESS_PROVINCE), 'city': _alternation(ADDRESS_CITY),
                 'county': _COUNTY, 'town': _alternation(ADDRESS_TOWN),
                 'road': _alternation(ADDRESS_ROAD), 'village': _alternation(ADDRESS_VILLAGE)}
_PROVINCE, _CITY, _COUNTY, _TOWN = (name for name, _terms in _LAYERS[:4])
# The look-ahead prunes positions that cannot start an address before the
# optional layers are tried, so a long document does not pay for a failed match
# at every character.  `finditer` can still yield a zero-length match, and those
# are skipped in `find`.
_PATTERN = re.compile(
    '(?=%s[^%s]{0,%d}(?:%s))' % (_COUNTRY, re.escape(_CUT), ADDRESS_PREFIX_MAX, '|'.join(_TERMS))
    + _component(_ALTERNATIONS[_PROVINCE], _PROVINCE, _COUNTRY + _PREFIX)
    + ''.join(_component(_ALTERNATIONS[name], name) for name, _terms in _LAYERS[1:])
    + r'(?:[-\s]{0,2}[0-9]{1,5}[-\s]{0,2}(?P<unit>%s))?' % _UNIT)
# Extend only an already-classified address, never a standalone order/building
# number. No newlines or arbitrary prose between bounded building/door units.
_DETAIL_TAIL = re.compile(r'(?:[- \t]{0,2}[0-9A-Za-z一二三四五六七八九十百零甲乙丙丁]{1,8}'
                          r'(?:号楼|号院|单元|栋|幢|座|室|房|楼|层|号)){0,6}')
PATTERNS = (('address-detail', _CONFIDENCE['address-detail'], _PATTERN),
            ('address-area', _CONFIDENCE['address-area'], _PATTERN))


def _classified(match):
    """The variant for a match, or None when its layers are not an address.

    Four accepted shapes, in the order they are checked:

    * two or more administrative levels (`广东省深圳市南山区`);
    * one level plus an identifying layer (`深圳市科技园路`, `粤海街道科技园社区`);
    * a street with a house number and no administrative level (`建国路88号`);
    * anything else is not an address (`深圳市`, `长安镇`, `人民法院`).
    """
    layers = sum(1 for name in (_PROVINCE, _CITY, _COUNTY, _TOWN) if match.group(name) is not None)
    # A street, a village group or a house number is what identifies a place
    # inside the administrative layers, so its presence is what separates a
    # detailed address from a coarse one - and, with a single layer, what makes
    # the run an address at all.
    identifying = any(match.group(name) is not None for name in ('road', 'village', 'unit'))
    if layers < ADDRESS_MIN_LEVELS:
        street_and_number = match.group('road') is not None and match.group('unit') is not None
        if not (layers >= 1 and identifying) and not street_and_number:
            return None
    return 'address-detail' if identifying else 'address-area'


def find(text):
    hits = []
    for match in _PATTERN.finditer(text):
        if match.end() <= match.start():
            continue
        variant = _classified(match)
        if variant is None:
            continue
        start = match.start()
        for prefix in ADDRESS_TRIM_PREFIXES:
            if text[start:match.end()].startswith(prefix):
                start += len(prefix)
                break
        end = match.end()
        if variant == 'address-detail':
            if text[end - 1] == '号' and text.startswith('院', end):
                end += 1
            end = _DETAIL_TAIL.match(text, end).end()
        hits.append((start, end, variant,
                     evidence(lexicon='valid', structure='valid')))
    return claim(hits)
