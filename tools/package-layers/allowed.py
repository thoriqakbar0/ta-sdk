"""Fail when a package imports anything outside the exact allowed list.
python3 allowed.py <repo> [allowed-imports.json]   exit 0 clean, 1 forbidden import or unlisted package"""
import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent/"scripts"))
import layers as L
def forbidden(repo,allow):
    repo=Path(repo).resolve(); c=L.load_config(repo/"layers.json",repo)
    files=L.source_files(repo,c["roots"],c.get("exclude",[]))
    _,graph,_=L.find_violations(repo,files,c,[])
    bad=[(a,b,e["examples"][0]) for (a,b),e in sorted(graph.items()) if b not in allow.get(a,[])]
    return bad,sorted(set(c["_layer_of"])-set(allow)),graph
if __name__=="__main__":
    allow=json.loads(Path(sys.argv[2] if len(sys.argv)>2 else Path(__file__).with_name("allowed-imports.json")).read_text())
    bad,unlisted,_=forbidden(sys.argv[1],allow)
    for a,b,x in bad: print(f"forbidden: {a} -> {b} at {x['file']}:{x['line']}")
    for p in unlisted: print("not in the allowed list:",p)
    print("FAIL" if bad or unlisted else "PASS"); sys.exit(bool(bad or unlisted))
