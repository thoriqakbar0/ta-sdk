"""Keep only the submitted application, schema and stack as inert JSON."""
import hashlib
import json
from pathlib import Path
import re
import sys

lab = Path(sys.argv[1]).resolve()
dest = Path(__file__).resolve().parents[1] / 'evidence/submissions'
receipts = {}
for phase in ('base', 'change'):
    for i in range(1, 6):
        trial = f'a{i}'
        folder = lab / 'snapshots' / phase / trial
        data = json.loads((folder / 'receipt.json').read_text())
        source, omitted = {}, []
        for name, checksum in data['files'].items():
            path = (folder / name).resolve()
            if not path.is_relative_to(folder):
                raise ValueError('Unexpected path')
            body = path.read_bytes()
            if hashlib.sha256(body).hexdigest() != checksum:
                raise ValueError('Receipt mismatch')
            if re.fullmatch(r'[\w.-]+\.mjs', name) and re.search('test|verify|browser|check|probe|smoke|^dedup[.]mjs$', name):
                omitted.append(name)
                continue
            if not re.fullmatch(r'worker\.ts|alchemy\.run\.ts|migrations/[\w-]+\.sql', name):
                raise ValueError('Inspect unclassified source file ' + name)
            text = body.decode()
            if re.search(r"""(?i)\b(?:\w*(?:key|token|secret|password|passphrase))\s*[:=]\s*["'`][^"'`\n]{12,}['"`]|/tmp/|/root/|-----BEGIN |[a-zA-Z0-9+/_=-]{48,}""", text):
                raise ValueError('Check for local data in ' + trial + '/' + name)
            source[name] = text
        data.update(source=source, omitted=sorted(omitted), redactions=0)
        receipts[phase, trial] = data

for (phase, trial), data in receipts.items():
    (dest / phase).mkdir(parents=True, exist_ok=True)
    with (dest / phase / f'{trial}.json').open('x') as output:
        json.dump(data, output, ensure_ascii=False, indent=2)
        output.write('\n')
    print(phase, trial, len(data['source']), 'app files,', len(data['omitted']), 'scratch checks omitted')
