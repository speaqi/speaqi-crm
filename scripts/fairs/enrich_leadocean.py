#!/usr/bin/env python3
"""Aggiunge il sito agli espositori di una fiera dai risultati di LeadOcean.

I risultati sono le risposte grezze di `leadocean_search_companies` (ricerca per
nome esatto, a lotti) salvate come result-<n>.json in una cartella. Qui si decide:
  - vale solo un'azienda con lo stesso nome (senza forma giuridica) e un dominio;
  - un solo dominio: si accetta se il paese coincide, se LeadOcean non ha paese,
    o se il nome e' distintivo (almeno due parole e 8 lettere);
  - piu' domini: si tiene quello del paese giusto, se e' uno solo; altrimenti niente.
Il paese di LeadOcean non e' sempre giusto (un DMC di Lima segnato BR), per questo
un nome distintivo basta. Il file della fiera si riscrive con `website` e un blocco
`leadocean` (id, dipendenti, LinkedIn, settore); i siti gia' presenti non si toccano.

    python3 -I scripts/fairs/enrich_leadocean.py scripts/data/fairs/itb-2027.json <cartella risultati>
"""
import collections, json, pathlib, re, sys, unicodedata

SUFFIX = {'srl', 'spa', 'srls', 'sl', 'slu', 'sa', 'ltd', 'limited', 'llc', 'inc', 'gmbh', 'ggmbh', 'ag', 'bv', 'plc', 'co', 'company',
          'sarl', 'ltda', 'lda', 'pvt', 'pty', 'kg', 'ohg', 'ug', 'jsc', 'llp', 'as', 'ab', 'oy', 'nv', 'kft', 'doo', 'sro', 'corp', 'corporation'}


def key(value):
    text = unicodedata.normalize('NFKD', str(value or '').lower())
    text = ''.join(c for c in text if not unicodedata.combining(c))
    tokens = re.sub(r'[^a-z0-9]+', ' ', text).split()
    while len(tokens) > 1 and tokens[-1] in SUFFIX:
        tokens.pop()
    return ' '.join(tokens)


# Domini che non sono il sito di un'azienda (piattaforme, accorciatori, social).
PLATFORM = ('vercel.app', 'github.com', 'github.io', 'bit.ly', 'bitly.com', 'linktr.ee', 'facebook.com', 'instagram.com', 'linkedin.com',
            'wixsite.com', 'wordpress.com', 'blogspot.com', 'google.com', 'sites.google.com', 'netlify.app', 'herokuapp.com', 'youtube.com')


def usable_domain(dom):
    if not dom or '@' in dom or '/' in dom or not re.fullmatch(r'[a-z0-9.-]+\.[a-z]{2,}', dom):
        return False
    return not any(dom == p or dom.endswith('.' + p) for p in PLATFORM)


def distinctive(name):
    k = key(name)
    return len(k.split()) >= 2 and len(k.replace(' ', '')) >= 8


def main(dataset_path, results_dir):
    path = pathlib.Path(dataset_path)
    data = json.loads(path.read_text())
    by_key = collections.defaultdict(list)
    errors = 0
    for f in sorted(pathlib.Path(results_dir).glob('result-*.json')):
        body = json.loads(f.read_text())
        if isinstance(body, dict) and body.get('error'):
            errors += 1
            continue
        items = body.get('items', []) if isinstance(body, dict) else body
        for item in items:
            c = item.get('company_data') or {}
            dom = (c.get('company_domain') or '').strip().lower()
            if not usable_domain(dom) or not c.get('company_name'):
                continue
            by_key[key(c['company_name'])].append({
                'domain': dom,
                'country': ((c.get('company_primary_address') or {}).get('country_code') or '').upper() or None,
                'id': (item.get('meta') or {}).get('source_ids', {}).get('company_id') or c.get('company_id'),
                'employees': (c.get('company_employees') or {}).get('number_of_employees'),
                'linkedin': ((c.get('company_social_links') or {}).get('linkedin') or {}).get('url'),
                'industry': ((c.get('company_industries') or [{}])[0] or {}).get('name3'),
            })
    stats = collections.Counter()
    for row in data['exhibitors']:
        if row.get('website'):
            stats['already'] += 1
            continue
        cands = by_key.get(key(row['name']), [])
        domains = {}
        for c in cands:
            domains.setdefault(c['domain'], c)
        pick = None
        if len(domains) == 1:
            c = next(iter(domains.values()))
            if not c['country'] or c['country'] == row.get('country_code') or distinctive(row['name']):
                pick = c
        elif len(domains) > 1:
            same = [c for c in domains.values() if c['country'] and c['country'] == row.get('country_code')]
            if len(same) == 1:
                pick = same[0]
            else:
                stats['ambiguous'] += 1
                continue
        if not pick:
            stats['none' if not domains else 'rejected'] += 1
            continue
        row['website'] = 'https://' + pick['domain']
        row['leadocean'] = {k: pick[k] for k in ('id', 'employees', 'linkedin', 'industry') if pick.get(k)}
        if not row.get('category') and pick.get('industry'):
            row['category'] = pick['industry']
        stats['matched'] += 1
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    print(dict(stats), 'lotti con errore:', errors)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
