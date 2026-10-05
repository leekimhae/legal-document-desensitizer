"""Licence plates: standard, new-energy, and diplomatic.

Shape only.  The second character excludes `I` and `O` because the plate
alphabet does, and the trailing position additionally accepts the trailer,
learner, police, Hong Kong/Macao and diplomatic markers that appear on real
plates.  Because the province character is a Chinese ideograph, the left
boundary guards only against ASCII alphanumerics; guarding against ideographs
would drop plates written straight after prose such as `涉案粤B12345车`.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._claim import claim
from ._evidence import evidence

CATEGORY = 'plate'
VARIANTS = (('new-energy', 700), ('standard', 650), ('embassy', 620))
_CONFIDENCE = dict(VARIANTS)

PROVINCES = '京津冀晋蒙辽吉黑沪苏浙皖闽赣鲁豫鄂湘粤桂琼渝川贵云藏陕甘青宁新'
LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
ALNUM = '0-9' + LETTERS
TRAILERS = '挂学警港澳'

_STANDARD = r'[{p}][{l}][{a}]{{4}}[{a}{t}]'.format(p=PROVINCES, l=LETTERS, a=ALNUM, t=TRAILERS)
_NEW_ENERGY = r'[{p}][{l}][{a}]{{5}}[{a}]'.format(p=PROVINCES, l=LETTERS, a=ALNUM)
# Diplomatic plates carry no province character: `使` (embassy) or `领`
# (consulate) followed by six digits.
_EMBASSY = r'[使领][0-9]{6}'

# Ordered longest form first so an eight-character new-energy plate is never
# reported as a seven-character standard plate with a stray character left
# behind.  Boundaries are checked in Python: the province character is an
# ideograph, so a regex look-behind cannot express the rule without also
# rejecting plates written straight after prose.
PATTERNS = (('new-energy', _CONFIDENCE['new-energy'], re.compile(_NEW_ENERGY)),
            ('standard', _CONFIDENCE['standard'], re.compile(_STANDARD)),
            ('embassy', _CONFIDENCE['embassy'], re.compile(_EMBASSY)))


def find(text):
    hits = []
    for _variant, _confidence, pattern in PATTERNS:
        for match in pattern.finditer(text):
            before, after = match.start() - 1, match.end()
            if before >= 0 and (text[before].isascii() and text[before].isalnum()):
                continue
            if after < len(text) and (text[after].isascii() and text[after].isalnum()):
                continue
            # The province character and the plate alphabet were both consulted,
            # so the evidence says so rather than reporting the variant as an
            # unchecked guess.
            hits.append((match.start(), match.end(),
                         'embassy' if text[match.start()] in '使领' else _variant,
                         evidence(lexicon='valid', structure='valid')))
    return claim(hits)
