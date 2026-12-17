"""Project an explicitly requested public review catalog from private curation.

Only question text/options, source locators and approved image crops are exported.
No suggested source key, scientific verdict, private ledger or PDF is exported.
This does not approve any question for practice; that requires an administrator decision.
"""
import copy
import hashlib
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRIVATE = ROOT / 'content/private/question-review'


def read(name):
    return json.loads((PRIVATE / name).read_text(encoding='utf-8'))


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def polish(text):
    words = {'yg': 'yang', 'dgn': 'dengan', 'utk': 'untuk', 'drg': 'dokter gigi', 'tsb': 'tersebut', 'krn': 'karena', 'kpd': 'kepada', 'bbrp': 'beberapa', 'tersbut': 'tersebut', 'standart': 'standar'}
    text = re.sub(r'\b(' + '|'.join(words) + r')\b', lambda m: words[m.group().lower()], text, flags=re.I)
    text = re.sub(r'(\d)(bulan|tahun|kg|hari|kali)\b', r'\1 \2', text)
    return re.sub(r'\s+', ' ', text).strip()


def main():
    gsm, pedo = read('gsm-candidates.json'), read('pedo-candidates.json')
    by_module = {}
    edits = []
    inputs = [(entry, entry['source'], bool(entry.get('needsCompletion'))) for entry in gsm['candidates']]
    inputs += [(entry['public'], entry['source'], entry['public'].get('reviewCategory') == 'wording-review') for entry in pedo['entries']]
    for original, source, incomplete in inputs:
        module_id = original['moduleId']
        module = by_module.setdefault(module_id, {'id': module_id, 'title': original['moduleTitle'], 'questions': []})
        blocks = copy.deepcopy(original['blocks'])
        for block in blocks:
            if block['type'] == 'paragraph':
                block['text'] = polish(block['text'])
        options = [{'id': option['id'], 'text': polish(option['text'])} for option in original['options']]
        issue = 'wording-review' if incomplete else 'incomplete-options' if len(options) < 2 else 'image-review' if any(block['type'] == 'image' for block in blocks) else 'answer-review'
        display_codes = [original['code'], *original.get('aliases', [])]
        question = {'id': original['id'], 'code': ' / '.join(dict.fromkeys(display_codes)), 'blocks': blocks, 'options': options, 'issue': issue,
                    'source': {key: source[key] for key in ['file', 'location', 'originalNumber']}}
        actual_source = (ROOT / 'modul' / module['title'] / source['file']).resolve()
        assert actual_source.is_relative_to((ROOT / 'modul' / module['title']).resolve()) and actual_source.is_file(), 'Invalid source locator'
        question['version'] = digest(question)
        module['questions'].append(question)
        edits.append({'code': question['code'], 'before': original['blocks'], 'after': blocks})
    modules = list(by_module.values())
    uam_overlay = PRIVATE / 'pedo-uam-overlay.json'
    if uam_overlay.exists():
        uam = json.loads(uam_overlay.read_text(encoding='utf-8'))
        assert uam['id'] == 'pedo-uam-c5afc7e6c2a4' and uam['title'] == 'Pedo UAM'
        assert uam['id'] not in by_module
        for question in uam['questions']:
            assert set(question) <= {'id', 'code', 'blocks', 'options', 'issue', 'source', 'version', 'replacesQuestionId'}
            assert question['version'] == digest({k: v for k, v in question.items() if k != 'version'})
            source_file = ROOT / 'modul' / 'Pedo UAM' / question['source']['file']
            assert source_file.resolve().is_relative_to((ROOT / 'modul/Pedo UAM').resolve()) and source_file.is_file()
        modules.append(uam)
    overlay_path = PRIVATE / 'jopin-review-overlay.json'
    if overlay_path.exists():
        for item in json.loads(overlay_path.read_text(encoding='utf-8'))['questions']:
            module = by_module[item['moduleId']]
            original = item['question']
            question = {key: copy.deepcopy(original[key]) for key in ['id', 'code', 'blocks', 'options', 'issue', 'source']}
            if 'replacesQuestionId' in original:
                question['replacesQuestionId'] = original['replacesQuestionId']
            actual_source = (ROOT / 'modul' / module['title'] / question['source']['file']).resolve()
            assert actual_source.is_relative_to((ROOT / 'modul' / module['title']).resolve()) and actual_source.is_file()
            question['version'] = digest(question)
            assert question['id'] not in {q['id'] for q in module['questions']}
            module['questions'].append(question)
    catalog = {'schemaVersion': 1, 'modules': modules}
    practice = json.loads((ROOT / 'src/content/catalog.json').read_text(encoding='utf-8'))
    active_ids = {q['id'] for m in practice['modules'] for p in m['packages'] for q in p['questions']}
    questions = [q for m in modules for q in m['questions']]
    # Published entries retain their discussion identity and suggestions; the API marks them active.
    promoted = active_ids.intersection(q['id'] for q in questions)
    assert len({q['id'] for q in questions}) == len(questions)
    for asset in pedo['assets']:
        src = (ROOT / asset['stagingPath']).resolve()
        target = (ROOT / asset['targetPath']).resolve()
        assert src.is_relative_to(PRIVATE.resolve()) and target.is_relative_to((ROOT / 'public/assets/content').resolve())
        assert hashlib.sha256(src.read_bytes()).hexdigest() == asset['sha256']
        assert any(block.get('src') == asset['src'] for q in questions for block in q['blocks'])
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)
    (ROOT / 'src/content/question-review.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (PRIVATE / 'editorial-ledger.json').write_text(json.dumps(edits, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    summary = {'purpose': 'Public feedback, not approved practice questions', 'modules': {m['title']: len(m['questions']) for m in modules},
               'images': len(pedo['assets']), 'questionCatalogHash': digest(catalog),
               'authorization': 'User requested skipped and held questions for GSM and Pedo separately, public suggestions, and direct activation only after an administrator decision. All Pedo images explicitly authorized.',
               'excluded': {'GSM': gsm.get('summary'), 'Pedo': pedo.get('exclusions')}, 'promotedQuestionIds': sorted(promoted), 'sourceKeysExported': 0}
    (PRIVATE / 'publication-projection.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({key: summary[key] for key in ['modules', 'images', 'questionCatalogHash', 'sourceKeysExported']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
