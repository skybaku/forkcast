"""Run only inside the disposable Debian container or an Archil fork."""
import contextlib
import hashlib
import http.client
import http.cookies
import json
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess as sp
import sys
import tempfile
import time
import urllib.parse as url
import zipfile

CASE = Path('/case')
LAB = Path('/lab')
DB = LAB / 'data'
SITE = LAB / 'site'
PLUGINS = SITE / 'wp-content/plugins'
PAY = PLUGINS / 'woocommerce-payments'
OUT = LAB / 'reports'
SOCK = str(LAB / 'mysql.sock')
PHP = ['php', '-d', 'display_errors=0', '-d', 'log_errors=1', '-d', 'error_log=/lab/php-errors.log',
       '-d', 'memory_limit=512M', '-d', 'sendmail_path=/bin/true', '-d', 'opcache.enable_cli=0']
HOST = '127.0.0.1'
PORT = 8765
SOURCES = json.loads((CASE / 'sources.json').read_text())


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run(*args, **kwargs):
    return sp.run(args, check=True, stdout=sp.PIPE, timeout=120, **kwargs).stdout.decode('utf-8')


def dump(dest, x):
    dest.write_text(json.dumps(x, indent=2, ensure_ascii=False) + '\n')


def source(key):
    spec = SOURCES[key]
    path = Path('/downloads') / spec['name']
    require(path.stat().st_size == spec['size'] and sha(path.read_bytes()) == spec['sha256'], 'Bad archive ' + key)
    return path


def sql(command):
    return run('mariadb', '--no-defaults', '--protocol=SOCKET', '--socket='+SOCK, '-uroot', '-BN',
               input=(command+';\n').encode()).strip()


def site(*args):
    out = run(*PHP, CASE / 'site.php', *args, cwd=SITE)
    result = next((v[8:] for v in out.splitlines() if v.startswith('FC_JSON=')), None)
    require(result is not None, 'WordPress action failed: '+args[0])
    return json.loads(result)


@contextlib.contextmanager
def process(log, args, ready):
    with (LAB / log).open('ab') as f:
        proc = sp.Popen(args, stdout=f, stderr=sp.STDOUT)
        try:
            for _ in range(180):
                require(proc.poll() is None, 'Unexpected exit: '+args[0])
                if ready():
                    break
                time.sleep(.1)
            else:
                raise RuntimeError('Timeout starting '+args[0])
            yield
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=20)
                except sp.TimeoutExpired:
                    proc.kill()
                    proc.wait()
                    raise


def socket_ready():
    if not Path(SOCK).exists():
        return False
    try:
        return sql('SELECT 1') == '1'
    except sp.CalledProcessError:
        return False


def database():
    return process('mariadb.log', ['mariadbd', '--no-defaults', '--user=root', '--datadir='+str(DB),
        '--skip-networking', '--socket='+SOCK, '--pid-file=/lab/mariadb.pid', '--innodb-buffer-pool-size=96M'],
        socket_ready)


def web_ready():
    try:
        with socket.create_connection((HOST, PORT), timeout=1):
            return True
    except OSError:
        return False


def web():
    return process('web.log', [*PHP, '-S', HOST + ':' + str(PORT), '-t', str(SITE)], web_ready)


def change_plugin(key):
    # Replace only the plugin's directory. The site, media and database stay in place.
    require(key in SOURCES and key.startswith('woo-'), 'Unknown release')
    with tempfile.TemporaryDirectory(dir=LAB) as tmp:
        run('unzip', '-q', source(key), '-d', tmp)
        new = Path(tmp) / PAY.name
        require((new / 'woocommerce-payments.php').is_file(), 'Missing entry point')
        previous = Path(tmp) / 'previous'
        if PAY.exists():
            PAY.rename(previous)
        try:
            new.rename(PAY)
        except Exception:
            if previous.exists():
                previous.rename(PAY)
            raise


def prepare():
    require(not LAB.exists(), 'Expected a fresh disposable machine')
    LAB.mkdir()
    OUT.mkdir()
    SITE.mkdir()
    for key in SOURCES:
        source(key)
    print('Verified release artifacts', flush=True)
    run('tar', '--no-same-owner', '-xzf', source('wp'), '--strip-components=1', '-C', SITE)
    shutil.copyfile(CASE / 'wp-config.php', SITE / 'wp-config.php')
    for key in ('wc', 'paypal'):
        run('unzip', '-q', source(key), '-d', PLUGINS)
    change_plugin('woo-7.9.2')
    run('mariadb-install-db', '--no-defaults', '--datadir='+str(DB), '--skip-test-db', '--user=root',
        '--auth-root-authentication-method=socket')
    secret = secrets.token_hex(24)
    (LAB/'db-secret').write_text(secret)
    (LAB/'db-secret').chmod(0o600)
    with database():
        sql("CREATE DATABASE forkcast CHARACTER SET utf8mb4; CREATE USER 'forkcast'@'localhost' IDENTIFIED BY '" +
            secret + "'; GRANT ALL PRIVILEGES ON forkcast.* TO 'forkcast'@'localhost'")
        print('Install', site('install'), flush=True)
        site('activate','wc')
        product = site('catalog')
        print('Catalog', product, flush=True)
        dump(LAB/'product.json', product)
        site('activate','paypal')
        site('activate','woopay')
        state = site('inventory')
        require(all(row['active'] for row in state['plugins'].values()), 'Failed plugin activation')
        print('Baseline', state, flush=True)
        dump(LAB/'runtime.json', {
            'wordpress':state['wp'], 'woocommerce':state['plugins']['wc']['version'],
            'php':run('php', '-r', 'echo PHP_VERSION;'), 'database':sql('SELECT VERSION()'),
            'browser':run('chromium-headless-shell', '--version').strip(),
        })


def request(path, cookies):
    """Read from the private WordPress server. Never follow external redirects."""
    for _ in range(5):
        con = http.client.HTTPConnection(HOST, PORT, timeout=30)
        con.request('GET', path, headers={
            'Cookie': '; '.join(k+'='+v for k,v in cookies.items()),
            'User-Agent':'Forkcast-compatibility-check/1.0',
        })
        reply = con.getresponse()
        text = reply.read().decode('utf-8','replace')
        con.close()
        for name,val in reply.getheaders():
            if name.lower() == 'set-cookie':
                cookie = http.cookies.SimpleCookie()
                cookie.load(val)
                cookies.update({k:v.value for k,v in cookie.items()})
        if reply.status not in (301,302,303,307,308):
            return reply.status, text
        location = url.urlsplit(reply.getheader('Location'))
        require(location.netloc in ('',HOST+':'+str(PORT)), 'Unexpected external redirect')
        path = location.path + ('?'+location.query if location.query else '')
    raise RuntimeError('Too many redirects')


def request_paths():
    return {
        'home': '/',
        'product': '/?product=beanie',
        'catalog': '/?rest_route=/wc/store/v1/products&sku=woo-beanie',
        'add': '/?product=beanie&add-to-cart=' + str(json.loads((LAB/'product.json').read_text())['productId']),
        'cart': '/?rest_route=/wc/store/v1/cart',
    }


def screenshot(dest, page='http://127.0.0.1:8765/?product=beanie'):
    # Capture the actual loopback document. Disallow outgoing browsing.
    with tempfile.TemporaryDirectory(dir=LAB) as profile:
        with (LAB / 'browser.log').open('ab') as log:
            run('chromium-headless-shell', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
                '--disable-background-networking', '--disable-sync', '--disable-extensions', '--no-first-run',
                '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
                '--user-data-dir='+profile, '--hide-scrollbars', '--window-size=1360,860',
                '--virtual-time-budget=3000', '--screenshot='+str(dest),
                page, stderr=log)
    require(dest.stat().st_size > 8000 and dest.read_bytes().startswith(b'\x89PNG'), 'Missing page capture')


def read_state():
    """Read file headers + active_plugins via socket even if WordPress cannot boot."""
    files = {
        'woocommerce': 'woocommerce/woocommerce.php',
        'paypal': 'woocommerce-paypal-payments/woocommerce-paypal-payments.php',
        'woopayments': 'woocommerce-payments/woocommerce-payments.php',
    }
    active = sql("SELECT option_value FROM forkcast.wp_options WHERE option_name='active_plugins'")
    return {label: {
        'version': re.search(r'Version:\s*(\d+(?:\.\d+)+)', (PLUGINS / name).read_text()[:1600]).group(1),
        'active': '"'+name+'"' in active
    } for label, name in files.items()}


def inspect_response(key, status, body):
    if status != 200:
        msg = 'There has been a critical error on this website.'
        return False, msg if msg in body else 'Unexpected HTTP response'
    if key == 'home':
        return 'wp-site-blocks' in body and '>Shop</h1>' in body, 'Shop' if '>Shop</h1>' in body else 'Missing Shop heading'
    if key == 'product':
        return ('>Beanie</h1>' in body and 'single_add_to_cart_button' in body and 'woo-beanie' in body), 'Beanie · woo-beanie · Add to cart'
    if key == 'catalog':
        rows = json.loads(body)
        observed = [(r['sku'], r['prices']['price'], r['prices']['currency_code']) for r in rows]
        return observed == [('woo-beanie', '1800', 'USD')], observed
    if key == 'add':
        return 'has been added to your cart' in body and 'Beanie' in body, 'Beanie has been added to your cart.'
    if key == 'cart':
        cart = json.loads(body)
        observed = {
            'contents': [[item['sku'], item['quantity']] for item in cart['items']],
            'minorUnits': cart['totals']['total_price'], 'currency': cart['totals']['currency_code'],
        }
        return observed == {'contents':[['woo-beanie', 1]], 'minorUnits':'1800', 'currency':'USD'}, observed
    raise ValueError(key)


def fingerprint():
    # This runs while MariaDB and PHP are stopped. Do not export file contents.
    h = hashlib.sha256()
    for root in (SITE, DB / 'forkcast'):
        files = sorted(p for p in root.rglob('*') if p.is_file())
        require(files, 'Missing site files or database tables')
        for path in files:
            h.update(str(path.relative_to(LAB)).encode() + bytes([0]))
            with path.open('rb') as handle:
                h.update(hashlib.file_digest(handle, 'sha256').digest())
    return h.hexdigest()


def verified_plugin(version):
    key = 'woo-' + version
    # Check the installed plugin against the verified upstream archive.
    with zipfile.ZipFile(source(key)) as package:
        files = {info.filename for info in package.infolist() if not info.is_dir()}
        installed = {str(p.relative_to(PLUGINS)) for p in PAY.rglob('*') if p.is_file()}
        require(files == installed, 'Installed file list differs from release')
        for name in files:
            require(sha((PLUGINS/name).read_bytes()) == sha(package.read(name)), 'Plugin file differs')
    return SOURCES[key]['sha256']


def measure(name, before=None):
    # Fresh guest session in each branch, shared between the store and cart requests.
    started = time.monotonic()
    state = read_state()
    release_sha = verified_plugin(state['woopayments']['version'])
    cookies, requests = {}, []
    log = LAB/'php-errors.log'
    start_byte = log.stat().st_size if log.exists() else 0
    shot = OUT / (name+'.png')
    cart_shot = OUT / (name+'-cart.png')
    with web():
        for key, path in request_paths().items():
            status, body = request(path, cookies)
            try:
                passed, detail = inspect_response(key, status, body)
            except (KeyError, TypeError, ValueError):
                passed, detail = False, 'Invalid response content'
            if status == 200 and not passed:
                detail = 'Store content mismatch'
            requests.append({'check':key, 'path':path, 'status':status, 'passed':passed, 'detail':detail,
                             'bytes':len(body.encode()), 'responseSha256':sha(body.encode())})
        screenshot(shot)
        if all(q['passed'] for q in requests):
            product = json.loads((LAB/'product.json').read_text())
            page = 'http://127.0.0.1:8765/?page_id={}&add-to-cart={}'.format(product['cartId'], product['productId'])
            screenshot(cart_shot, page)
    errors = log.read_bytes()[start_byte:].decode('utf-8','replace') if log.exists() else ''
    fatal = [line for line in errors.splitlines() if 'PHP Fatal error:' in line]
    signature = 'wc_terms_and_conditions_page_id()'
    match = next((s for s in fatal if signature in s and 'ppcp-blocks/extensions.php:47' in s), None)
    # Export only the public failure signature and a flag for any fatal error.
    issue_line = match[match.index('PHP Fatal error:'):].split('extensions.php:47')[0]+'extensions.php:47' if match else None
    result = {
        'name':name, 'initialFingerprint':before, 'plugins':state, 'pluginsAfter':read_state(),
        'archiveSha256':release_sha, 'requests':requests, 'fatal':bool(fatal), 'matchedFatal':issue_line,
        'captureSha256':sha(shot.read_bytes()), 'cartCaptureSha256':sha(cart_shot.read_bytes()) if cart_shot.exists() else None,
        'ms':round(1000*(time.monotonic()-started)),
    }
    dump(OUT/(name+'.json'), result)
    print(name, state['woopayments']['version'], 'PayPal', state['paypal']['active'],
          [q['status'] for q in requests], 'fatal', bool(fatal), flush=True)


def trial(args):
    name = args[0]
    if name == 'baseline':
        prepare()
        with database():
            measure(name)
        dump(OUT/'snapshot.json', {'sha256':fingerprint()})
        return
    before = fingerprint()
    require(before == json.loads((OUT/'snapshot.json').read_text())['sha256'], 'Snapshot mismatch')
    if name == 'source':
        with database():
            measure(name, before)
        return
    require(re.fullmatch('f[1-9][0-9]*',name) and len(args) == 3, 'Unexpected branch')
    version, paypal = args[1:]
    require(paypal in ('keep','off'), 'Invalid PayPal policy')
    if paypal == 'off':
        with database():
            site('disable-paypal')
    change_plugin('woo-' + version)
    with database():
        measure(name, before)


if __name__ == '__main__':
    trial(sys.argv[1:])
