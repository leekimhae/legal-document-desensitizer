"""Structured-field rule modules, one module per selectable category.

Every module has the same shape so the scanner can treat them uniformly and a
new category cannot smuggle in special-case behaviour:

* ``CATEGORY``  - the catalogue id the module answers for
* ``PATTERNS``  - ordered ``(variant, confidence permille, compiled regex)``
* ``find(text)`` - ``((start, end, variant, evidence), ...)`` over code-point
  offsets, where ``evidence`` records what the rule actually checked

Confidence is a fixed property of the *variant*, never a learned or subjective
score.  It is always an integer permille so the number cannot drift between
this module, the JSON receipt and the TypeScript validator.

T05.2 validation lives behind the evidence record:

* a **definitional** field (an administrative division code, an embedded birth
  date, an area code) that does not hold means the run is not a number of this
  kind, so the candidate is dropped;
* an **integrity** character that does not hold means a damaged real number, so
  the candidate is reported under an ``-unverified`` variant at a low
  confidence instead of being deleted.  Deleting it would turn a mistyped
  digit into a disclosure.

T05.3 adds the six open-set legal entities (person names, organisations, courts,
case numbers, addresses, accounts).  They are all condition-shaped rather than
check-character-shaped, so none of them can be *demoted*: a run either has the
layers the category requires (a surname plus a name and a label, a trade name
plus a legal form, an address with two levels) or it is not an entity of that
kind and is dropped.  What they add to the record is ``lexicon`` - the word list
that was consulted - and ``structure`` - the layers that were checked.

Context - the label in front of a candidate - is *not* decided here, with two
deliberate exceptions.  For `name` and `account` the label is a definitional
condition of the category, so those modules consult the label vocabulary
themselves and drop the candidate before the scanner sees it; for every other
category the scanner owns the verdict.  The reason is that a name has no shape to
fall back on - every surname character is also an ordinary word - so without the
label there is nothing to recognise.
"""
import sys
sys.dont_write_bytecode = True

from . import (account, address, bank_card, case_number, court, credit_code, email,  # noqa: F401
               id_card, name, organization, phone, plate)
from ._evidence import (CHECKED_KEYS, CONTEXT_STATES, EVIDENCE_KEYS, STATES,  # noqa: F401
                        UNVERIFIED_SUFFIX, verified)

MODULES = (id_card, credit_code, bank_card, plate, phone, email,
           name, organization, court, case_number, address, account)
RULES = {module.CATEGORY: module for module in MODULES}

if frozenset(RULES) != frozenset(module.CATEGORY for module in MODULES):
    raise RuntimeError('SENSITIVE_RULE_REGISTRY_INVALID')


def find(category_id, text):
    module = RULES.get(category_id)
    if module is None:
        raise KeyError(category_id)
    return module.find(text)


def variants(category_id):
    return RULES[category_id].VARIANTS
