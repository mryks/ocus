"""Assemble the reviewed Pedo batch privately; never integrate or approve it.

Semantic groups and decisions are human-reviewed inputs, not fuzzy-match output.
Stable review codes survive source additions. Sources and GSM stay read-only.
"""
import hashlib
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'content/private/pedo-utm'


def read(name):
    return json.loads((BASE / name).read_text(encoding='utf-8'))


def write(name, value):
    (BASE / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def signature(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def main():
    entries = read('combined-ledger.json')['entries']
    by_id = {entry['uid']: entry for entry in entries}
    assert len(by_id) == len(entries), 'Duplicate occurrence IDs'
    config = read('grouping-review.json')
    inventory = read('index.json')
    sources = {row['file']: row for row in inventory}
    manifest = read('manifest.json')
    source_paths = {row['file']: row['relativePath'] for row in manifest['files']}
    assert len(source_paths) == len(manifest['files']), 'Ambiguous source basename'
    for name, source in sources.items():
        path = ROOT / 'modul' / config['module'] / source_paths[name]
        assert hashlib.sha256(path.read_bytes()).hexdigest() == source['sha256'], f'Source changed: {name}'
    for entry in entries:
        assert sources[entry['sourceFile']]['sha256'] == entry['sourceSha256'], 'Stale reviewed source'
    decisions = read('user-decisions.json')['decisions'] if (BASE / 'user-decisions.json').exists() else []
    assert len({decision['code'] for decision in decisions}) == len(decisions), 'Duplicate user decisions'
    assigned = set()
    groups = []
    for group in config['groups']:
        members = group['members']
        assert set(members) <= by_id.keys() and not assigned.intersection(members)
        assert group['representative'] in members
        assigned.update(members)
        groups.append(group)
    for entry in entries:
        if entry['uid'] not in assigned and entry['status'] != 'not-question':
            groups.append({'anchor': entry['uid'], 'members': [entry['uid']], 'representative': entry['uid'], 'basis': 'Single source target; no accepted duplicate match.'})
            assigned.add(entry['uid'])
    notes = [entry for entry in entries if entry['status'] == 'not-question']
    assert assigned.isdisjoint({entry['uid'] for entry in notes})
    assert len(assigned) + len(notes) == len(entries), 'Unaccounted source record'
    order = {entry['uid']: index for index, entry in enumerate(entries)}
    groups.sort(key=lambda group: min(order[uid] for uid in group['members']))
    registry_path = BASE / 'review-registry.json'
    registry = read('review-registry.json') if registry_path.exists() else {'schemaVersion': 1, 'records': []}
    known = {record['anchor']: record for record in registry['records']}
    next_number = max((int(record['code'][1:]) for record in registry['records']), default=0) + 1
    result = []
    for group in groups:
        anchor = group['anchor']
        if anchor not in known:
            record = {'anchor': anchor, 'code': f'P{next_number:03}', 'questionId': f'pedo-utm-q{next_number:04}'}
            next_number += 1
            registry['records'].append(record)
            known[anchor] = record
        record = known[anchor]
        representative = by_id[group['representative']]
        conflict = config['conflictHolds'].get(anchor)
        eligible = representative['status'] == 'ready' and representative.get('verification') == 'verified' and not conflict
        reasons = list(representative.get('issues', []))
        if conflict:
            reasons.append(conflict)
        if representative.get('needsCrossSourceConflictDecision') or representative.get('needsSourceToothReview'):
            eligible = False
            reasons.append('Unresolved source-review flag')
        review_signature = signature([by_id[uid] for uid in group['members']])
        decision = next((item for item in decisions if item['code'] == record['code']), None)
        status = 'ready-private' if eligible else 'hold'
        if decision:
            assert decision['reviewSignature'] == review_signature and decision['questionId'] == record['questionId'], 'Stale user decision'
            assert decision['members'] == group['members'], 'Decision scope changed'
            assert decision['decision'] == 'skip', 'Unhandled decision; needs explicit implementation'
            status = 'skip-user'
            reasons.append('Pengguna: ' + decision['userText'])
        result.append({**record, **group, 'status': status, 'reasons': reasons,
                       'reviewSignature': review_signature,
                       'representativeEntry': representative, 'occurrences': [by_id[uid] for uid in group['members']]})
    # A newly confirmed duplicate retires its code without assigning that code elsewhere.
    active_anchors = {group['anchor'] for group in groups}
    for prior in registry['records']:
        if prior.get('externalBatch'):
            continue  # Incremental overlays own these codes; this historical assembly must not retire them.
        if prior['anchor'] not in active_anchors:
            destination = next((group for group in result if prior['anchor'] in group['members']), None)
            assert destination, 'Retired registry entry has no explicit alias'
            prior['aliasOf'] = destination['code']
        else:
            prior.pop('aliasOf', None)
    write('review-registry.json', registry)
    summary = {'sourceOccurrencesReviewed': len(entries), 'notQuestions': len(notes), 'questionGroups': len(result),
               'additionalGroupedOccurrences': sum(len(group['members']) - 1 for group in result),
               'groupStatus': dict(Counter(group['status'] for group in result)),
               'publication': 'pending; no approval receipt or public integration', 'imagePermission': config['imagePermission']}
    input_names = ['combined-ledger.json', 'grouping-review.json', 'user-decisions.json']
    input_hashes = {name: hashlib.sha256((BASE / name).read_bytes()).hexdigest() for name in input_names if (BASE / name).exists()}
    write('assembled-review.json', {'schemaVersion': 1, 'inputHashes': input_hashes, 'sourceFingerprint': manifest['sourceFingerprint'], 'summary': summary, 'groups': result, 'notQuestions': notes})
    report = ['# Pedo utm — tinjauan batch awal', '', 'Hanya lokal; belum terintegrasi atau diterbitkan.', '',
              'Empat PDF soal (133 halaman) ditinjau. Sembilan PDF materi (650 halaman) diindeks; halaman relevan ditinjau, bukan klaim seluruh materi diverifikasi.', '',
              'Berkas -------.pdf dipakai sebagai bukti penanda dan varian; jumlah parser mentah bukan jumlah soal unik.', '',
              '```json', json.dumps(summary, ensure_ascii=False, indent=2), '```', '',
              '| Kode | Status | Kemunculan kurasi | Wakil | Alasan ditahan |', '|---|---|---:|---|---|']
    for group in result:
        e = group['representativeEntry']
        reason = '; '.join(group['reasons']).replace('|', '/')
        report.append(f"| {group['code']} | {group['status']} | {len(group['members'])} | {e['sourceFile']}, PDF {e['pages']}, no. {e['originalNumber']} | {reason} |")
    report.extend(['', 'Duplikat berarti pengelompokan skenario dan target yang sama; perbedaan kunci tetap tercatat dan tidak dihapus.',
                   'Kode P dan ID tidak dinomori ulang setelah keputusan atau penambahan sumber. Gambar memerlukan keputusan pengguna.'])
    report.extend(['', '## Cakupan berkas', '', '| Berkas | Halaman | Catatan kurasi |', '|---|---:|---|'])
    for source in inventory:
        if source['role'] != 'soal':
            continue
        occurrences = [entry for entry in entries if entry['sourceFile'] == source['file']]
        coverage = f'{len(occurrences)} entri ledger; termasuk catatan/fragmen, bukan jumlah soal unik.' if occurrences else 'Bukti penanda/varian pada dashes-linked-evidence.json; parser mentah tidak dipakai sebagai MCQ.'
        report.append(f"| {source['file']} | {source['pages']} | {coverage} |")
    (ROOT / 'reports/pedo-utm-review.md').write_text('\n'.join(report) + '\n', encoding='utf-8')
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    main()
