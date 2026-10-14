from hashlib import sha256
from io import BytesIO
import importlib.util
import json
from pathlib import Path
import stat
import unittest
import warnings
from zipfile import BadZipFile, ZipFile, ZipInfo, ZIP_STORED

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('wb08_owned_archive', ROOT / 'archive.py')
archive = importlib.util.module_from_spec(spec)
spec.loader.exec_module(archive)
GUID = '25f4152b-d075-4f94-a1bb-5db1af5b5ef3'


def legacy_info(relative):
    logical = archive.PREFIX + relative
    info = ZipInfo(logical.encode('cp936').decode('cp437'))
    info.flag_bits = 0
    info.external_attr = 0x10 if relative.endswith('/') else 0x20
    return info


class EvidenceTests(unittest.TestCase):
    def test_exact_received_originals(self):
        for filename, size, digest in [('archive.zip', 70529, archive.FIXED_ZIP[2]), ('review-ui.png', 414363, archive.FIXED_IMAGE[2])]:
            raw = (ROOT / filename).read_bytes()
            self.assertEqual(len(raw), size)
            self.assertEqual(sha256(raw).hexdigest(), digest)
        image = (ROOT / 'review-ui.png').read_bytes()
        self.assertEqual(image[:8], bytes.fromhex('89504e470d0a1a0a'))
        self.assertEqual(int.from_bytes(image[16:20], 'big'), 1920)
        self.assertEqual(int.from_bytes(image[20:24], 'big'), 1080)

    def test_all_manifest_members_crc_names_and_extracted_bytes(self):
        rows, total = archive.inspect_zip((ROOT / 'archive.zip').read_bytes())
        manifest = json.loads((ROOT / 'manifest.json').read_text('utf-8'))
        self.assertEqual(len(rows), 49)
        self.assertEqual(total, 80509)
        self.assertEqual([row for row, _ in rows], manifest['members'])
        self.assertTrue(manifest['archiveValidation']['allMemberCrcVerified'])
        for row, raw in rows:
            self.assertEqual(row['flags'], 0)
            self.assertTrue(row['logicalName'].startswith(archive.PREFIX))
            extracted = ROOT / row['extractedPath']
            self.assertIn(ROOT, extracted.resolve().parents)
            if row['directory']:
                self.assertTrue(extracted.is_dir())
            else:
                self.assertEqual(extracted.read_bytes(), raw)
                self.assertEqual(sha256(raw).hexdigest(), row['sha256'])

    def test_successful_scan_references_are_present_with_exact_declared_bytes(self):
        folder = ROOT / 'members' / GUID
        ocr = json.loads((folder / 'ocr.json').read_text('utf-8'))
        self.assertEqual(ocr['sourceSha256'], '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828')
        for descriptor in [ocr['markdown']] + [page['image'] for page in ocr['pages']]:
            raw = (folder / descriptor['path']).read_bytes()
            self.assertEqual(len(raw), descriptor['bytes'])
            self.assertEqual(sha256(raw).hexdigest(), descriptor['sha256'])

    def test_rejects_unsafe_nonwhite_names_links_and_encryption(self):
        bad = [GUID + '/../route.json', GUID + '/pages/../route.json', GUID + '/script.py', GUID + '/pages/page-0003.png', '../route.json', GUID.upper() + '/route.json', GUID + '/route.json:stream', GUID + '/\\route.json']
        for relative in bad:
            with self.subTest(relative=relative), self.assertRaises((ValueError, UnicodeError)):
                archive.logical_member(legacy_info(relative))
        linked = legacy_info(GUID + '/route.json')
        linked.external_attr = (stat.S_IFLNK | 0o777) << 16
        with self.assertRaisesRegex(ValueError, 'LINK_OR_SPECIAL_MEMBER'):
            archive.logical_member(linked)
        encrypted = legacy_info(GUID + '/route.json')
        encrypted.flag_bits = 1
        with self.assertRaisesRegex(ValueError, 'ENCRYPTED'):
            archive.logical_member(encrypted)
        oversize = legacy_info(GUID + '/route.json')
        oversize.file_size = archive.MAX_MEMBER + 1
        with self.assertRaisesRegex(ValueError, 'MEMBER_BUDGET'):
            archive.logical_member(oversize)

    def test_duplicate_names_count_budget_and_crc_corruption_are_rejected(self):
        buffer = BytesIO()
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', UserWarning)
            with ZipFile(buffer, 'w', compression=ZIP_STORED) as z:
                z.writestr(archive.PREFIX + GUID + '/route.json', b'route')
                z.writestr(archive.PREFIX + GUID + '/route.json', b'route2')
        with self.assertRaisesRegex(ValueError, 'DUPLICATE_CASE_INSENSITIVE_NAME'):
            archive.inspect_zip(buffer.getvalue())
        with self.assertRaisesRegex(ValueError, 'ARCHIVE_BUDGET'):
            archive.inspect_zip(bytes(archive.MAX_ARCHIVE + 1))
        buffer = BytesIO()
        with ZipFile(buffer, 'w', compression=ZIP_STORED) as z:
            for number in range(archive.MAX_MEMBERS + 1):
                guid = f'{number:08x}-0000-4000-8000-000000000000'
                z.writestr(archive.PREFIX + guid + '/', b'')
        with self.assertRaisesRegex(ValueError, 'MEMBER_COUNT_BUDGET'):
            archive.inspect_zip(buffer.getvalue())
        buffer = BytesIO()
        with ZipFile(buffer, 'w', compression=ZIP_STORED) as z:
            for number in range(5):
                guid = f'{number:08x}-0000-4000-8000-000000000000'
                z.writestr(archive.PREFIX + guid + '/route.json', b'x' * archive.MAX_MEMBER)
        with self.assertRaisesRegex(ValueError, 'TOTAL_BUDGET'):
            archive.inspect_zip(buffer.getvalue())
        buffer = BytesIO()
        with ZipFile(buffer, 'w', compression=ZIP_STORED) as z:
            z.writestr(archive.PREFIX + GUID + '/route.json', b'route')
        raw = bytearray(buffer.getvalue())
        filename_len = int.from_bytes(raw[26:28], 'little')
        extra_len = int.from_bytes(raw[28:30], 'little')
        raw[30 + filename_len + extra_len] ^= 1
        with self.assertRaises(BadZipFile):
            archive.inspect_zip(bytes(raw))
        with self.assertRaisesRegex(ValueError, 'OUTPUT_OUTSIDE_ROOT'):
            archive.write_exact(ROOT.parent / 'wb08-forbidden-output-not-created.bin', b'x')

    def test_review_error_does_not_prove_request_trigger_product_bug_or_full_acceptance(self):
        manifest = json.loads((ROOT / 'manifest.json').read_text('utf-8'))
        observation = manifest['reviewUiObservation']
        self.assertEqual(observation['workspaceId'], 'cfea0e20-aa31-4b06-967f-53afd1ff32bf')
        self.assertEqual(observation['errorCode'], 'SENSITIVE_REVIEW_INPUT_INVALID')
        self.assertFalse(observation['reviewListGenerated'])
        for key in ['scanTriggeredProven', 'productBugConfirmed', 'requestIdentityVerified']:
            self.assertFalse(observation[key])
        self.assertFalse(manifest['archiveValidation']['membersExecuted'])
        for key, value in manifest['scopeLimits'].items():
            self.assertEqual(value, key == 'archiveStaticBytesVerified')
        self.assertTrue(all(value is False for value in manifest['gates'].values()))


if __name__ == '__main__':
    unittest.main(verbosity=2)
