"""Private incremental material index. Never generates questions, keys, or approval.

First run: scan_module_sources.py --module NAME --out content/private/SLUG
Then: index_module_materials.py --out content/private/SLUG [--query WORDS]
Uses local PDFium, Pillow, and optional Tesseract; unchanged hashes reuse work.
"""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime, timezone
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
FORMAT = 'material-index-v1'
RENDER_EDGE = 1800
TOPICS = {
    'ssc': r'\bssc\b|stainless|stanless|mahkota|crown|crimp|kontur',
    'pulpa-sulung': r'pulpo|pulpek|pulpec|pulpa|pulpal|formokresol|formocresol|endo',
    'pulpa-permanen-muda': r'apex|apeks|apikal|apical|revaskular|revascular|regenerat|permanen muda|immature|mta|biodentine',
    'bedah-anestesi': r'bedah|anest|anast|ekstraksi|pencabutan|tang|forceps|dosis|dosage|analgesi',
    'bedah-jaringan-lunak': r'frenekt|frenot|mukokel|mucocele|ranula|kista|cyst|riga|fibroma|biops|operc|gingive',
    'space-maintainer': r'space|penahan ruang|distal shoe|band.?and.?loop|nance|lingual arch|prematur|premature',
    'trauma': r'trauma|avuls|replant|luksasi|luxation|fraktur|fractur|concussion|konkusi|subluks|intrusi|intrusion|ekstrusi|extrusion',
    'rujukan': r'rujuk|referr|horizontal|horisontal|vertikal|vertical|tanggung.?jawab|kompetensi',
}

def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))

def write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + '.writing')
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temp.replace(path)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def normalized(text):
    return re.sub(r'\W+', ' ', unicodedata.normalize('NFKC', text).lower()).strip()

def locate_tesseract():
    candidates = [shutil.which('tesseract'), r'C:\Program Files\Tesseract-OCR\tesseract.exe']
    for path in candidates:
        if path and Path(path).is_file():
            return str(path)
    return None


def parse_tesseract_tsv(output):
    """Tesseract uses literal quote tokens, not CSV-quoted text fields."""
    words = []
    lines = defaultdict(list)
    for row in csv.DictReader(io.StringIO(output), delimiter='\t', quoting=csv.QUOTE_NONE):
        text = (row.get('text') or '').strip()
        if not text:
            continue
        confidence = float(row['conf'])
        words.append({'text': text, 'confidence': round(confidence, 2),
                      'boxPixelsTopLeft': [int(row[k]) for k in ('left', 'top', 'width', 'height')]})
        lines[(row['block_num'], row['par_num'], row['line_num'])].append(text)
    return words, '\n'.join(' '.join(line) for line in lines.values())

def page_work(task):
    import pypdfium2 as pdfium
    source, folder, number, native, engine, tessdata, languages = task
    folder = Path(folder)
    page_json = folder / f'pages/{number:04}.json'
    render = folder / f'render/{number:04}.jpg'
    if page_json.exists() and render.exists():
        record = read(page_json)
        if record.get('format') == FORMAT:
            return number, True, record
    document = pdfium.PdfDocument(source)
    page = document[number - 1]
    width, height = page.get_size()
    images = []
    for obj in page.get_objects():
        if obj.type != pdfium.raw.FPDF_PAGEOBJ_IMAGE:
            continue
        try:
            data = bytes(obj.get_data())
            pixels = obj.get_px_size()
            bounds = obj.get_bounds()
            images.append({'assetId': 'img-' + digest(data), 'encodedBytes': len(data), 'pixels': list(pixels),
                           'boundsPdfBottomLeft': [round(v, 3) for v in bounds]})
        except Exception as error:
            images.append({'error': type(error).__name__, 'action': 'Use page render for an exact visible crop'})
    bitmap = page.render(scale=RENDER_EDGE / max(width, height))
    image = bitmap.to_pil().convert('RGB')
    render.parent.mkdir(parents=True, exist_ok=True)
    image.save(render, quality=90)
    ocr_text = ''
    ocr_words = []
    ocr_status = 'not-needed-native-text'
    # Images may contain most of the slide even when an annotation supplies native text.
    if images or len(native.strip()) < 100:
        if not engine:
            ocr_status = 'engine-unavailable'
        else:
            temporary = folder / f'pages/{number:04}-ocr-input.png'
            temporary.parent.mkdir(parents=True, exist_ok=True)
            image.save(temporary)
            try:
                args = [engine, str(temporary), 'stdout', '-l', languages, '--psm', '3', '-c', 'tessedit_create_tsv=1']
                if tessdata:
                    args.extend(['--tessdata-dir', tessdata])
                env = {**os.environ, 'OMP_THREAD_LIMIT': '1'}
                result = subprocess.run(args, capture_output=True, text=True, encoding='utf-8', timeout=120, env=env)
                if result.returncode:
                    raise RuntimeError(result.stderr[:300])
                ocr_words, ocr_text = parse_tesseract_tsv(result.stdout)
                ocr_status = 'ocr-search-assist-unverified'
            except Exception as error:
                ocr_status = 'failed-' + type(error).__name__
            finally:
                temporary.unlink(missing_ok=True)
    combined = native.strip() + ('\n[OCR - unverified]\n' + ocr_text if ocr_text else '')
    text_norm = normalized(combined)
    confident = [w['confidence'] for w in ocr_words if w['confidence'] >= 0]
    page_data = {'format': FORMAT, 'page': number, 'widthPoints': width, 'heightPoints': height,
                 'render': render.relative_to(ROOT).as_posix(), 'renderPixels': [image.width, image.height],
                 'renderPixelHash': digest(image.tobytes()), 'nativeText': native, 'nativeTextHash': digest(native.encode()),
                 'ocrText': ocr_text, 'ocrStatus': ocr_status, 'ocrWords': ocr_words,
                 'meanOcrConfidence': round(sum(confident) / len(confident), 2) if confident else None,
                 'lowConfidenceWords': sum(w['confidence'] < 60 for w in ocr_words), 'imageObjects': images,
                 'topicTags': [tag for tag, pattern in TOPICS.items() if re.search(pattern, text_norm)],
                 'headingCandidates': [re.sub(r'\s+', ' ', line).strip() for line in combined.splitlines() if 4 <= len(line.strip()) <= 150][:6],
                 'needsVisualTextCheck': len(native.strip()) < 80,
                 'clinicalVerification': 'not-performed; evaluate relevant claims when matching real questions'}
    write(page_json, page_data)
    page.close(); document.close()
    return number, False, page_data

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', required=True)
    parser.add_argument('--workers', type=int, default=3)
    parser.add_argument('--query', nargs='+')
    args = parser.parse_args()
    target = (ROOT / args.out).resolve()
    assert target.is_relative_to((ROOT / 'content/private').resolve())
    manifest = read(target / 'manifest.json')
    source_root = (ROOT / 'modul' / manifest['moduleTitle']).resolve()
    assert source_root.parent == (ROOT / 'modul').resolve()
    if args.query:
        terms = [normalized(t) for t in args.query]
        index = read(target / 'material-index.json')
        matches = []
        for document in index['documents']:
            for page in read(ROOT / document['cache'])['pages']:
                # Older cached OCR with literal quote tokens may contain TSV
                # rows swallowed by a CSV quote parser. Preserve that cache;
                # native text and the existing render remain trustworthy evidence.
                assist = '' if '\t' in page['ocrText'] else page['ocrText']
                text = normalized(page['nativeText'] + '\n' + assist)
                score = sum(text.count(t) for t in terms if t)
                if score:
                    matches.append({'file': document['file'], 'page': page['page'], 'score': score,
                                    'headings': page['headingCandidates'][:3], 'cache': document['cache'], 'render': page['render'],
                                    'cachedOcrQuarantined': '\t' in page['ocrText']})
        print(json.dumps(sorted(matches, key=lambda r: r['score'], reverse=True)[:30], ensure_ascii=False, indent=2))
        return
    engine = locate_tesseract()
    tessdata = ROOT / 'tmp/ocr/tessdata'
    if (tessdata / 'ind.traineddata').exists() and (tessdata / 'eng.traineddata').exists():
        languages = 'ind+eng'; tessdata = str(tessdata)
    else:
        languages = 'eng'; tessdata = None
    documents = []
    processed = cached_count = 0
    files = [f for f in manifest['files'] if f['role'] == 'materi']
    for file in files:
        source = (source_root / file['relativePath']).resolve()
        assert source.is_relative_to(source_root) and not source.is_symlink()
        assert digest(source.read_bytes()) == file['sha256'], 'Scan source changes first'
        folder = target / 'materials' / (file['key'] + '-' + file['sha256'][:16])
        document_file = folder / 'document.json'
        if document_file.exists():
            doc = read(document_file)
            if doc.get('format') == FORMAT and doc.get('sourceSha256') == file['sha256'] and all((ROOT / p['render']).exists() for p in doc['pages']):
                cached_count += len(doc['pages'])
                documents.append({'file': file['file'], 'relativePath': file['relativePath'], 'key': file['key'], 'sha256': file['sha256'], 'pageCount': len(doc['pages']), 'cache': document_file.relative_to(ROOT).as_posix()})
                print(json.dumps({'file': file['file'], 'pages': len(doc['pages']), 'action': 'reused-document-cache'}, ensure_ascii=False), flush=True)
                continue
        extraction = read(ROOT / file['cache'])
        folder.mkdir(parents=True, exist_ok=True)
        tasks = [(str(source), str(folder), p['page'], p['text'], engine, tessdata, languages) for p in extraction['pages']]
        pages = []
        with ProcessPoolExecutor(max_workers=max(1, min(args.workers, 4))) as pool:
            for future in as_completed([pool.submit(page_work, task) for task in tasks]):
                number, reused, data = future.result()
                pages.append(data)
                if reused: cached_count += 1
                else: processed += 1
                if len(pages) % 15 == 0 or len(pages) == len(tasks):
                    print(json.dumps({'file': file['file'], 'completed': len(pages), 'pages': len(tasks)}, ensure_ascii=False), flush=True)
        pages.sort(key=lambda p: p['page'])
        doc = {'format': FORMAT, 'sourceFile': file['file'], 'sourceRelativePath': file['relativePath'], 'sourceSha256': file['sha256'],
               'createdAt': datetime.now(timezone.utc).isoformat(), 'ocrEngine': 'local Tesseract, psm3, ' + languages,
               'purpose': 'Search and image/source provenance; not clinical verification or a question bank.', 'pages': pages}
        write(document_file, doc)
        # Overview sheets are cached beside the full-size page renders.
        from PIL import Image, ImageDraw
        for start in range(0, len(pages), 12):
            contact = folder / f'contact/{start // 12 + 1:03}.jpg'
            if contact.exists(): continue
            sheet = Image.new('RGB', (1800, 1420), '#e7e7e7')
            draw = ImageDraw.Draw(sheet)
            for j, page in enumerate(pages[start:start + 12]):
                image = Image.open(ROOT / page['render']).convert('RGB')
                image.thumbnail((440, 430))
                x = (j % 4) * 450 + 4; y = (j // 4) * 470 + 28
                sheet.paste(image, (x, y)); draw.text((x, y - 22), f'PDF {page["page"]}', fill='black')
            contact.parent.mkdir(parents=True, exist_ok=True); sheet.save(contact, quality=91)
        documents.append({'file': file['file'], 'relativePath': file['relativePath'], 'key': file['key'], 'sha256': file['sha256'], 'pageCount': len(pages), 'cache': document_file.relative_to(ROOT).as_posix()})
    assets = defaultdict(list); duplicate_pages = defaultdict(list); topic_pages = defaultdict(list)
    ocr_status = Counter(); native_sparse = 0
    for document in documents:
        for page in read(ROOT / document['cache'])['pages']:
            location = {'file': document['file'], 'sourceSha256': document['sha256'], 'page': page['page'], 'render': page['render']}
            duplicate_pages[page['renderPixelHash']].append(location)
            ocr_status[page['ocrStatus']] += 1
            native_sparse += page['needsVisualTextCheck']
            for image in page['imageObjects']:
                if 'assetId' in image: assets[image['assetId']].append({**location, **image})
            for tag in page['topicTags']: topic_pages[tag].append(location)
    index = {'format': FORMAT, 'moduleId': manifest['moduleId'], 'moduleTitle': manifest['moduleTitle'], 'indexedAt': datetime.now(timezone.utc).isoformat(),
             'sourceFingerprint': manifest['sourceFingerprint'], 'materialFingerprint': digest('\n'.join(d['relativePath'] + '\0' + d['sha256'] for d in documents).encode()),
             'documents': documents, 'summary': {'files': len(documents), 'pages': sum(d['pageCount'] for d in documents),
             'nativeSparsePages': native_sparse, 'ocrStatusCounts': dict(ocr_status), 'imageObjects': sum(len(v) for v in assets.values()),
             'uniqueEncodedImages': len(assets), 'duplicateRenderedPageGroups': sum(len(v) > 1 for v in duplicate_pages.values())},
             'topicPages': dict(topic_pages), 'clinicalVerification': 'pending-question-specific-verification',
             'futureWork': 'Run scanner to discover new files, reuse this material index by unchanged SHA256, process only new question files; inspect relevant original pages when curating keys.'}
    write(target / 'material-index.json', index)
    write(target / 'image-index.json', {'format': FORMAT, 'assets': [{'assetId': k, 'occurrences': v} for k, v in assets.items()], 'note': 'Encoded image hashes identify bytes, not clinical identity. Placements and page render preserve context. Approval is recorded separately.'})
    write(target / 'duplicate-pages.json', {'format': FORMAT, 'groups': [{'renderPixelHash': k, 'occurrences': v} for k, v in duplicate_pages.items() if len(v) > 1], 'note': 'Exact rendered-page duplicates only; related lecture content is not discarded.'})
    write(target / 'last-material-index-run.json', {'ranAt': datetime.now(timezone.utc).isoformat(), 'processedPages': processed, 'reusedPages': cached_count, 'summary': index['summary']})
    print(json.dumps({'processedPages': processed, 'reusedPages': cached_count, **index['summary']}, ensure_ascii=False), flush=True)

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
