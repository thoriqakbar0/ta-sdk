"""Fail when a package imports, or declares a dependency on, anything outside the exact allowed list.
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
def undeclarable(repo,allow):
    """SDK packages a package.json may not depend on. Only testing may be a development dependency."""
    bad=[]
    for manifest in sorted(Path(repo).glob("packages/*/package.json")):
        name=manifest.parent.name; own=f"packages/{name}/src"
        may={target.split("/")[1] for source,targets in allow.items() if source==own or source.startswith(own+"/") for target in targets}
        for field,deps in json.loads(manifest.read_text()).items():
            if not field.endswith("ependencies"): continue
            for dep in deps:
                if not dep.startswith("@ta-sdk/"): continue
                sdk=dep.split("/")[1]
                if sdk not in may-{name} and not (field=="devDependencies" and sdk=="testing"): bad.append((name,field,dep))
    return bad
if __name__=="__main__":
    allow=json.loads(Path(sys.argv[2] if len(sys.argv)>2 else Path(__file__).with_name("allowed-imports.json")).read_text())
    bad,unlisted,_=forbidden(sys.argv[1],allow)
    for a,b,x in bad: print(f"forbidden: {a} -> {b} at {x['file']}:{x['line']}")
    for p in unlisted: print("not in the allowed list:",p)
    declared=undeclarable(sys.argv[1],allow)
    for name,field,dep in declared: print(f"forbidden: packages/{name}/package.json {field} -> {dep}")
    failed=bool(bad or unlisted or declared)
    print("FAIL" if failed else "PASS"); sys.exit(failed)
