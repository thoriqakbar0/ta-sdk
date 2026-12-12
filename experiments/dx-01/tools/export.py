"""Export submissions as inert source data. Omit scratch checks and replace trial-only credentials."""
from pathlib import Path
import hashlib, json, re, sys
lab=Path(sys.argv[1])
root=Path(__file__).resolve().parents[1]
out=root/'evidence'/'submissions'
out.mkdir(exist_ok=True)
snapshot=lab/'snapshots'
def digest(b):return hashlib.sha256(b).hexdigest()
for phase in ['base','change']:
  for receipt in sorted((snapshot/phase).glob('*/receipt.json')):
    data=json.loads(receipt.read_text())
    blobs={}
    credentials=set()
    for name,checksum in data['files'].items():
      b=(receipt.parent/name).read_bytes()
      if digest(b)!=checksum:raise ValueError('receipt mismatch')
      if (re.search(r'(^|/|-)(?:test|smoke|verify|probe|check|validate)(?:\.|-|$)',name,re.I)
          or re.search(r'(?:\.log|\.test\.|\.spec\.)',name)):continue
      value=b.decode()
      for m in re.finditer(r"""(?i)\b(?:[a-z_$]*(?:key|token|secret|password|passphrase))\s*[:=]\s*["'`]([^"'`\n]{12,})['"`]""",value):
        credentials.add(m.group(1))
      for m in re.finditer(r"""["'`]([a-zA-Z0-9+/_=-]{36,})["'`]""",value):
        credentials.add(m.group(1))
      blobs[name]=value
    for index,key in enumerate(sorted(credentials),1):
      for name,value in blobs.items():blobs[name]=value.replace(key,f'__LOCAL_FIXTURE_{index}__')
    data['redactions']=len(credentials)
    data['omitted']=sorted(set(data['files'])-set(blobs))
    data['source']=blobs
    path=out/phase/(data['trial']+'.json')
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    print(phase,data['trial'],'placeholders',len(credentials),'omitted',data['omitted'])
