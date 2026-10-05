"""Unified social credit codes (GB 32100-2015).

Two characters of registration authority and entity type, six digits of the
administrative division code, then ten characters of the organisation code,
over the standard 31-character alphabet (no `I`, `O`, `S`, `V`, `Z`), and the
MOD 31-2 check character.

Case is a property of the match, not a second pattern: a mixed-case candidate
is still one finding.  Lower-case input is matched because OCR and manual
transcription do produce it; refusing it would be a silent miss.

The check character is an integrity property, so failing it demotes the
candidate to an `-unverified` variant rather than deleting it.  Like the
resident ID, a credit code with one mistyped character is still a credit code.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._checks import credit_code_checksum_ok
from ._claim import claim
from ._evidence import evidence

CATEGORY = 'credit_code'
VARIANTS = (('credit-code', 980), ('credit-code-unverified', 400),
            ('credit-code-lower', 880), ('credit-code-lower-unverified', 360))
_CONFIDENCE = dict(VARIANTS)

_ALPHABET = '0-9ABCDEFGHJKLMNPQRTUWXY'
_LOWER = 'abcdefghjklmnpqrtuwxy'
_PATTERN = re.compile(r'(?<![0-9A-Za-z])([{upper}][{upper}][0-9]{{6}}[{upper}]{{10}})'
                      r'(?![0-9A-Za-z])'.format(upper=_ALPHABET + _LOWER))
PATTERNS = (('credit-code', _CONFIDENCE['credit-code'], _PATTERN),
            ('credit-code-unverified', _CONFIDENCE['credit-code-unverified'], _PATTERN),
            ('credit-code-lower', _CONFIDENCE['credit-code-lower'], _PATTERN),
            ('credit-code-lower-unverified', _CONFIDENCE['credit-code-lower-unverified'], _PATTERN))


def find(text):
    hits = []
    for match in _PATTERN.finditer(text):
        value = match.group(1)
        suffix = '' if credit_code_checksum_ok(value) else '-unverified'
        variant = ('credit-code' if value == value.upper() else 'credit-code-lower') + suffix
        hits.append((match.start(), match.end(), variant,
                     evidence(checksum=('failed' if suffix else 'valid'))))
    return claim(hits)
