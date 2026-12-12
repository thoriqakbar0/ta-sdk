"""Collect synthetic, machine-readable checks only. Never export app logs or browser content."""
import json
from pathlib import Path
import sys

lab = Path(sys.argv[1])
root = Path(__file__).resolve().parents[1]
out = root / 'evidence'
runs = {}
for directory in ['scores', 'replay/scores', 'audit']:
    for file in sorted((lab / directory).rglob('*.json')):
        key = str(file.relative_to(lab))
        data = json.loads(file.read_text())
        if any(token in json.dumps(data) for token in ('/tmp/', '/root/', 'http://', '@example.test', 'Bearer ')):
            raise ValueError('Unexpected private content in ' + key)
        runs[key] = data
for group in ['scores/v1', 'scores/diagnostics', 'scores/session', 'replay/scores/replay', 'replay/scores/replica']:
    assert sum(key.startswith(group + '/') for key in runs) == 30, group
assert sum(key.startswith('scores/upgrade/') for key in runs) == 15
(out / 'ledger.json').write_text(json.dumps(runs, indent=2) + '\n')
