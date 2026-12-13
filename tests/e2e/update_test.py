"""An installed app must pick up a new release, even when the browser still holds the old files.

Uses its own copy of the app and its own server, because it has to change files mid-test.
"""
import functools
import http.server
import os
import re
import shutil
import tempfile
import threading

from lib import Checks, launch, sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def edit(path, pattern, repl):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    with open(path, 'w', encoding='utf-8') as f:
        f.write(re.sub(pattern, repl, text, count=1))


def main():
    check = Checks()
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, 'site')
    shutil.copytree(ROOT, site, ignore=shutil.ignore_patterns('.git', 'dist', 'tests', '__pycache__'))
    # Old modification dates make the browser treat its copies as fresh for a long time.
    for folder, _, files in os.walk(site):
        for name in files:
            os.utime(os.path.join(folder, name), (1_700_000_000, 1_700_000_000))

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=site))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_address[1]}/'
    version_in_cache = """async () => {
        const hit = await caches.match(new URL('js/version.js', location.href));
        return hit ? (await hit.text()).match(/\\d+\\.\\d+\\.\\d+/)[0] : null;
    }"""
    try:
        with sync_playwright() as p:
            browser, _, page, errors = launch(p)
            page.goto(url)
            page.wait_for_selector('h1')
            page.evaluate('() => navigator.serviceWorker.ready.then(() => true)')

            edit(os.path.join(site, 'js/version.js'), r'\d+\.\d+\.\d+', '99.0.0')
            edit(os.path.join(site, 'sw.js'), r"latin-[0-9a-f]+", 'latin-0000000000')
            page.reload()  # the browser notices the new sw.js and installs it
            for _ in range(100):  # until the new copy has replaced the old one
                if page.evaluate('() => caches.keys()') == ['latin-0000000000']:
                    break
                page.wait_for_timeout(200)
            check('the new cache holds the new files', page.evaluate(version_in_cache) == '99.0.0', page.evaluate(version_in_cache))
            page.goto(url + '#/settings')
            page.reload()
            page.wait_for_selector('.toggle')
            check('the next load shows the new version', 'v99.0.0' in page.inner_text('#app'))
            check('no errors', not errors, '; '.join(errors))
            browser.close()
    finally:
        server.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
    check.done()


main()
