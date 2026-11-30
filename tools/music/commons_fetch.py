"""Download MIDI files from Wikimedia Commons whose licence is Public domain, CC0 or CC BY (no share-alike).

usage: python tools/music/commons_fetch.py <out dir> <min bytes> <search term> [term ...]
Writes the files plus <out>/index.tsv (search term, file, licence, author, bytes, Commons page). Polite: retries on 429.
"""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

out, minb, terms = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
UA = {'User-Agent': 'TwentyFloorsAssetCheck/1.0 (open-source game; asset licence check)'}
OK = re.compile(r'^(Public domain|Public Domain|CC0|CC BY \d\.\d( [a-z]{2})?)$')


def get(url, binary=False):
    for k in range(6):
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read()
            return r if binary else json.loads(r)
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(10 * (k + 1))
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            time.sleep(15 * (k + 1))
    return None


def api(**p):
    return get('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({**p, 'format': 'json', 'maxlag': 5})) or {}


os.makedirs(out, exist_ok=True)
idx = os.path.join(out, 'index.tsv')
done = set()
if os.path.exists(idx):
    done = {l.split('\t')[1] for l in open(idx, encoding='utf8').read().splitlines()[1:]}
else:
    open(idx, 'w', encoding='utf8').write('search\tfile\tlicence\tauthor\tbytes\tsource\n')
hits = {}
for t in terms:
    r = api(action='query', list='search', srnamespace=6, srlimit=50, srsearch=f'{t} filemime:audio/midi')
    for h in r.get('query', {}).get('search', []):
        hits.setdefault(h['title'], t)
    time.sleep(2)
titles = list(hits)
n = 0
for i in range(0, len(titles), 40):
    r = api(action='query', prop='imageinfo', iiprop='url|extmetadata|size', titles='|'.join(titles[i:i + 40]))
    for p in r.get('query', {}).get('pages', {}).values():
        ii = (p.get('imageinfo') or [{}])[0]
        m = ii.get('extmetadata', {})
        lic = m.get('LicenseShortName', {}).get('value', '')
        if not OK.match(lic) or ii.get('size', 0) < minb:
            continue
        fn = re.sub(r'[^\w.\-]+', '_', p['title'][5:])
        if fn in done:
            continue
        data = get(ii['url'], binary=True)
        if not data:
            continue
        open(os.path.join(out, fn), 'wb').write(data)
        art = re.sub('<[^>]+>', '', m.get('Artist', {}).get('value', '')).strip()[:60].replace('\t', ' ')
        open(idx, 'a', encoding='utf8').write('\t'.join([hits[p['title']], fn, lic, art, str(len(data)), 'https://commons.wikimedia.org/wiki/' + urllib.parse.quote(p['title'].replace(' ', '_'))]) + '\n')
        n += 1
        time.sleep(1.5)
    time.sleep(2)
print('downloaded', n)
