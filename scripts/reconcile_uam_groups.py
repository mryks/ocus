"""Apply privately reviewed target links; exact text may extend provenance only.

This does not choose keys, authorize publication, or accept fuzzy suggestions.
Context-dependent and illustrated prompts require explicit occurrence links.
"""
from collections import defaultdict
import re
import sys
import unicodedata
from index_module_materials import ROOT, read, write

BASE = ROOT / 'content/private/pedo-uam'


def exact_key(stem):
    # Keep +/-, decimals, tooth numbers and negation punctuation. Removing all
    # punctuation would equate a positive pulp test with a negative one.
    # Search-oriented cleanup may truncate a scenario at "rahang atas" or a
    # question mark. Automatic links must compare the complete literal content.
    text = unicodedata.normalize('NFKC', stem).replace('⁄', '/').lower()
    return tuple(re.findall(r'\d+(?:[.,/⁄]\d+)*|[^\W\d_]+|[+\-−<>≤≥=]', text))


def safe_standalone(stem):
    text = unicodedata.normalize('NFKC', stem)
    if len(re.sub(r'\W+', '', text)) < 35:
        return False
    if re.search(r'\b(?:gambar|foto|tang berikut|kasus di ?atas|pasien (?:ini|tersebut)|pada kasus tersebut)\b', text, re.I):
        return False
    if re.search(r'\b(?:kasus|pasien|budi|amir)\b', text, re.I) and not re.search(r'\b(?:Seorang|Anak|Pasien).*\b(?:usia|umur|tahun)\b', text, re.I):
        return False
    return True


def exact_question_key(entry):
    options = entry.get('options', [])
    if len(options) < 2:
        return None
    # Labels/order can differ between copies. The answer dimensions and option
    # content cannot: mg and ampoules represent different calculations.
    return (exact_key(entry['rawStem']),
            tuple(sorted(exact_key(option['text']) for option in options)))


def reconcile(entries, records, explicit):
    by = {e['uid']: e for e in entries}
    codes = {r['code']: r for r in records}
    assigned = {}
    for link in explicit:
        e = by[link['uid']]
        if 'sourceSignature' in link and e['exactStemOptionsSignature'] != link['sourceSignature']:
            raise ValueError('Changed reviewed source: ' + link['uid'])
        if link.get('rawReviewSignature') and e.get('rawReviewSignature') != link['rawReviewSignature']:
            raise ValueError('Changed literal reviewed source: ' + link['uid'])
        if link.get('sourceSha256') and e['sourceSha256'] != link['sourceSha256']:
            raise ValueError('Changed source PDF: ' + link['uid'])
        if link['code'] not in codes:
            raise ValueError('Unknown stable code: ' + link['code'])
        if link['uid'] in assigned and assigned[link['uid']]['code'] != link['code']:
            raise ValueError('Conflicting target links: ' + link['uid'])
        assigned[link['uid']] = link
    exact = defaultdict(set)
    for uid, link in assigned.items():
        key = exact_question_key(by[uid])
        if key is not None and safe_standalone(by[uid]['rawStem']):
            exact[key].add(link['code'])
    for e in entries:
        if e['uid'] in assigned or not safe_standalone(e['rawStem']):
            continue
        key = exact_question_key(e)
        candidates = exact.get(key, set()) if key is not None else set()
        if len(candidates) == 1:
            assigned[e['uid']] = {'uid': e['uid'], 'code': next(iter(candidates)),
                'sourceSignature': e['exactStemOptionsSignature'],
                'rawReviewSignature': e.get('rawReviewSignature'), 'sourceSha256': e['sourceSha256'],
                'basis': 'Complete stem and option-content multiset match an explicit reviewed link; clinical signs, numbers and units retained. No key decision.'}
    return list(assigned.values())


def main():
    ledger = read(BASE / 'provisional-ledger.json')
    registry = read(BASE / 'review-registry.json')
    explicit = read(BASE / 'accepted-core-links.json')['links']
    reviewed_path = BASE / 'reviewed-target-links.json'
    if reviewed_path.exists():
        explicit += read(reviewed_path)['links']
    links = reconcile(ledger['entries'], registry['records'], explicit)
    write(BASE / 'accepted-target-links.json', {'schemaVersion': 1,
        'sourceFingerprint': ledger['sourceFingerprint'], 'links': links,
        'scope': 'Provenance grouping only. No key verification, completeness guarantee, or publication approval.'})
    assigned = {link['uid'] for link in links}
    write(BASE / 'remaining-occurrence-review.json', {'sourceFingerprint': ledger['sourceFingerprint'],
        'entries': [{'uid': e['uid'], 'sourceFile': e['sourceFile'], 'pages': e['pages'],
            'structuralFlags': e['structuralFlags'], 'status': 'awaiting-target-or-boundary-review'}
            for e in ledger['entries'] if e['uid'] not in assigned]})
    print({'registeredTargets': len(registry['records']), 'linkedOccurrences': len(links),
        'remainingProvisionalOccurrences': len(ledger['entries']) - len(links)})


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
