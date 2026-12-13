"""Rebuild a two-file comparison of upstream production code for review only."""
import argparse
import difflib
import hashlib
import json
from pathlib import Path
import zipfile

here = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('archives', type=Path, help='directory populated with fetch.py')
parser.add_argument('output', type=Path, help='destination for a unified diff')
args = parser.parse_args()
specs = json.loads((here / 'sources.json').read_text())
files = ['includes/class-wc-payment-gateway-wcpay.php', 'includes/class-wc-payments-features.php']
versions = []
for key in ['woo-8.0.0', 'woo-8.0.1']:
    spec = specs[key]
    blob = args.archives / spec['name']
    if hashlib.sha256(blob.read_bytes()).hexdigest() != spec['sha256']:
        raise ValueError('Mismatched release package: ' + spec['name'])
    with zipfile.ZipFile(blob) as z:
        versions.append({f: z.read('woocommerce-payments/' + f).decode().splitlines(keepends=True) for f in files})
a, b = versions
delta = ''.join(line for f in files for line in difflib.unified_diff(a[f], b[f], 'a/' + f, 'b/' + f))
args.output.write_bytes(delta.encode())
print('Upstream WooPayments 8.0.0 to 8.0.1 · two PHP files · Automattic PR #9200')
print(hashlib.sha256(delta.encode()).hexdigest(), args.output)
