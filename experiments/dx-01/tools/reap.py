"""Stop just the detached 'node front.mjs' groups left behind by Convex CLI on Linux."""
import os, signal, sys
from pathlib import Path

def reap(folder):
    expected=Path(folder).resolve()
    if not (expected/'front.mjs').is_file() or not (expected/'start.mjs').is_file():
        return
    for p in Path('/proc').glob('[0-9]*'):
        try:
            if (p/'cwd').resolve()!=expected:continue
            args=(p/'cmdline').read_bytes().rstrip(b'\0').split(b'\0')
            if (len(args)==2 and args[1]==b'front.mjs' and os.path.basename(args[0])==b'node'):
                os.kill(int(p.name),signal.SIGTERM)
                print('Stopped local frontend',expected.name,p.name)
        except (FileNotFoundError,ProcessLookupError,PermissionError):pass
if __name__=='__main__':
    for folder in sys.argv[1:]: reap(folder)
