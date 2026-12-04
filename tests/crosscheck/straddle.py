"""Independent Python implementation of straddle.mq5 + MT5 "1 minute OHLC" rules
(pending stop orders, gap fills, SL/TP). usage: python3 straddle.py bars.csv from to"""
import sys, json, math
bars_file, t_from, t_to = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
DIST, SLP, TPP, LOTS = 300, 300, 600, 0.05
POINT, CONTRACT, SPREAD = 0.01, 100, 20
T, O, H, L, C = [], [], [], [], []
with open(bars_file) as f:
    for line in f:
        t, o, h, l, c = line.split(',')
        T.append(int(t)); O.append(float(o)); H.append(float(h)); L.append(float(l)); C.append(float(c))
def norm(p): return math.floor(p * 100 + 0.5) / 100
deals, positions, orders = [], [], []
st = {'bid': 0.0, 'ask': 0.0, 'time': 0}
def deal(type_, entry, price, profit):
    deals.append({'time': st['time'], 'type': type_, 'entry': entry, 'price': round(price, 2), 'profit': round(profit, 2)})
def close_pos(p, price):
    pr = (price - p['open']) if p['type'] == 0 else (p['open'] - price)
    deal(1 - p['type'], 1, price, pr * p['vol'] * CONTRACT); positions.remove(p)
def open_pos(type_, price, sl, tp):
    positions.append({'type': type_, 'open': price, 'vol': LOTS, 'sl': sl, 'tp': tp}); deal(type_, 0, price, 0)
def tick(bid, t, gap):
    st['bid'] = bid; st['ask'] = ask = norm(bid + SPREAD * POINT); st['time'] = t
    for o in list(orders):                      # pending orders first
        if o['type'] == 4 and ask >= o['price']: orders.remove(o); open_pos(0, ask if gap else o['price'], o['sl'], o['tp'])
        elif o['type'] == 5 and bid <= o['price']: orders.remove(o); open_pos(1, bid if gap else o['price'], o['sl'], o['tp'])
    for p in list(positions):                   # then SL / TP
        if p['type'] == 0:
            if bid <= p['sl']: close_pos(p, bid if gap else p['sl'])
            elif bid >= p['tp']: close_pos(p, bid if gap else p['tp'])
        else:
            if ask >= p['sl']: close_pos(p, ask if gap else p['sl'])
            elif ask <= p['tp']: close_pos(p, ask if gap else p['tp'])
    on_tick()
last = [0]
def on_tick():
    t = st['time']; b = t - t % 3600
    if b == last[0]: return
    last[0] = b
    orders.clear()
    if positions: return
    ask, bid = st['ask'], st['bid']
    bp, sp = norm(ask + DIST * POINT), norm(bid - DIST * POINT)
    orders.append({'type': 4, 'price': bp, 'sl': norm(bp - SLP * POINT), 'tp': norm(bp + TPP * POINT)})
    orders.append({'type': 5, 'price': sp, 'sl': norm(sp + SLP * POINT), 'tp': norm(sp - TPP * POINT)})
b0 = next(i for i in range(len(T)) if T[i] >= t_from)
last_close = C[b0 - 1] if b0 > 0 else O[b0]
for i in range(b0, len(T)):
    if T[i] > t_to: break
    o, h, l, c = O[i], H[i], L[i], C[i]
    bull = c > o or (c == o and o - l <= h - o)
    ticks = []
    for p, dt in [(o, 0), (l if bull else h, 20), (h if bull else l, 40), (c, 59)]:
        if ticks and ticks[-1][0] == p: continue
        ticks.append((p, T[i] + dt))
    for k, (p, t) in enumerate(ticks):
        tick(p, t, k == 0 and abs(p - last_close) >= POINT * 0.5)
    last_close = c
for p in list(positions): close_pos(p, st['bid'] if p['type'] == 0 else st['ask'])
json.dump(deals, sys.stdout)
