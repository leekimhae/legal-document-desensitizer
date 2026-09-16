"""People's courts, people's tribunals and the specialised courts.

The definitional field is the **court suffix** (`人民法院`, `法院`, `法庭` and the
specialised forms); the second required field is a **qualifier**: a level word
(`最高`, `高级`, `中级`, `基层`), an administrative division character
(`省市区县旗盟州镇乡`) or a specialty word (`铁路运输`, `知识产权`, `海事`,
`金融`, `互联网`, `军事`).

That second field is what separates a court from the generic institution.  `人民
法院` on its own is how every judgment in the country refers to *itself*; `向人民
法院提起诉讼` must not become a finding.  Requiring a qualifier in front also
keeps the court code of a case number out of this category, and the catalogue's
priority order then settles the one genuine overlap: in `深圳市南山区人民法院` the
address rule finds `深圳市南山区` and the court rule finds the whole string, and
the same start with the longer span wins, so the court is reported once as a
court.

The left walk stops at `CLAUSE_BOUNDARY_CHARS`, which is what keeps
`被告向人民法院申请` from reading the preposition into the name, and what keeps
`由广东省深圳市南山区人民法院审理` from being reported whole.

A second field is needed for the **specialised** courts, and the reason is
structural: for `上海金融法院` the specialty word *is* the suffix, so it cannot
also be looked for in the qualifier.  The specialised suffixes therefore accept a
qualifier of any two characters, while the generic ones (`人民法院`, `法院`,
`法庭`, `巡回法庭`) still require a level word or an administrative division
character - otherwise every judgment's self-reference would become a finding.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._claim import claim
from ._entity import walk_left
from ._evidence import evidence
from ._lexicon import (BOUNDARY_WORD_EXCEPTIONS, CLAUSE_BOUNDARY_CHARS, COURT_DIVISIONS,
                       COURT_NAME_MAX, COURT_QUALIFIERS, COURT_SUFFIXES)

CATEGORY = 'court'
VARIANTS = (('court-name', 860),)
_CONFIDENCE = dict(VARIANTS)

# Suffixes that name a class of court by themselves, so the qualifier only has
# to say *which* one.  The rest are generic and need a level or a division.
SPECIALISED_SUFFIXES = frozenset(('铁路运输法院', '知识产权法院', '互联网法院', '海事法院',
                                 '金融法院', '军事法院'))
QUALIFIER_MIN = 2
_SUFFIX = re.compile('|'.join(sorted(COURT_SUFFIXES, key=len, reverse=True)))
PATTERNS = (('court-name', _CONFIDENCE['court-name'], _SUFFIX))


def _span(text, suffix_start, suffix_end, suffix):
    index, balanced = walk_left(text, suffix_start, CLAUSE_BOUNDARY_CHARS, COURT_NAME_MAX,
                                BOUNDARY_WORD_EXCEPTIONS)
    if not balanced:
        return None
    qualifier = text[index:suffix_start]
    if suffix in SPECIALISED_SUFFIXES:
        return (index, suffix_end) if len(qualifier) >= QUALIFIER_MIN else None
    if not qualifier:
        return None
    if not any(word in qualifier for word in COURT_QUALIFIERS) \
            and not any(char in COURT_DIVISIONS for char in qualifier):
        return None
    return index, suffix_end


def find(text):
    hits = []
    for match in _SUFFIX.finditer(text):
        span = _span(text, match.start(), match.end(), match.group(0))
        if span is not None:
            hits.append((span[0], span[1], 'court-name',
                         evidence(lexicon='valid', structure='valid')))
    return claim(hits)
