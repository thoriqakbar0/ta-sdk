"""Offline accounting check. Treat every submission as inert JSON, never as executable code."""
import hashlib
import json
from pathlib import Path
import statistics
import sys
from tempfile import TemporaryDirectory

sys.dont_write_bytecode = True
from summarize import summarize

if not __debug__:
    raise RuntimeError('Assertions are required')
root = Path(__file__).resolve().parents[1]
evidence = root / 'evidence'
def load(file):
    return json.loads((evidence / file).read_text())

def check_manifest(name):
    for line in (evidence / name).read_text().splitlines():
        expected, path = line.split('  ')
        assert hashlib.sha256((root / path).read_bytes()).hexdigest() == expected, path

def check():
    check_manifest('freeze.sha256')
    check_manifest('grader-current.sha256')
    initial = (evidence / 'grader-v1.sha256').read_text().splitlines()[0]
    assert initial == (evidence / 'grader-current.sha256').read_text().splitlines()[0]
    runs = load('ledger.json')
    summary = load('summary.json')
    ids = [row['id'] for row in summary['trials']]
    assert len(ids) == len(set(ids)) == 15
    assert len(list((evidence / 'submissions').glob('*/*.json'))) == 30
    with TemporaryDirectory() as directory:
        temp = Path(directory)
        for key, record in runs.items():
            dest = (temp / key).resolve()
            assert dest.is_relative_to(temp)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(json.dumps(record))
        for phase in ['base', 'change']:
            for name in ids:
                receipt = load(f'submissions/{phase}/{name}.json')
                assert receipt['trial'] == name and receipt['phase'] == phase
                assert receipt['budget'] == (210 if phase == 'base' else 90)
                assert receipt['withinBudget'] and not receipt.get('lateFiles')
                assert receipt['submitted'] - receipt['start'] == receipt['seconds']
                if phase == 'change':
                    assert receipt['start'] >= load(f'submissions/base/{name}.json')['submitted']
                assert set(receipt['files']) == set(receipt['source']) | set(receipt['omitted'])
                for filename, value in receipt['source'].items():
                    assert '..' not in Path(filename).parts and not Path(filename).is_absolute()
                    if '__LOCAL_FIXTURE_' not in value:
                        assert hashlib.sha256(value.encode()).hexdigest() == receipt['files'][filename]
                dest = temp / 'snapshots' / phase / name / 'receipt.json'
                dest.parent.mkdir(parents=True)
                dest.write_text(json.dumps(receipt))
                for family in ('scores/v1', 'scores/diagnostics', 'scores/session', 'replay/scores/replay', 'replay/scores/replica'):
                    result = runs[f'{family}/{phase}/{name}.json']
                    assert result['id'] == name and result['arm'] == receipt['arm']
                    assert result['phase'] == phase and 'evaluatorError' not in result
                    checks = result['checks']
                    assert all(c['status'] in ('passed','failed','blocked','inconclusive','missing') for c in checks.values())
                    assert result['score'] == sum(c['status']=='passed' for c in checks.values())
                    assert result['complete'] == (result['score'] == len(checks) and result['submitted'])
                assert runs[f'scores/upgrade/{name}.json']['id'] == name
        assert summarize(temp) == summary
    blind = load('blind.json')
    for arm, label in [('native','M'), ('prototype','R'), ('convex','K')]:
        assert blind[label]['summary'] == summary['arms'][arm]
        assert len(blind[label]['rounds']) == 5
    for family in ['replay','replica']:
        matched=0
        for phase in ['base','change']:
            for name in ids:
                rows=[runs[f'{prefix}/{phase}/{name}.json']['checks'] for prefix in ['scores/v1',f'replay/scores/{family}']]
                matched+=all(rows[1][i]['status']==c['status'] for i,c in rows[0].items())
        print(f'{family} reproduced each gate status in {matched}/30 snapshots')
    print('Verified the frozen inputs, 15 independent trials, 30 receipts, gate totals and medians.')

if __name__ == '__main__':
    check()
