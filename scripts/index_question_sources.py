"""Private incremental visual evidence for question PDFs, never approved keys.

Uses the existing native-text scanner and page cache helper. Materials are read
only through their existing index and are never re-extracted by this command.
"""
import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
import sys

from index_module_materials import ROOT, read, write, digest, page_work, locate_tesseract

FORMAT = 'question-source-evidence-v1'


def geometry(source, path, sha):
    if path.exists():
        result = read(path)
        if result.get('sourceSha256') == sha and result.get('format') == FORMAT:
            return result
    import pdfplumber
    records = []
    with pdfplumber.open(source) as pdf:
        for pn, page in enumerate(pdf.pages, 1):
            rectangles = [{k:r.get(k) for k in ('x0','top','x1','bottom','non_stroking_color','stroking_color')}
                          for r in page.rects]
            annotations = [{k:a.get(k) for k in ('x0','top','x1','bottom','contents','data')}
                           for a in page.annots or []]
            # Annotation raw PDF dictionaries may contain binary objects; keep
            # only text/coordinates and subtype, never serialize PDF internals.
            for a in annotations:
                a['subtype'] = str((a.pop('data', None) or {}).get('Subtype',''))
            lines = []
            for line in page.extract_text_lines(x_tolerance=1):
                chars = [c for c in line['chars'] if c['text'].strip()]
                yellow = [r for r in rectangles if isinstance(r['non_stroking_color'],(list,tuple))
                          and len(r['non_stroking_color'])==3 and r['non_stroking_color'][0]>.8
                          and r['non_stroking_color'][1]>.8 and r['non_stroking_color'][2]<.4]
                highlighted = [c for c in chars if any(r['x0']<= (c['x0']+c['x1'])/2 <=r['x1'] and
                               r['top']<=(c['top']+c['bottom'])/2<=r['bottom'] for r in yellow)]
                lines.append({**{k:line[k] for k in ('text','x0','top','x1','bottom')},
                              'yellowText':''.join(c['text'] for c in highlighted),
                              'yellowChars':len(highlighted),'totalChars':len(chars),
                              'boldChars':sum('bold' in c.get('fontname','').lower() for c in chars)})
            curves = [{k:c.get(k) for k in ('x0','top','x1','bottom','stroking_color','non_stroking_color')}
                      for c in page.curves]
            records.append({'page':pn,'width':page.width,'height':page.height,'lines':lines,
                            'rectangles':rectangles,'curves':curves,'annotations':annotations})
            page.close()
    result = {'format':FORMAT,'sourceSha256':sha,'pages':records,
              'status':'geometry-and-marker-candidates-not-verified-keys'}
    write(path,result)
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',required=True)
    parser.add_argument('--workers',type=int,default=3)
    args=parser.parse_args()
    target=(ROOT/args.out).resolve()
    assert target.is_relative_to((ROOT/'content/private').resolve())
    manifest=read(target/'manifest.json')
    source_root=(ROOT/'modul'/manifest['moduleTitle']).resolve()
    engine=locate_tesseract(); tessdata=ROOT/'tmp/ocr/tessdata'
    languages='ind+eng' if all((tessdata/(l+'.traineddata')).exists() for l in ('ind','eng')) else 'eng'
    tessdata=str(tessdata) if languages=='ind+eng' else None
    docs=[]; processed=reused=0
    for f in [f for f in manifest['files'] if f['role']=='soal']:
        source=(source_root/f['relativePath']).resolve()
        assert source.is_relative_to(source_root) and not source.is_symlink()
        assert digest(source.read_bytes())==f['sha256']
        same = next((d for d in docs if d['sha256']==f['sha256']), None)
        if same:
            docs.append({**f,'document':same['document'],'geometry':same['geometry'],
                         'duplicateFileOf':same['relativePath']})
            reused+=f['pages']
            print(f'Reused identical source bytes: {f["file"]}',flush=True)
            continue
        folder=target/'questions'/(f['key']+'-'+f['sha256'][:16])
        docfile=folder/'document.json'; geofile=folder/'geometry.json'
        if docfile.exists() and geofile.exists():
            doc=read(docfile)
            if doc.get('format')==FORMAT and doc['sourceSha256']==f['sha256'] and all((ROOT/p['render']).exists() for p in doc['pages']):
                reused+=len(doc['pages'])
                docs.append({**f,'document':docfile.relative_to(ROOT).as_posix(),'geometry':geofile.relative_to(ROOT).as_posix()})
                print(f'Reused: {f["file"]}',flush=True); continue
        geo=geometry(source,geofile,f['sha256'])
        native=read(ROOT/f['cache'])
        tasks=[(str(source),str(folder),p['page'],p['text'],engine,tessdata,languages) for p in native['pages']]
        pages=[]
        with ProcessPoolExecutor(max_workers=max(1,min(args.workers,4))) as pool:
            for future in as_completed([pool.submit(page_work,t) for t in tasks]):
                _,cached,page=future.result(); pages.append(page)
                reused+=int(cached); processed+=int(not cached)
                if len(pages)%15==0: print(f'{f["file"]}: {len(pages)}/{len(tasks)}',flush=True)
        pages.sort(key=lambda p:p['page'])
        write(docfile,{'format':FORMAT,'sourceSha256':f['sha256'],'pages':pages})
        from PIL import Image, ImageDraw
        for start in range(0,len(pages),12):
            contact=folder/f'contact/{start//12+1:03}.jpg'
            if contact.exists(): continue
            sheet=Image.new('RGB',(1800,1800),'#ddd'); draw=ImageDraw.Draw(sheet)
            for i,p in enumerate(pages[start:start+12]):
                with Image.open(ROOT/p['render']) as image:
                    image.thumbnail((440,560)); x=(i%4)*450+4; y=(i//4)*600+25
                    sheet.paste(image,(x,y)); draw.text((x,y-20),f'PDF {p["page"]}',fill='black')
            contact.parent.mkdir(parents=True,exist_ok=True); sheet.save(contact,quality=90)
        docs.append({**f,'document':docfile.relative_to(ROOT).as_posix(),'geometry':geofile.relative_to(ROOT).as_posix()})
        print(f'Complete: {f["file"]} ({len(pages)})',flush=True)
    summary={'files':len(docs),'pages':sum(f['pages'] for f in docs),'processedPages':processed,'reusedPages':reused}
    write(target/'question-source-index.json',{'format':FORMAT,'indexedAt':datetime.now(timezone.utc).isoformat(),
          'sourceFingerprint':manifest['sourceFingerprint'],'documents':docs,'summary':summary,
          'status':'private evidence only; source markers and OCR require human review'})
    print(summary)


if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf-8'); main()
