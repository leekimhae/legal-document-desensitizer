"""Check-character, date and number-plan helpers, asserted against hand-computed vectors.

These are the algorithms the whole rule layer now rests on, so they are tested
directly rather than only through a rule module: a rule test would still pass if
an algorithm were wrong in a way the rule's own examples happen not to expose.

The vectors are computed by hand from the standards - ISO 7064 MOD 11-2 over the
GB 11643 weights, Luhn, GB 32100 MOD 31-2 - rather than captured from the
implementation, so a wrong implementation cannot define its own expectation.
"""
import importlib
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
checks = importlib.import_module('desensitizer_core.sensitive.rules._checks')


class IdCardTests(unittest.TestCase):
    def test_check_character_matches_the_iso7064_vector(self):
        self.assertEqual(checks.id_card_check_char('11010119850305003'), '9')
        self.assertEqual(checks.id_card_check_char('11010119900307001'), '1')
        self.assertEqual(checks.ID_CHECK_WEIGHTS, (7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2))
        self.assertEqual(checks.ID_CHECK_CHARS, '10X98765432')

    def test_checksum_accepts_the_corpus_values_and_rejects_a_flipped_digit(self):
        for value in ('110101198503050039', '110101199003070011', '110101198503050100'):
            self.assertTrue(checks.id_card_checksum_ok(value), value)
        # One digit changed: the check character no longer matches.
        for value in ('110101198503050030', '110101198503050040', '123456789012345678'):
            self.assertFalse(checks.id_card_checksum_ok(value), value)
        # `X` is a legal check character and the lower-case form is the same number.
        self.assertEqual(checks.id_card_check_char('11010119850305008'), 'X')
        self.assertTrue(checks.id_card_checksum_ok('11010119850305008X'))
        self.assertTrue(checks.id_card_checksum_ok('11010119850305008x'))
        # ...but `X` in the wrong slot is not a valid check character.
        self.assertFalse(checks.id_card_checksum_ok('110101198503050081'))

    def test_birth_date_is_a_real_calendar_date_in_a_fixed_window(self):
        self.assertTrue(checks.birth_date_ok('19850305'))
        self.assertTrue(checks.birth_date_ok('20000229'))
        self.assertTrue(checks.birth_date_ok('20040229'))
        self.assertFalse(checks.birth_date_ok('19850230'))
        self.assertFalse(checks.birth_date_ok('19850229'))
        self.assertFalse(checks.birth_date_ok('19000229'))
        self.assertFalse(checks.birth_date_ok('19851301'))
        self.assertFalse(checks.birth_date_ok('19850001'))
        self.assertFalse(checks.birth_date_ok('19850431'))
        self.assertFalse(checks.birth_date_ok('18990305'))
        self.assertFalse(checks.birth_date_ok('21000305'))
        self.assertFalse(checks.birth_date_ok('1985030'))
        self.assertFalse(checks.birth_date_ok(''))

    def test_birth_date_and_province_are_read_from_both_forms(self):
        self.assertEqual(checks.id_card_birth_date('110101198503050039'), '19850305')
        self.assertEqual(checks.id_card_birth_date('110101900307001'), '19900307')
        self.assertIsNone(checks.id_card_birth_date('1101019003070011'))
        self.assertEqual(checks.id_card_province('110101198503050039'), '11')
        self.assertEqual(checks.id_card_province('110101900307001'), '11')
        self.assertIsNone(checks.id_card_province('1101019003070011'))

    def test_province_codes_are_the_issuing_codes(self):
        for code in ('11', '15', '34', '44', '65', '71', '81', '82'):
            self.assertTrue(checks.province_ok(code), code)
        for code in ('00', '10', '16', '20', '91', '99'):
            self.assertFalse(checks.province_ok(code), code)


class LuhnTests(unittest.TestCase):
    def test_luhn_accepts_the_corpus_cards_and_rejects_the_rest(self):
        self.assertTrue(checks.luhn_ok('6222020200001234562'))
        self.assertTrue(checks.luhn_ok('6222020200001235'))
        self.assertFalse(checks.luhn_ok('6222020200001236'))
        self.assertFalse(checks.luhn_ok('12345678901234567'))
        self.assertFalse(checks.luhn_ok(''))
        self.assertFalse(checks.luhn_ok('62220202000012a5'))

    def test_full_width_digits_are_not_ascii_digits(self):
        # `str.isdigit()` accepts '１'; a full-width number must not verify,
        # because the span the engine reports would not be the ASCII number.
        self.assertFalse(checks.luhn_ok('１２３４５６７８９０１２３４５'))
        self.assertFalse(checks._ascii_digits('１２３'))
        self.assertTrue(checks._ascii_digits('123'))


class CreditCodeTests(unittest.TestCase):
    def test_check_character_matches_the_gb32100_vector(self):
        self.assertEqual(checks.credit_code_check_char('91440300MA5DA1234'), 'H')
        self.assertEqual(checks.credit_code_check_char('91440300ma5da1234'), 'H')
        self.assertEqual(checks.CREDIT_MODULUS, 31)

    def test_checksum_accepts_only_the_standard_alphabet(self):
        self.assertTrue(checks.credit_code_checksum_ok('91440300MA5DA1234H'))
        self.assertTrue(checks.credit_code_checksum_ok('91440300ma5da1234h'))
        self.assertFalse(checks.credit_code_checksum_ok('91440300MA5DA1234X'))
        # I, O, S, V and Z are outside the alphabet.
        self.assertFalse(checks.credit_code_checksum_ok('91440300IA5DA1234H'))
        self.assertFalse(checks.credit_code_checksum_ok('91440300MA5DA1234'))
        self.assertFalse(checks.credit_code_checksum_ok(''))


class NumberPlanTests(unittest.TestCase):
    def test_area_codes_are_010_02x_or_0_plus_3_to_9(self):
        for code in ('010', '020', '021', '029', '0755', '0311', '0999'):
            self.assertTrue(checks.area_code_ok(code), code)
        for code in ('011', '015', '0188', '0001', '0210', '099', '07555', ''):
            self.assertFalse(checks.area_code_ok(code), code)

    def test_010_and_02x_cities_use_eight_digit_local_numbers(self):
        self.assertTrue(checks.local_number_ok('010', '12345678'))
        self.assertFalse(checks.local_number_ok('010', '1234567'))
        self.assertFalse(checks.local_number_ok('021', '1234567'))
        self.assertTrue(checks.local_number_ok('0755', '88886666'))
        self.assertTrue(checks.local_number_ok('0755', '8888666'))
        self.assertFalse(checks.local_number_ok('0755', '888866'))
        self.assertFalse(checks.local_number_ok('0755', '888866661'))


if __name__ == '__main__':
    unittest.main()
