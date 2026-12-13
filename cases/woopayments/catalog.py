"""Build the small, historical release index from the official GitHub feed."""
import json
import subprocess
import sys
from pathlib import Path

API = 'https://api.github.com/repos/Automattic/woocommerce-payments/releases'
START = '2024-07-15T00:00:00Z'
END = '2024-07-31T23:59:59Z'


def read_pages():
    if len(sys.argv) > 1:
        for filename in sys.argv[1:]:
            yield json.loads(Path(filename).read_text())
        return
    for page in range(1, 21):
        url = f'{API}?per_page=100&page={page}'
        rows = json.loads(subprocess.check_output(
            ['curl', '--proto', '=https', '-fsS', '--max-time', '45', '--retry', '2', url]))
        if not rows:
            break
        yield rows
        if max(r['created_at'] for r in rows) < START:
            break


def project(row):
    archive = next((a for a in row['assets'] if a['name'] == 'woocommerce-payments.zip'), None)
    return dict(id=row['id'], tag=row['tag_name'], publishedAt=row['published_at'],
                prerelease=row['prerelease'], releaseUrl=row['html_url'],
                archive=archive and dict(url=archive['browser_download_url'], size=archive['size']))


if __name__ == '__main__':
    records = {r['id']: project(r) for rows in read_pages() for r in rows
               if not r['draft'] and START <= (r['published_at'] or '') <= END}
    if not records:
        raise RuntimeError('No public release records for the selected historical window')
    print(json.dumps(dict(api=API, start=START, end=END,
                          releases=sorted(records.values(), key=lambda r: (r['publishedAt'], r['id']))), indent=2))
