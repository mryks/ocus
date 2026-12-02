"""Create a pending, text-only Pedo draft from reviewed private inputs.

Does not create approval receipts, integrate the catalog, or export PDF images.
"""
import copy
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'content/private/pedo-utm'


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def clean(text):
    # Spelling and spacing only: no general punctuation regex over decimals.
    replacements = {'KelasI': 'Kelas I', 'KelasII': 'Kelas II', 'KelasIII': 'Kelas III',
                    'KelasIV': 'Kelas IV', 'KelasV': 'Kelas V', 'non vital': 'nonvital',
                    'pra kooperatif': 'prakooperatif', 'menunjukan': 'menunjukkan',
                    'anti jamur': 'antijamur', 'Intra oral': 'Intraoral',
                    'Black hairy niga': 'Black hairy tongue', 'black hairy niga': 'black hairy tongue',
                    'ke dua': 'kedua', 'ke tiga': 'ketiga', 'ke sepuluh': 'kesepuluh',
                    'ke enam': 'keenam', 'American academy of pediatric dentistry': 'American Academy of Pediatric Dentistry',
                    'G. marginalis': 'gingivitis marginalis', 'skorbutic': 'skorbutik',
                    'KMP': 'karies mencapai pulpa', 'DAA': 'abses dentoalveolar',
                    'DHE': 'pendidikan kesehatan gigi', 'BB TB': 'berat badan dan tinggi badan'}
    for old in sorted(replacements, key=len, reverse=True):
        text = text.replace(old, replacements[old])
    return re.sub(r'\s+', ' ', text).strip()


def main():
    assembled = read(BASE / 'assembled-review.json')
    for name, expected in assembled['inputHashes'].items():
        assert hashlib.sha256((BASE / name).read_bytes()).hexdigest() == expected, f'Stale assembly input: {name}'
    manifest = read(BASE / 'manifest.json')
    assert assembled['sourceFingerprint'] == manifest['sourceFingerprint'], 'Stale assembled source batch'
    source_paths = {row['file']: row['relativePath'] for row in manifest['files']}
    editorial = read(BASE / 'editorial-review.json')
    inventory = read(ROOT / 'content/private/inventory.json')
    module_inventory = next(module for module in inventory['modules'] if module['title'] == 'Pedo utm')
    public_catalog_bytes = (ROOT / 'src/content/catalog.json').read_bytes()
    original_baseline = BASE / 'public-catalog-before.json'
    baseline_path = BASE / 'public-catalog-baseline-current.json' if (BASE / 'public-catalog-baseline-current.json').exists() else original_baseline
    if not baseline_path.exists():
        baseline_path.write_bytes(public_catalog_bytes)
    assert baseline_path.read_bytes() == public_catalog_bytes, 'Public catalog changed: explicitly refresh baseline after reviewing its release'
    questions, changes = [], []
    for group in assembled['groups']:
        if group['status'] != 'ready-private':
            continue
        entry = group['representativeEntry']
        original = {'stem': entry['stem'], 'options': entry['options'], 'explanation': entry['explanation']}
        stem = clean(editorial['stems'].get(group['code'], entry['stem']))
        options = [{'id': group['questionId'] + '-' + option['label'].lower(), 'text': clean(option['text'])} for option in entry['options']]
        assert all(option['text'] for option in options)
        assert entry.get('correctLabel') in [option['label'] for option in entry['options']]
        explanation = [clean(text) for text in entry['explanation']]
        assert explanation and all(explanation)
        question = {'id': group['questionId'], 'blocks': [{'type': 'paragraph', 'text': stem}], 'options': options,
                    'correctOptionId': group['questionId'] + '-' + entry['correctLabel'].lower(),
                    'explanation': [{'type': 'paragraph', 'text': text} for text in explanation],
                    'references': [{'id': f'ref-{index + 1}', **reference} for index, reference in enumerate(entry['references'])],
                    'verification': 'verified',
                    'source': {'file': source_paths[entry['sourceFile']],
                               'location': entry['section'] + ', halaman PDF ' + ', '.join(map(str, entry['pages'])),
                               'originalNumber': str(entry['originalNumber']),
                               'originalKey': 'Tidak ditandai pada berkas' if group['representative'].startswith('p') else entry['correctLabel']}}
        questions.append(question)
        changes.append({'code': group['code'], 'reviewSignature': group['reviewSignature'], 'before': original,
                        'after': copy.deepcopy(question), 'note': editorial.get('notes', {}).get(group['code'])})
    module = {'id': module_inventory['id'], 'title': module_inventory['title'],
              'packages': [{'id': module_inventory['id'] + '-bank', 'title': 'Pedo utm',
                            'contentVersion': '0' * 64, 'questions': questions, 'approval': {'status': 'pending'}}]}
    draft = {'sourceInventoryHash': module_inventory['sourceHash'], 'module': module}
    write(BASE / 'draft-proposal.json', draft)
    write(BASE / 'editorial-ledger.json', changes)
    input_hashes = {**assembled['inputHashes'], 'editorial-review.json': hashlib.sha256((BASE / 'editorial-review.json').read_bytes()).hexdigest()}
    write(BASE / 'draft-state.json', {'questionCount': len(questions), 'status': 'pending-schema-hash-validation-and-approval',
                                    'inputHashes': input_hashes,
                                    'baselineFile': baseline_path.name,
                                    'proposalSha256': hashlib.sha256((BASE / 'draft-proposal.json').read_bytes()).hexdigest(),
                                    'catalogSha256Unchanged': hashlib.sha256(public_catalog_bytes).hexdigest(),
                                    'sourceInventoryHash': module_inventory['sourceHash'], 'imagesExported': 0})
    print(json.dumps({'questions': len(questions), 'approval': 'pending', 'imagesExported': 0, 'publicCatalogUnchanged': True}))


if __name__ == '__main__':
    main()
