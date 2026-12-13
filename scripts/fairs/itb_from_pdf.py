#!/usr/bin/env python3
"""ITB Berlino 2027: dal PDF «Exhibitors A-Z» esportato da navigate.itb.com a
scripts/data/fairs/itb-2027.json (stesso formato di fetch_fairs.py).

ITB non si legge da script (l'app chiede una sessione): il titolare scarica il PDF
dal sito e lo si converte qui. Serve pdfplumber.
    python3 -I scripts/fairs/itb_from_pdf.py /percorso/ITB_Exhibitors.pdf

Il PDF ha due colonne per pagina; ogni espositore e' nome (a volte su due righe),
stand a destra («Hall 25 - 100», «CityCube A - 207», «hub27 - 106») e indirizzo,
con il paese dopo l'ultima virgola. Niente sito, email o telefono: vanno cercati dopo.
"""
import collections, json, pathlib, re, sys

import pdfplumber

OUT = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'fairs' / 'itb-2027.json'
SOURCE = 'https://navigate.itb.com/showfloor/organizations'
STAND_START = re.compile(r'(Hall\b|CityCube\b|hub\d+|Marshall|Palais|Sommergarten|Summer|Halle|Outdoor)')

COUNTRY = {
    'Albania': 'AL', 'Andorra': 'AD', 'Argentina': 'AR', 'Aruba': 'AW', 'Australia': 'AU', 'Austria': 'AT', 'Azerbaijan': 'AZ', 'Bahrain': 'BH',
    'Belgium': 'BE', 'Bhutan': 'BT', 'Bolivia': 'BO', 'Botswana': 'BW', 'Bulgaria': 'BG', 'Cambodia': 'KH', 'Canada': 'CA', 'Caribbean Netherlands': 'BQ',
    'Chile': 'CL', 'China': 'CN', 'Costa Rica': 'CR', 'Croatia': 'HR', 'Curaçao': 'CW', 'Cyprus': 'CY', 'Czechia': 'CZ', 'Denmark': 'DK', 'Ecuador': 'EC',
    'Egypt': 'EG', 'Estonia': 'EE', 'Fiji': 'FJ', 'Finland': 'FI', 'France': 'FR', 'French Polynesia': 'PF', 'Gambia': 'GM', 'Georgia': 'GE', 'Germany': 'DE',
    'Ghana': 'GH', 'Greece': 'GR', 'Hong Kong SAR China': 'HK', 'Iceland': 'IS', 'India': 'IN', 'Indonesia': 'ID', 'Iraq': 'IQ', 'Ireland': 'IE',
    'Isle of Man': 'IM', 'Israel': 'IL', 'Italy': 'IT', 'Jamaica': 'JM', 'Japan': 'JP', 'Jordan': 'JO', 'Kazakhstan': 'KZ', 'Kenya': 'KE', 'Kyrgyzstan': 'KG',
    'Latvia': 'LV', 'Liberia': 'LR', 'Liechtenstein': 'LI', 'Lithuania': 'LT', 'Luxembourg': 'LU', 'Madagascar': 'MG', 'Malawi': 'MW', 'Malaysia': 'MY',
    'Maldives': 'MV', 'Malta': 'MT', 'Mauritius': 'MU', 'Mongolia': 'MN', 'Montenegro': 'ME', 'Morocco': 'MA', 'Namibia': 'NA', 'Nepal': 'NP',
    'Netherlands': 'NL', 'New Zealand': 'NZ', 'North Macedonia': 'MK', 'Oman': 'OM', 'Pakistan': 'PK', 'Palestinian Territories': 'PS', 'Peru': 'PE',
    'Philippines': 'PH', 'Poland': 'PL', 'Portugal': 'PT', 'Qatar': 'QA', 'Romania': 'RO', 'Réunion': 'RE', 'San Marino': 'SM', 'Saudi Arabia': 'SA',
    'Serbia': 'RS', 'Seychelles': 'SC', 'Singapore': 'SG', 'Slovakia': 'SK', 'Slovenia': 'SI', 'South Africa': 'ZA', 'South Korea': 'KR', 'Spain': 'ES',
    'Sri Lanka': 'LK', 'Sweden': 'SE', 'Switzerland': 'CH', 'Taiwan': 'TW', 'Tajikistan': 'TJ', 'Tanzania': 'TZ', 'Thailand': 'TH', 'Tunisia': 'TN',
    'Türkiye': 'TR', 'Uganda': 'UG', 'United Arab Emirates': 'AE', 'United Kingdom': 'GB', 'United States of America': 'US', 'Uzbekistan': 'UZ',
    'Vietnam': 'VN', 'München': 'DE', 'Berlin': 'DE',
}


def is_start(ws, k, x0):
    if ws[k]['x0'] < x0 + 165:
        return False
    nxt = [x['text'] for x in ws[k + 1:k + 4]]
    return '-' in nxt or ws[k]['text'].endswith('-') or (k + 1 < len(ws) and ws[k + 1]['text'].startswith('-'))


def parse(path):
    rows = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            words = page.extract_words(extra_attrs=['size'])
            for x0, x1 in ((0, 298), (298, 595)):
                ws = [w for w in words if x0 <= w['x0'] < x1 and w['size'] < 10 and 40 < w['top'] < 800]
                lines = collections.OrderedDict()
                for w in sorted(ws, key=lambda w: (round(w['top']), w['x0'])):
                    lines.setdefault(round(w['top']), []).append(w)
                out, pending = [], False
                for top, lw in lines.items():
                    stand, txt = '', lw
                    if pending:
                        right = [w for w in lw if w['x0'] >= x0 + 195 and re.fullmatch(r'[\w.]{1,8}', w['text'])]
                        if right:
                            stand = ' '.join(w['text'] for w in right)
                            txt = [w for w in lw if w not in right]
                        pending = False
                    for k in range(len(txt)):
                        if is_start(txt, k, x0):
                            stand = ' '.join(w['text'] for w in txt[k:])
                            txt = txt[:k]
                            pending = stand.rstrip().endswith('-')
                            break
                    out.append((top, ' '.join(w['text'] for w in txt), stand))
                blocks, cur, last = [], [], None
                for top, t, s in out:
                    if last is not None and top - last > 15:
                        blocks.append(cur)
                        cur = []
                    cur.append((t, s))
                    last = top
                if cur:
                    blocks.append(cur)
                for b in blocks:
                    texts = [t for t, s in b if t]
                    stand = ' '.join(s for t, s in b if s).strip()
                    if not texts or not stand:
                        continue
                    name, rest = texts[0], texts[1:]
                    if len(rest) >= 2 and ',' not in rest[0] and not re.search(r'\d', rest[0]) and len(rest[0]) <= 30:
                        name += ' ' + rest[0]
                        rest = rest[1:]
                    m = STAND_START.search(stand)
                    if m and m.start() > 0:  # coda del nome finita accanto allo stand
                        name = name + ' ' + stand[:m.start()].strip()
                        stand = stand[m.start():]
                    parts = [p.strip() for p in ' '.join(rest).split(',') if p.strip()]
                    country = re.sub(r'\s+\d+$', '', parts[-1]) if parts else None
                    rows.append({
                        'source_id': None, 'name': re.sub(r'\s+', ' ', name).strip()[:200], 'country_name': country,
                        'country_code': COUNTRY.get(country or ''), 'city': parts[-2][:100] if len(parts) > 1 else None,
                        'website': None, 'email': None, 'phone': None,
                        'hall': (re.match(r'(Hall [\w.]+|CityCube [A-Z]|hub\d+|Marshall-Haus|[^-]+)', stand).group(1).strip())[:60],
                        'stand': re.sub(r'\s*-\s*', ' - ', stand)[:60], 'category': None, 'description': None, 'parent': None,
                        'source_url': SOURCE,
                    })
    return rows


if __name__ == '__main__':
    rows = parse(sys.argv[1])
    OUT.write_text(json.dumps({'fair': 'itb-2027', 'label': 'ITB Berlino 2027', 'short': 'ITB 2027', 'source': SOURCE,
                               'default_country': None, 'count': len(rows), 'exhibitors': rows}, ensure_ascii=False, indent=1))
    missing = sorted({r['country_name'] for r in rows if not r['country_code']} - {None})
    print('itb-2027', len(rows), 'senza codice paese:', sum(1 for r in rows if not r['country_code']), missing)
