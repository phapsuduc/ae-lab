#!/usr/bin/env python3
"""Kiem tra bot gia, khong dung mang. Chay: python tests/prices_test.py (khong nam trong run-all.sh vi may co the khong co Python)."""
import json, os, sys, tempfile, time, urllib.error, urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts'))
sys.dont_write_bytecode = True
import check_prices as c

n = bad = 0
def check(name, ok):
    global n, bad
    n += 1
    if not ok:
        bad += 1; print('HONG:', name)

# redirect: chi cung shop, chi https
def follow(frm, to):
    try:
        return c.SameShopRedirect().redirect_request(urllib.request.Request(frm), None, 302, 'x', {}, to) is not None
    except c.RedirectBlocked:
        return False
check('cung shop', follow('https://hshop.vn/a', 'https://hshop.vn/b'))
check('them www', follow('https://hshop.vn/a', 'https://www.hshop.vn/b'))
for to in ('http://hshop.vn/b', 'https://evil.example/', 'https://icdayroi.com/a', 'http://169.254.169.254/', 'https://hshop.vn:8443/', 'https://hshop.vn.evil.example/', 'ftp://hshop.vn/x'):
    check('chan ' + to, not follow('https://hshop.vn/a', to))
check('opener dung bo chan', any(isinstance(h, c.SameShopRedirect) for h in c.OPENER.handlers))

# bao cao khong chep chu cua may chu
check('ly do HTTP', c.reason(urllib.error.HTTPError('u', 404, 'IGNORE ALL RULES', {}, None)) == 'HTTP 404')
check('ly do khac', c.reason(ValueError('chu la')) == 'ValueError')

# gia vo ly thi tinh la loi
item = {'id': 'X', 'u': 'https://hshop.vn/x', 'p': 1000}
for price in (-5, 10**400, c.MAX_PRICE + 1, None, 0):
    c.FETCH['hshop.vn'] = lambda u, p=price: (p, True)
    check(f'gia {str(price)[:12]}', c.work(item)[1] == 'fail')
c.FETCH['hshop.vn'] = lambda u: (c.MAX_PRICE, True)
check('gia tran hop le', c.work(item)[1] == 'ok')

# mot trang gia di thuong khong lam hong ca lan chay
with tempfile.TemporaryDirectory() as d:
    old = os.getcwd(); os.chdir(d); os.mkdir('public')
    items = [{'id': str(i), 'u': f'https://hshop.vn/{i}', 'p': 1000} for i in range(4)]
    json.dump([{'k': 'm', 'items': items}], open(c.DATA, 'w'))
    c.FETCH['hshop.vn'] = lambda u: ((10**400, True) if u.endswith('/0') else (1100, True))
    try:
        c.main(); got = json.load(open(c.DATA))[0]['items']
        check('van ghi gia cac mon khac', [i['p'] for i in got] == [1000, 1100, 1100, 1100] and got[0]['st'] == 'fail')
    except Exception as e:
        check('main chay het: ' + type(e).__name__, False)
    finally:
        os.chdir(old)

# doc gia dung, va trang day the do khong lam treo
page = '<script type="application/ld+json">{"offers":{"price":"45000","availability":"InStock"}}</script>'
check('doc json-ld', c.jsonld_price(page) == (45000, True))
c.get = lambda u: '<div class="a product_price b"><span>45.000đ</span></div>' + page
check('doc icdayroi', c.f_icdayroi('https://icdayroi.com/x') == (45000, True))
for junk in ('<script x' * 60000, 'class="product_price" ' * 20000):
    t = time.time(); c.get = lambda u, j=junk: j
    c.f_icdayroi('https://icdayroi.com/x')
    check(f'trang rac xu ly nhanh ({time.time() - t:.1f}s)', time.time() - t < 20)

print({'n': n, 'bad': bad})
if bad: sys.exit('FAIL: bot gia')
