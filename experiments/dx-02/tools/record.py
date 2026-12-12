"""Observe marker timing independently. The original capture script freezes each submission."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from subprocess import Popen
import sys
import time

lab = Path(sys.argv[1]).resolve()
phase = sys.argv[2]
rounds = [int(number) for number in sys.argv[3:]]
if phase not in ('base', 'change') or not rounds or not set(rounds) <= {1,2,3,4,5}:
    raise ValueError('Usage: record.py LAB base|change ROUND [ROUND ...]')


def observe(number):
    trial = f'a{number}'
    folder = lab / 'builders' / trial
    suffix = '2' if phase == 'change' else ''
    start = folder / ('START' + suffix)
    done = folder / ('DONE' + suffix)
    budget = 90 if suffix else 210
    observed = lab / 'observations' / phase
    observed.mkdir(parents=True, exist_ok=True)
    if start.exists() or done.exists():
        raise ValueError(f'{trial} already started')
    deadline = time.monotonic() + 180
    print(f'{phase} {trial} ready', flush=True)
    while not (start.is_file() and start.stat().st_size):
        if time.monotonic() >= deadline:
            raise TimeoutError(trial)
        time.sleep(.05)
    begin = time.monotonic()
    capture = Popen([sys.executable, str(lab/'evaluator/tools/capture.py'), str(lab), str(number), phase])
    while time.monotonic() < begin + budget and not (done.is_file() and done.stat().st_size):
        if capture.poll() is not None:
            break
        time.sleep(.05)
    elapsed = round(time.monotonic() - begin, 2)
    if capture.wait(timeout=10) != 0:
        raise RuntimeError(f'{trial} capture failed')
    receipt = json.loads((lab/'snapshots'/phase/trial/'receipt.json').read_text())
    result = dict(trial=trial, phase=phase, observedSeconds=elapsed,
                  markerSeconds=receipt['seconds'], withinBudget=receipt['withinBudget'])
    with (observed/(trial+'.json')).open('x') as f:
        json.dump(result, f, indent=2)
    print(result, flush=True)


with ThreadPoolExecutor(max_workers=3) as pool:
    list(pool.map(observe, rounds))
