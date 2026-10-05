"""Check characters, dates and number-plan facts shared by the rule modules.

Three integrity algorithms, one per structured number that carries a check
character:

* resident ID - ISO 7064 MOD 11-2 over the GB 11643-1999 weights;
* bank card   - Luhn (ISO/IEC 7812-1);
* credit code - GB 32100-2015 MOD 31-2 over the 31-character alphabet.

Plus the two *definitional* fields of a resident ID (the administrative
division code and the birth date) and the mainland telephone number plan.

Every function here is a pure function of its argument.  There is deliberately
**no clock access**: `birth_date_ok` uses a fixed year window instead of
"today", so the same document always yields the same receipt and the evidence
binding under `artifacts/` stays reproducible.  A rule that needs the current
date belongs to a task that injects a clock, not to a rule module.

The distinction the rule modules rely on:

* a **definitional** field is part of what the number *is*.  An 18-character
  run whose positions 7-14 are not a calendar date, or whose first two digits
  are not an administrative division code, is not a resident ID, so the
  candidate is dropped.
* an **integrity** field detects transcription damage but is not identity.  A
  resident ID with one digit mistyped is still an ID, so a failed check
  character demotes the candidate to a low-confidence `-unverified` variant
  instead of deleting it.  Deleting it would turn a typo into a disclosure.

Named constants are exported so a test can assert the algorithm rather than
re-derive it.
"""
import sys
sys.dont_write_bytecode = True

# GB 11643-1999: weights over the first seventeen digits, and the check
# character table indexed by the weighted sum modulo 11.
ID_CHECK_WEIGHTS = (7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2)
ID_CHECK_CHARS = '10X98765432'
# A birth year is a *plausibility* window, fixed on purpose: see the module
# docstring.  No living resident-ID holder was born before 1900.
ID_BIRTH_YEARS = (1900, 2099)

# GB 32100-2015: `I`, `O`, `S`, `V` and `Z` are excluded from the alphabet so
# they cannot be confused with `1`, `0`, `5`, `U` and `2`.
CREDIT_ALPHABET = '0123456789ABCDEFGHJKLMNPQRTUWXY'
CREDIT_CHECK_WEIGHTS = (1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28)
CREDIT_MODULUS = 31

# Administrative division codes actually used to issue resident IDs: the 31
# mainland province-level codes plus 71/81/82 for residents of 中国台湾／中国香港／
# 中国澳门.  `91` is not an issuing code and `99` does not exist.
PROVINCE_CODES = frozenset(
    [str(code) for code in range(11, 16)] + [str(code) for code in range(21, 24)]
    + [str(code) for code in range(31, 38)] + [str(code) for code in range(41, 47)]
    + [str(code) for code in range(50, 55)] + [str(code) for code in range(61, 66)]
    + ['71', '81', '82'])

# Mainland numbering plan.  Area codes are `010`, `02x`, or `0` plus a second
# digit in 3-9 followed by two more digits; the `010`/`02x` group is the set of
# cities that use eight-digit local numbers.  `026` is reserved, which the
# structural rule cannot see and deliberately does not try to.
_MONTH_DAYS = (31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
SHORT_AREA_CODES = frozenset(['010'] + ['02%d' % digit for digit in range(10)])


def _ascii_digits(value):
    """True only for ASCII `0`-`9`.  `str.isdigit()` also accepts full-width
    digits, which would let a full-width ID through as if it were ASCII."""
    return bool(value) and all('0' <= char <= '9' for char in value)


def _days_in_month(year, month):
    if month != 2:
        return _MONTH_DAYS[month - 1]
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    return 29 if leap else 28


def birth_date_ok(yyyymmdd):
    """True when `yyyymmdd` is a real calendar date inside the fixed window."""
    if len(yyyymmdd) != 8 or not _ascii_digits(yyyymmdd):
        return False
    year, month, day = int(yyyymmdd[:4]), int(yyyymmdd[4:6]), int(yyyymmdd[6:])
    if not ID_BIRTH_YEARS[0] <= year <= ID_BIRTH_YEARS[1]:
        return False
    if not 1 <= month <= 12:
        return False
    return 1 <= day <= _days_in_month(year, month)


def id_card_birth_date(value):
    """The birth date carried by a 15- or 18-character resident ID, else None.

    The 15-character form writes `YYMMDD` and predates the century field, so
    the century is read as 19 - the form was retired in 1999 and no earlier
    century produces a 15-character ID.
    """
    upper = value.upper()
    if len(upper) == 18:
        return upper[6:14]
    if len(upper) == 15:
        return '19' + upper[6:12]
    return None


def id_card_province(value):
    """The administrative division code of a resident ID, else None."""
    return value[:2] if len(value) in (15, 18) else None


def province_ok(code):
    return code in PROVINCE_CODES


def id_card_check_char(first17):
    """The check character ISO 7064 MOD 11-2 requires for the first 17 digits."""
    total = sum(int(first17[index]) * ID_CHECK_WEIGHTS[index] for index in range(17))
    return ID_CHECK_CHARS[total % 11]


def id_card_checksum_ok(value):
    upper = value.upper()
    if len(upper) != 18 or not _ascii_digits(upper[:17]):
        return False
    return id_card_check_char(upper[:17]) == upper[17]


def luhn_ok(digits):
    """Luhn over a bare digit string (separators already removed)."""
    if not _ascii_digits(digits):
        return False
    total = 0
    for index, char in enumerate(reversed(digits)):
        value = int(char)
        if index % 2:
            value *= 2
            if value > 9:
                value -= 9
        total += value
    return total % 10 == 0


def credit_code_check_char(first17):
    upper = first17.upper()
    total = sum(CREDIT_ALPHABET.index(upper[index]) * CREDIT_CHECK_WEIGHTS[index] for index in range(17))
    return CREDIT_ALPHABET[(CREDIT_MODULUS - total % CREDIT_MODULUS) % CREDIT_MODULUS]


def credit_code_checksum_ok(value):
    upper = value.upper()
    if len(upper) != 18 or any(char not in CREDIT_ALPHABET for char in upper):
        return False
    return credit_code_check_char(upper[:17]) == upper[17]


def area_code_ok(code):
    """Mainland area-code structure, without a full table of 300+ cities."""
    if len(code) == 3:
        return code in SHORT_AREA_CODES
    if len(code) == 4:
        return code[0] == '0' and '3' <= code[1] <= '9' and _ascii_digits(code[1:])
    return False


def local_number_ok(code, local):
    """Local-part length.  The `010`/`02x` cities use eight digits, the rest
    accept seven or eight; a seven-digit Beijing number is not a Beijing
    number, which is the number-plan rule T05.1 left open."""
    if not _ascii_digits(local):
        return False
    if code in SHORT_AREA_CODES:
        return len(local) == 8
    return 7 <= len(local) <= 8
