"""One local timed trial. Capture source only. Generated state and runtime secrets stay private."""
import argparse, hashlib, json, pathlib, shutil, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('lab',type=Path)
parser.add_argument('round',type=int)
parser.add_argument('phase',choices=['base','change'])
args = parser.parse_args()
cases = json.loads((root/'protocol/rounds.json').read_text())[args.round-1]
is_change = args.phase=='change'
budget = 90 if is_change else 210

def source_files(folder):
    for item in folder.iterdir():
        if item.name.startswith('.') or item.is_symlink() or item.name in ('node_modules','ta-sdk','_generated','dist','results','coverage','AGENTS.md','CLAUDE.md','README.md','BRIEF.md','package-lock.json','package.json','port','start.mjs','smoke.mjs','0000_auth.sql','tsconfig.json'): continue
        if item.is_dir(): yield from source_files(item)
        elif item.suffix in ('.ts','.js','.mjs','.tsx','.jsx','.html','.sql','.css','.json','.mts','.cts','.cjs'): yield item

def capture(name):
    folder = args.lab/'builders'/name
    target = args.lab/'snapshots'/args.phase/name
    target.mkdir(parents=True,exist_ok=False)
    begin = folder/('START2' if is_change else 'START')
    end = folder/('DONE2' if is_change else 'DONE')
    waiting = time.time()
    while not (begin.exists() and begin.stat().st_size):
        if time.time()-waiting>75: raise RuntimeError(f'{name} no start')
        time.sleep(.25)
    t=int(begin.read_text().strip())
    while time.time()<t+budget and not (end.exists() and end.stat().st_size): time.sleep(.2)
    finished=int(end.read_text()) if end.exists() and end.stat().st_size else None
    passed=finished is not None and 0<=finished-t<=budget
    meta=dict(trial=name,arm=cases[name],phase=args.phase,start=t,submitted=finished,budget=budget,withinBudget=passed,seconds=(finished-t if passed else budget),files={})
    for f in source_files(folder):
        rel=f.relative_to(folder)
        out=target/rel
        out.parent.mkdir(exist_ok=True,parents=True)
        if f.stat().st_mtime>t+budget+0.5:
            meta.setdefault('lateFiles',[]).append(str(rel))
            prev=args.lab/'snapshots'/'base'/name/rel
            if not is_change or not prev.exists():continue
            f=prev
        shutil.copyfile(f,out)
        meta['files'][str(rel)]=hashlib.sha256(out.read_bytes()).hexdigest()
    (target/'receipt.json').write_text(json.dumps(meta,indent=2)+'\n')
    if not is_change: shutil.copyfile(root/'protocol/change.md',folder/'CHANGE.md')
    print(name,args.phase,meta['seconds'],'submitted' if passed else 'cutoff',len(meta['files']),'source files',flush=True)

with ThreadPoolExecutor(max_workers=3) as pool:
    list(pool.map(capture,cases))
