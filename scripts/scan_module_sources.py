"""Incremental read-only source inventory. Indexing is never clinical approval."""
import argparse
import hashlib
import json
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from pypdf import PdfReader

ROOT=Path(__file__).resolve().parents[1]
sha=lambda data:hashlib.sha256(data).hexdigest()
read=lambda p:json.loads(p.read_text(encoding='utf-8'))

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--module',required=True)
    parser.add_argument('--out',required=True)
    args=parser.parse_args()
    source=(ROOT/'modul'/args.module).resolve()
    assert source.parent==(ROOT/'modul').resolve() and source.is_dir(),'Module must be a direct source subfolder'
    target=(ROOT/args.out).resolve()
    assert target.is_relative_to((ROOT/'content/private').resolve()),'Inventory must remain private'
    target.mkdir(parents=True,exist_ok=True)
    manifest_path=target/'manifest.json'
    previous=read(manifest_path) if manifest_path.exists() else {'files':[]}
    old={r['relativePath']:r for r in previous['files']}
    rows=[]
    cache=target/'source-cache';cache.mkdir(exist_ok=True)
    for path in sorted(source.rglob('*')):
        if not path.is_file():continue
        assert not path.is_symlink() and path.resolve().is_relative_to(source),'Source links are not followed'
        rel=path.relative_to(source).as_posix();data=path.read_bytes();digest=sha(data)
        key=sha(rel.encode())[:16];before=old.get(rel)
        state='added' if before is None else 'unchanged' if before['sha256']==digest else 'changed'
        row={'relativePath':rel,'file':path.name,'key':key,'sha256':digest,'bytes':len(data),'role':rel.split('/')[0] if '/' in rel else 'unclassified','change':state,'processingStatus':'indexed-not-curated'}
        cached=cache/(key+'-'+digest[:16]+'.json')
        if cached.exists():document=read(cached)
        elif data.startswith(b'%PDF-'):
            reader=PdfReader(path)
            pages=[{'page':i+1,'text':page.extract_text() or ''} for i,page in enumerate(reader.pages)]
            document={'file':path.name,'relativePath':rel,'sha256':digest,'pages':pages,'status':'text-extracted-not-verified','limitations':'Position, color, handwriting, image content and table semantics require a separate visual review.'}
            cached.write_text(json.dumps(document,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        else:document={'pages':[],'status':'unsupported-format-needs-review'}
        row.update(pages=len(document['pages']),sparsePages=[p['page'] for p in document['pages'] if len(p['text'].strip())<80],cache=cached.relative_to(ROOT).as_posix() if cached.exists() else None)
        rows.append(row)
    current={r['relativePath'] for r in rows}
    removed=[{'relativePath':rel,'previousSha256':r['sha256'],'action':'record-missing-only;do-not-delete-approved-content'} for rel,r in old.items() if rel not in current]
    slug=re.sub('[^a-z0-9]+','-',unicodedata.normalize('NFKD',args.module).lower()).strip('-')[:48] or 'modul'
    module_id=slug+'-'+sha(args.module.encode())[:12]
    fingerprint=sha('\n'.join(r['relativePath']+'\0'+r['sha256'] for r in rows).encode())
    result={'schemaVersion':1,'moduleTitle':args.module,'moduleId':module_id,'scannedAt':datetime.now(timezone.utc).isoformat(),'sourceFingerprint':fingerprint,'previousFingerprint':previous.get('sourceFingerprint'),'files':rows,'missing':removed,'policy':'Partial batch. Future uploads are additive; unchanged hashes reuse extraction. Never infer verified/approved from an unchanged source. Do not delete original files, old decisions or published questions automatically.'}
    history=target/'manifest-history';history.mkdir(exist_ok=True)
    history_path=history/(fingerprint+'.json')
    if not history_path.exists():history_path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    manifest_path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'module':args.module,'moduleId':module_id,'files':len(rows),'added':sum(r['change']=='added' for r in rows),'changed':sum(r['change']=='changed' for r in rows),'unchanged':sum(r['change']=='unchanged' for r in rows),'missing':len(removed),'sourceFingerprint':fingerprint,'status':'indexed-not-curated'},ensure_ascii=False))

if __name__=='__main__':main()
