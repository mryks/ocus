"""Keep the handwritten fourth source as private, locatable evidence.

The geometry parser is only a source-marker aid. It cannot validate a key.
Four missed source occurrences are recorded explicitly, without authoring MCQs.
"""
import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'content/private/pedo-utm'


def read(name):
    return json.loads((BASE / name).read_text(encoding='utf-8'))


def main():
    raw = copy.deepcopy(read('dashes-provisional.json')['records'])
    pages = {page['page']: page['text'] for page in read('dashes-spaced.json')}
    # These delimiters were checked against full-page renders, not inferred questions.
    additions = [
        ('UTM6519 Par1', '13', 32, '13 Seorang anak', '14. Hal berikut', 'a013'),
        ('UTM6519 Par1', '41', 38, '41. penilaian resiko', '42. Posisi', 'a042'),
        ('UTM6519 Par2', '46', 46, '46. gigi', '47. gigi', 'a107'),
        ('UTM6519 Par2', '47', 46, '47. gigi', '48. Seorang', 'a108'),
    ]
    for section, number, page, start, end, uid in additions:
        text = pages[page]
        assert start in text and end in text
        excerpt = text.split(start, 1)[1].split(end, 1)[0]
        raw.append({'section': section, 'originalNumber': number, 'pages': [page],
                    'rawStem': start + excerpt, 'options': [], 'blueCandidates': [],
                    'manualCounterpart': uid, 'status': 'manually-separated-source-occurrence-not-reconstructed'})
    combined = read('combined-ledger.json')['entries']
    assembled = read('assembled-review.json')
    group_for_uid = {uid: group['code'] for group in assembled['groups'] for uid in group['members']}
    overrides = read('dashes-visual-marker-overrides.json')['entries']
    linked = []
    for index, record in enumerate(raw):
        section, number = record['section'], record['originalNumber']
        uid = record.get('manualCounterpart')
        if not uid and section == 'UTM6519 utama':
            uid = f'p{int(number):03}'
        elif not uid and section == 'UTM6519 Par1 (sisipan)':
            uid = 'a035'
        elif not uid and section == 'UTM6519 Par1' and number == '41':
            uid = 'a041'  # First printed41 is tongue; counterpart is printed40.
        elif not uid and section == 'UTM6519 Par1' and number == '40':
            uid = None  # This source has only stray "e." at40, not a question.
        elif not uid:
            target = 'Par 1' if section == 'UTM6519 Par1' else 'Par 2'
            candidates = [entry for entry in combined if entry['uid'].startswith('a') and target in entry['section']
                          and str(entry['originalNumber']) == number and entry['uid'] != 'a035']
            assert len(candidates) <= 1, 'Ambiguous section/number alignment'
            uid = candidates[0]['uid'] if candidates else None
        marker_override = next((item for item in overrides if item['section'] == section
                                and item['originalNumber'] == number and item['page'] in record['pages']), None)
        # A repeated number does not inherit another question's circle.
        if record.get('manualCounterpart') == 'a042':
            marker_override = None
        linked.append({'occurrenceId': f'd{index + 1:03}', **record, 'counterpartUid': uid,
                       'groupCode': group_for_uid.get(uid), 'visualMarkerOverride': marker_override,
                       'evidenceStatus': 'source marker/provenance only; not scientific verification'})
    output = {'source': '-------.pdf', 'records': linked,
              'limitations': ['Raw parser text may still contain neighboring notes or options; never used to generate public MCQ.',
                             'Added records separate missed printed13, second41 and inline46/47. Source PDFs stay unchanged.',
                             'Source numbering differs: first41 tongue corresponds to Angk21 no40; stray40 is not a question.']}
    (BASE / 'dashes-linked-evidence.json').write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'sourceOccurrencesIncludingBlanksAndNotes': len(linked),
                      'linkedToQuestionGroup': sum(bool(row['groupCode']) for row in linked),
                      'unlinkedOrNotQuestion': sum(not row['groupCode'] for row in linked)}))


if __name__ == '__main__':
    main()
