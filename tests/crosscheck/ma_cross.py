"""Independent re-implementation (pure Python) of the cross-check EA and of the MT5
"1 minute OHLC" tester rules, used to verify the JavaScript engine trade-by-trade.
usage: python3 ma_cross.py bars.csv from_sec to_sec > deals.json"""
import sys, json, math

bars_file, t_from, t_to = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
FAST, SLOW, LOTS, SLP, TPP = 10, 30, 0.1, 1000, 2000
POINT, CONTRACT, SPREAD = 0.01, 100, 20

T, O, H, L, C = [], [], [], [], []
with open(bars_file) as f:
    for line in f:
        t, o, h, l, c = line.split(',')
        T.append(int(t)); O.append(float(o)); H.append(float(h)); L.append(float(l)); C.append(float(c))

def norm(p):  # Math.round(p*100)/100 (half up, like JS)
    return math.floor(p * 100 + 0.5) / 100

# --- M15 bars and EMAs over the whole history (EMA seeded with the first close)
buckets, closes = [], []
for i in range(len(T)):
    b = T[i] - T[i] % 900
    if not buckets or buckets[-1] != b:
        buckets.append(b); closes.append(C[i])
    else:
        closes[-1] = C[i]
def ema(n):
    k = 2.0 / (n + 1); out = [closes[0]]
    for x in closes[1:]:
        out.append(x * k + out[-1] * (1 - k))
    return out
ef, es = ema(FAST), ema(SLOW)
bidx = {b: j for j, b in enumerate(buckets)}

# --- account / positions
deals, positions = [], []
state = {'bid': 0.0, 'ask': 0.0, 'time': 0}

def deal(type_, entry, price, profit):
    deals.append({'time': state['time'], 'type': type_, 'entry': entry, 'price': round(price, 2), 'profit': round(profit, 2)})

def close_pos(p, price):
    pr = (price - p['open']) if p['type'] == 0 else (p['open'] - price)
    deal(1 - p['type'], 1, price, round(pr * p['vol'] * CONTRACT, 2))
    positions.remove(p)

def tick(bid, t, gap):
    state['bid'] = bid; state['ask'] = norm(bid + SPREAD * POINT); state['time'] = t
    ask = state['ask']
    for p in list(positions):
        if p['type'] == 0:
            if p['sl'] and bid <= p['sl']: close_pos(p, bid if gap else p['sl'])
            elif p['tp'] and bid >= p['tp']: close_pos(p, bid if gap else p['tp'])
        else:
            if p['sl'] and ask >= p['sl']: close_pos(p, ask if gap else p['sl'])
            elif p['tp'] and ask <= p['tp']: close_pos(p, ask if gap else p['tp'])
    on_tick()

last = [0]
def on_tick():
    t = state['time']; b = t - t % 900
    if b == last[0]: return
    last[0] = b
    j = bidx[b]
    if j < 2: return
    f1, f2, s1, s2 = ef[j - 1], ef[j - 2], es[j - 1], es[j - 2]
    cu = f1 > s1 and f2 <= s2; cd = f1 < s1 and f2 >= s2
    if not cu and not cd: return
    for p in reversed(list(positions)):
        close_pos(p, state['bid'] if p['type'] == 0 else state['ask'])
    ask, bid = state['ask'], state['bid']
    if cu:
        positions.append({'type': 0, 'open': ask, 'vol': LOTS, 'sl': ask - SLP * POINT, 'tp': ask + TPP * POINT}); deal(0, 0, ask, 0)
    else:
        positions.append({'type': 1, 'open': bid, 'vol': LOTS, 'sl': bid + SLP * POINT, 'tp': bid - TPP * POINT}); deal(1, 0, bid, 0)

# --- 1 minute OHLC ticks: O, then L,H (bullish) or H,L, then C at :00 :20 :40 :59
b0 = next(i for i in range(len(T)) if T[i] >= t_from)
last_close = C[b0 - 1] if b0 > 0 else O[b0]
for i in range(b0, len(T)):
    if T[i] > t_to: break
    o, h, l, c = O[i], H[i], L[i], C[i]
    bull = c > o or (c == o and o - l <= h - o)
    pts = [(o, 0), (l if bull else h, 20), (h if bull else l, 40), (c, 59)]
    ticks = []
    for p, dt in pts:
        if ticks and ticks[-1][0] == p: continue
        ticks.append((p, T[i] + dt))
    for k, (p, t) in enumerate(ticks):
        tick(p, t, k == 0 and abs(p - last_close) >= POINT * 0.5)
    last_close = c
# end of test: close all at the last prices
for p in list(positions):
    close_pos(p, state['bid'] if p['type'] == 0 else state['ask'])
json.dump(deals, sys.stdout)
