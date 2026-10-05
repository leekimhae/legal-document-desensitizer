"""E-mail addresses.

Shape only: an RFC-5322 `addr-spec` restricted to the ASCII subset that appears
in legal documents.  Domain labels are length-checked per RFC 1035 and the
local part must be a dot-atom, so `a.@b.com` and `a..b@c.com` are rejected
here rather than reported as addresses.

An e-mail shape is highly distinctive for this corpus, so its confidence is the
highest in the rule set.  Punycode and internationalised addresses are out of
scope for T05.1 and are recorded as such in the design note.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._claim import claim
from ._evidence import evidence

CATEGORY = 'email'
VARIANTS = (('email', 820),)
_CONFIDENCE = dict(VARIANTS)

_ATOM = r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]"
_LOCAL = _ATOM + r'+(?:\.' + _ATOM + r'+)*'
_LABEL = r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?'
_DOMAIN = _LABEL + r'(?:\.' + _LABEL + r')*\.[A-Za-z]{2,24}'
_PATTERN = re.compile(r'(?<![A-Za-z0-9._%+-])' + _LOCAL + '@' + _DOMAIN + r'(?![A-Za-z0-9-])')
PATTERNS = (('email', _CONFIDENCE['email'], _PATTERN),)


def find(text):
    hits = []
    for match in _PATTERN.finditer(text):
        local = match.group(0).split('@', 1)[0]
        if len(local) > 64 or local.startswith('.') or local.endswith('.'):
            continue
        # `structure` records that the local part, the domain labels and the
        # top-level domain were each checked - the pattern is the evidence, so
        # claiming `not-applicable` would understate what the rule did.
        hits.append((match.start(), match.end(), 'email', evidence(structure='valid')))
    return claim(hits)
