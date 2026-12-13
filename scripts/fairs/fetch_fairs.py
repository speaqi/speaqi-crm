#!/usr/bin/env python3
"""Scarica gli elenchi pubblici degli espositori di BIT, FITUR, ITB e BMT e li
porta a un formato unico in scripts/data/fairs/<fiera>.json.

Solo letture pubbliche (le stesse chiamate che fa il sito di ogni fiera), una
richiesta alla volta. Niente login, niente aggiramenti. Si lancia con:
    python3 -I scripts/fairs/fetch_fairs.py [bit-2027 fitur-2027 itb-2027 bmt-2026]
"""
import html, json, pathlib, re, subprocess, sys, urllib.parse

OUT = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'fairs'
UA = 'Mozilla/5.0 (compatible; SpeaqiFairs/1.0)'

FAIRS = {
    'bit-2027': {'label': 'BIT Milano 2027', 'short': 'BIT 2027', 'source': 'https://dp-bit.fieramilano.it/page/espositori27'},
    'fitur-2027': {'label': 'FITUR Madrid 2027', 'short': 'FITUR 2027', 'source': 'https://www.ifema.es/en/fitur/exhibitors/catalogue'},
    'itb-2027': {'label': 'ITB Berlino 2027', 'short': 'ITB 2027', 'source': 'https://navigate.itb.com/showfloor/organizations'},
    'bmt-2026': {'label': 'BMT Napoli 2026', 'short': 'BMT 2026', 'default_country': 'IT', 'source': 'https://bmtnapoli.com/elenchi-espositori/elenco-espositori-2026/'},
}


def curl(args):
    r = subprocess.run(['curl', '-s', '-m', '90', '-A', UA] + args, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError('curl %s: %s' % (r.returncode, args[-1]))
    return r.stdout


def clean(v, n=300):
    t = re.sub(r'\s+', ' ', html.unescape(str(v or ''))).strip()
    return t[:n] or None


def strip_tags(v, n=2000):
    return clean(re.sub(r'<[^>]+>', ' ', html.unescape(str(v or ''))), n)


# ---------------------------------------------------------------- BIT
def bit():
    base = 'https://dp-bit.fieramilano.it/en/public/api/'
    def post(path, data):
        return json.loads(curl(['-X', 'POST', '-d', data, base + path]))
    cats = {c['id']: c.get('nome_en') or c['nome'] for c in post('manifestazione/categoria_espositore/list-all', 'manifestazione_id=4')['data']['list']}
    pads = {p['id']: p.get('nome_en') or p['nome'] for p in post('manifestazione/padiglione/list', 'manifestazione_id=4')['data']['list']}
    nat = {}
    def walk(rows):
        for n in rows:
            nat[n['id']] = (n.get('nome_en') or n['nome'], n.get('codice'))
            walk(n.get('children') or [])
    walk(json.loads(curl([base + 'tipo/nazione/tree']))['data']['list'])
    items, start = [], 0
    while True:
        l = post('manifestazione/espositore/list', 'manifestazione_id=4&start=%d&public=1' % start)['data']['list']
        got = l.get('items') or []
        items += got
        start += 50
        if not got or start > 2000:
            break
    out = []
    for x in items:
        country = nat.get(x.get('indirizzo_nazione_id'), (None, None))
        out.append({
            'source_id': str(x['id']), 'name': clean(x['nome'], 200), 'country_name': country[0], 'country_code': (country[1] or '').upper() or None,
            'city': clean(x.get('indirizzo_comune'), 100), 'website': clean(x.get('sito_web')), 'email': clean(x.get('recapito_email_principale')),
            'phone': clean(x.get('recapito_telefono_principale'), 60), 'hall': pads.get(x.get('padiglione_id')), 'stand': None,
            'category': cats.get(x.get('categoria_espositore_id')), 'description': None, 'parent': None,
            'source_url': 'https://dp-bit.fieramilano.it/en/page/espositori27',
        })
    return out


# ---------------------------------------------------------------- FITUR
def fitur():
    base = 'https://lc-events-web-public.ifema.es/api/v1/tenants/3a88c5e5-a6e1-4898-b72b-103e4eed1731/editions/277fd1cc-d549-4396-8734-08dedcca16e5'
    body = json.dumps({'page': 0, 'pageSize': 10000, 'search': '', 'dynamicFields': [], 'countryIds': []})
    d = json.loads(curl(['-X', 'POST', '-H', 'content-type: application/json', '-d', body, base + '/exhibitors/search?language=en-GB']))
    out = []
    for x in d['data']:
        stands = x.get('standsInfo') or []
        out.append({
            'source_id': x['id'], 'name': clean(x['name'].strip('"'), 200), 'country_name': None, 'country_code': None, 'city': None,
            'website': clean(x.get('link')), 'email': clean(x.get('email')), 'phone': None, 'hall': None,
            'stand': clean(', '.join(s['name'] for s in stands if s.get('name')), 60), 'category': None,
            'description': strip_tags(x.get('description')), 'parent': clean(x.get('parentName'), 200),
            'source_url': 'https://www.ifema.es/en/fitur/exhibitors/catalogue',
        })
    return out


# ITB non e' qui: il suo elenco (navigate.itb.com) passa da un'app che chiede una
# sessione con token: si converte il PDF «Exhibitors A-Z» con itb_from_pdf.py.

# ---------------------------------------------------------------- BMT
def bmt():
    h = curl(['https://bmtnapoli.com/elenchi-espositori/elenco-espositori-2026/'])
    out = []
    for row in re.findall(r'<tr.*?</tr>', h, flags=re.S):
        cells = [clean(re.sub(r'<[^>]+>', ' ', c)) for c in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', row, flags=re.S)]
        cells = [c for c in cells if c is not None]
        if len(cells) < 3 or cells[0].lower() == 'espositore':
            continue
        out.append({
            'source_id': None, 'name': clean(cells[0], 200), 'country_name': None, 'country_code': None, 'city': None, 'website': None,
            'email': None, 'phone': None, 'hall': cells[1], 'stand': cells[2], 'category': None, 'description': None, 'parent': None,
            'source_url': 'https://bmtnapoli.com/elenchi-espositori/elenco-espositori-2026/',
        })
    return out


FETCH = {'bit-2027': bit, 'fitur-2027': fitur, 'bmt-2026': bmt}

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for slug in (sys.argv[1:] or FETCH):
        rows = [r for r in FETCH[slug]() if r['name']]
        meta = {'default_country': None, **FAIRS[slug]}
        (OUT / (slug + '.json')).write_text(json.dumps({'fair': slug, **meta, 'count': len(rows), 'exhibitors': rows}, ensure_ascii=False, indent=1))
        print(slug, len(rows))
