"""Fetch six immutable inputs by known name, with no login or WP account."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import subprocess
import sys

def fetch(spec):
    name = spec['name']
    path = folder/name
    if not path.is_file():
        tmp = path.with_suffix(path.suffix+'.partial')
        subprocess.run(['curl','--proto','=https','--proto-redir','=https','--fail','-LsS',
                        '--retry','2','--max-time','120',spec['url'],'-o',str(tmp)],check=True)
        candidate = tmp
    else:
        candidate = path
    digest = hashlib.sha256(candidate.read_bytes()).hexdigest()
    if spec['size'] != candidate.stat().st_size or digest != spec['sha256']:
        raise ValueError('Archive does not match sources.json: '+name)
    if path != candidate:
        candidate.rename(path)
    print('Verified',name,flush=True)

if __name__ == '__main__':
    folder = Path(sys.argv[1]) if len(sys.argv)>1 else Path('/downloads')
    folder.mkdir(parents=True,exist_ok=True)
    sources = json.loads(Path(__file__).with_name('sources.json').read_text())
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(fetch, sources.values()))
