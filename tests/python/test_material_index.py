"""Synthetic PDF checks for cache reuse and image provenance; no clinical fixtures."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('material_index', ROOT / 'scripts/index_module_materials.py')
indexer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(indexer)


class MaterialCacheTests(unittest.TestCase):
    def test_literal_quote_does_not_swallow_following_ocr_rows(self):
        header = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n'
        output = header + '5\t1\t1\t1\t1\t1\t10\t20\t5\t8\t90\t"\n' + '5\t1\t1\t1\t1\t2\t20\t20\t40\t8\t95\tblue\n'
        words, text = indexer.parse_tesseract_tsv(output)
        self.assertEqual([w['text'] for w in words], ['"', 'blue'])
        self.assertEqual(words[1]['boxPixelsTopLeft'], [20, 20, 40, 8])
        self.assertEqual(text, '" blue')

    def setUp(self):
        (ROOT / 'tmp').mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=ROOT / 'tmp')
        self.folder = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def pdf(self, color):
        source = self.folder / (color + '.pdf')
        Image.new('RGB', (200, 100), color).save(source, 'PDF')
        return source

    def task(self, source, folder, native='Synthetic color chart'):
        return str(source), str(folder), 1, native, None, None, 'eng'

    def test_unchanged_page_reuses_cache_without_touching_outputs(self):
        source = self.pdf('red')
        folder = self.folder / 'cache-red'
        first = indexer.page_work(self.task(source, folder))
        page_file = folder / 'pages/0001.json'
        before = page_file.stat().st_mtime_ns
        second = indexer.page_work(self.task(source, folder))
        self.assertFalse(first[1])
        self.assertTrue(second[1])
        self.assertEqual(first[2], second[2])
        self.assertEqual(page_file.stat().st_mtime_ns, before)

    def test_changed_source_uses_distinct_hash_cache_and_image(self):
        source1, source2 = self.pdf('red'), self.pdf('blue')
        hash1 = indexer.digest(source1.read_bytes())
        hash2 = indexer.digest(source2.read_bytes())
        self.assertNotEqual(hash1, hash2)
        first = indexer.page_work(self.task(source1, self.folder / hash1[:16]))
        second = indexer.page_work(self.task(source2, self.folder / hash2[:16]))
        self.assertFalse(second[1])
        self.assertNotEqual(first[2]['renderPixelHash'], second[2]['renderPixelHash'])
        self.assertNotEqual(first[2]['imageObjects'][0]['assetId'], second[2]['imageObjects'][0]['assetId'])

    def test_image_source_and_missing_ocr_are_explicit_not_verified(self):
        source = self.pdf('green')
        _, _, page = indexer.page_work(self.task(source, self.folder / 'green', ''))
        self.assertEqual(page['page'], 1)
        self.assertEqual(page['ocrStatus'], 'engine-unavailable')
        self.assertTrue(page['needsVisualTextCheck'])
        self.assertIn('not-performed', page['clinicalVerification'])
        image = page['imageObjects'][0]
        self.assertEqual(image['pixels'], [200, 100])
        self.assertEqual(len(image['boundsPdfBottomLeft']), 4)
        self.assertTrue((ROOT / page['render']).exists())
        json.dumps(page)


if __name__ == '__main__':
    unittest.main()
