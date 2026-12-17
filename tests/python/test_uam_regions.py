"""Nonclinical tests for reviewed PDF-region boundaries and source identity."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
from recover_uam_regions import recover_region


def geometry(texts):
    return {'pages': [{'page': 1, 'lines': [{'text': text, 'x0': 50, 'x1': 400,
        'top': i * 20, 'bottom': i * 20 + 12, 'yellowText': '', 'yellowChars': 0,
        'totalChars': len(text), 'boldChars': 0} for i, text in enumerate(texts)]}]}


class ReviewedRegionTests(unittest.TestCase):
    document = {'file': 'synthetic.pdf', 'sha256': '0' * 64,
                'relativePath': 'soal/synthetic.pdf', 'geometry': 'synthetic-geometry.json'}

    def test_bullet_option_order_and_end_boundary_do_not_swallow_next_question(self):
        plan = {'uid': 'synthetic-region', 'sourceSha256': '0' * 64,
                'originalNumber': '1', 'startInclusive': [1, 0], 'endExclusive': [1, 3],
                'optionStarts': [[1, 1, 'A'], [1, 2, 'B']]}
        result = recover_region(self.document, geometry(['Pick a colour.', '• Red', '• Blue', 'Next question.']), plan)
        self.assertEqual(result['rawStem'], 'Pick a colour.')
        self.assertEqual([(o['label'], o['text']) for o in result['options']], [('A', 'Red'), ('B', 'Blue')])
        self.assertEqual(len(result['rawLines']), 3)
        self.assertEqual(result['verification'], 'unverified')

    def test_annotation_is_kept_in_evidence_and_changed_source_is_rejected(self):
        plan = {'uid': 'synthetic-region', 'sourceSha256': '0' * 64, 'originalNumber': '1',
                'startInclusive': [1, 0], 'endExclusive': [1, 4], 'excludedAnnotationLines': [[1, 1]]}
        data = geometry(['Pick a colour.', 'A lecturer note.', 'a. Red', 'b. Blue'])
        result = recover_region(self.document, data, plan)
        self.assertNotIn('lecturer', result['rawStem'])
        self.assertIn('lecturer', result['rawLines'][1]['text'])
        with self.assertRaises(ValueError):
            recover_region({**self.document, 'sha256': '1' * 64}, data, plan)


if __name__ == '__main__':
    unittest.main()
