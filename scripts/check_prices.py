#!/usr/bin/env python3
"""Kiem tra gia hang tuan: cap nhat truong p trong public/data.json (khong dung AI, bo qua Shopee)."""
import os, json, re, sys, time, datetime, threading, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

DATA = 'public/data.json'
UA = {'User-Agent': 'Mozilla/5.0 (compatible; AELabPriceCheck/1.0; club internal)', 'Accept-Language': 'vi,en;q=0.8'}
DELAY = 0.5           # giay giua 2 request cung 1 shop
MAX_JUMP = (0.4, 2.5) # gia moi nam ngoai khoang nay so voi gia cu -> khong tu cap nhat, gan co 'chk'
MAX_PRICE = 10**9     # dong; so ngoai 1..MAX_PRICE la doc sai trang, tinh la loi
today = datetime.date.today().isoformat()
locks = {}; last = {}

GAP = 0.1     # giay toi thieu giua 2 lan BAT DAU request cung 1 shop
PAR = 8       # so link xu ly cung luc tren moi shop
sems = {}; gaps = {}
class RedirectBlocked(Exception): pass

class SameShopRedirect(urllib.request.HTTPRedirectHandler):
    """Chi theo redirect https trong cung mot shop: trang shop khong duoc dan bot di noi khac."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not host(newurl) or host(newurl) != host(req.full_url): raise RedirectBlocked('redirect ra ngoai shop')
        return super().redirect_request(req, fp, code, msg, headers, newurl)

OPENER = urllib.request.build_opener(SameShopRedirect)

def get(url):
    netloc = urlparse(url).netloc
    sem = sems.setdefault(netloc, threading.Semaphore(PAR))
    gl = gaps.setdefault(netloc, threading.Lock())
    with sem:
        with gl:
            wait = last.get(netloc, 0) + GAP - time.time()
            if wait > 0: time.sleep(wait)
            last[netloc] = time.time()
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, headers=UA)
                with OPENER.open(req, timeout=30) as r:
                    return r.read(3_000_000).decode('utf-8', 'replace')
            except urllib.error.HTTPError as e:
                if e.code in (429, 500, 502, 503, 504) and attempt < 3:
                    time.sleep(2 * (attempt + 1) ** 2)   # 2s, 8s, 18s; shop bao qua tai thi lui lai
                    continue
                raise
            except (urllib.error.URLError, TimeoutError):
                if attempt < 3: time.sleep(2 * (attempt + 1)); continue
                raise

def num(s): 
    d = re.sub(r'[^\d]', '', s or ''); return int(d) if d else None

def jsonld_price(h):
    for m in re.finditer(r'<script[^>]{0,300}?application/ld\+json[^>]{0,300}>(.*?)</script>', h, re.S):
        try: j = json.loads(m.group(1))
        except Exception: continue
        stack = [j]
        while stack:
            x = stack.pop()
            if isinstance(x, list): stack += x
            elif isinstance(x, dict):
                if 'offers' in x: stack.append(x['offers'])
                if 'price' in x or 'lowPrice' in x:
                    p = x.get('price', x.get('lowPrice'))
                    av = str(x.get('availability', ''))
                    try: return int(float(p)), ('OutOfStock' not in av)
                    except Exception: pass
                for v in x.values():
                    if isinstance(v, (list, dict)): stack.append(v)
    m = re.search(r'"price"\s*:\s*"?(\d+)', h)
    return (int(m.group(1)), True) if m else (None, True)

def f_tuyetnga(u):
    handle = urlparse(u).path.rstrip('/').split('/')[-1]
    j = json.loads(get(f'https://dientutuyetnga.com/products/{handle}.js'))
    return int(j['price']) // 100, bool(j.get('available', True))

def f_icdayroi(u):
    h = get(u)
    m = re.search(r'class="[^"]{0,200}?product_price[^"]{0,200}"[^>]{0,300}>(.{0,500}?)</', h, re.S)
    p = num(re.sub(r'<[^>]+>', '', m.group(1))) if m else None
    jp, av = jsonld_price(h)
    return (p or jp), av

def f_thegioiic(u):
    h = get(u).replace('\\', '')
    slug = urlparse(u).path.strip('/')
    m = re.search(r'"product":\{"id":\d+.{0,900}?"slug":"%s".{0,700}?"inventory":(\d+).{0,200}?"price":(\d+)' % re.escape(slug), h)
    if m: return int(m.group(2)), int(m.group(1)) > 0
    p = jsonld_price(h); return p

def f_ld(u): return jsonld_price(get(u))

FETCH = {'dientutuyetnga.com': f_tuyetnga, 'icdayroi.com': f_icdayroi, 'thegioiic.com': f_thegioiic,
         'hshop.vn': f_ld, 'nshopvn.com': f_ld}

def host(u):
    p = urlparse(u)
    h = (p.hostname or '').lower()
    if p.scheme != 'https' or p.username or p.port not in (None, 443): return ''
    return h[4:] if h.startswith('www.') else h

def reason(e):
    """Ly do loi ghi vao bao cao: khong chep chu do may chu shop gui ve."""
    if isinstance(e, urllib.error.HTTPError): return f'HTTP {e.code}'
    if isinstance(e, RedirectBlocked): return str(e)
    return type(e).__name__

def work(it):
    u = it.get('u', ''); fn = FETCH.get(host(u))
    if not fn: return it, 'skip', None
    try: p, avail = fn(u)
    except Exception as e: return it, 'fail', reason(e)
    if not p: return it, 'fail', 'khong doc duoc gia'
    if not 0 < p <= MAX_PRICE: return it, 'fail', 'gia khong hop le'
    return it, ('ok' if avail else 'out'), p

def main():
    data = json.load(open(DATA, encoding='utf-8'))
    items = [i for g in data for i in g['items']]
    by = {}
    for i in items: by.setdefault(host(i.get('u', '')), []).append(i)
    shopst = {}
    stats = {'ok': 0, 'out': 0, 'fail': 0, 'skip': 0, 'chg': 0, 'chk': 0}
    log = []
    def run_host(lst):
        for it in lst:
            yield work(it)
    mu = threading.Lock()
    def proc(lst):
        with ThreadPoolExecutor(max_workers=PAR) as hx:
          for it, st, p in hx.map(work, lst):
           with mu:
            stats[st] += 1
            shopst.setdefault(host(it.get('u','')), {}).setdefault(st, 0); shopst[host(it.get('u',''))][st] += 1
            if st in ('ok', 'out'):
                old = it.get('p')
                if old and not (MAX_JUMP[0] <= p / old <= MAX_JUMP[1]):
                    it['st'] = 'chk'; stats['chk'] += 1; log.append(f"CHK {it['id']} {old}->{p} {it['u']}")
                else:
                    if p != old: stats['chg'] += 1; log.append(f"GIA {it['id']} {old}->{p}")
                    it['p'] = p; it['pd'] = today; it['st'] = 'out' if st == 'out' else 'ok'
            elif st == 'fail':
                it['st'] = 'fail'; log.append(f"LOI {it['id']} {p} {it['u']}")
            else:
                it['st'] = 'old'   # Shopee & shop khac: khong tu cap nhat
    with ThreadPoolExecutor(max_workers=6) as ex:
        list(ex.map(proc, by.values()))
    tmp = DATA + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, DATA)   # ghi nguyên tử, không để data.json hỏng nếu chết giữa chừng
    with open('price-report.txt', 'w', encoding='utf-8') as fh:
        fh.write(f'{today}: {stats}\nTheo shop: {shopst}\n' + '\n'.join(log[:400]) + '\n')
    print(stats)
    tot = stats['ok'] + stats['out'] + stats['fail']
    if tot and stats['fail'] / tot > 0.5: sys.exit('Hon 50% loi - kiem tra lai extractor')

if __name__ == '__main__': main()
