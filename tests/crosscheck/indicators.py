"""Reference implementations of MT5 standard indicator formulas (RSI.mq5, ATR.mq5, BB.mq5,
Stochastic.mq5, MACD.mq5, CCI.mq5, Momentum.mq5, WPR.mq5, SMMA) on H1 bars built from M1.
usage: python3 indicators.py bars.csv > values.json  (keyed by H1 bar time)"""
import sys, json, math
T, O, H, L, C = [], [], [], [], []
with open(sys.argv[1]) as f:
    for line in f:
        t, o, h, l, c = line.split(',')
        b = int(t) - int(t) % 3600
        o, h, l, c = float(o), float(h), float(l), float(c)
        if T and T[-1] == b:
            H[-1] = max(H[-1], h); L[-1] = min(L[-1], l); C[-1] = c
        else:
            T.append(b); O.append(o); H.append(h); L.append(l); C.append(c)
n = len(T); NaN = None
def sma(src, p, i): return sum(src[i - p + 1:i + 1]) / p
# RSI 14 (Wilder)
P = 14; rsi = [NaN] * n; pos = neg = 0.0
for i in range(1, n):
    d = C[i] - C[i - 1]
    if i < P: continue
    if i == P:
        pos = sum(max(C[k] - C[k - 1], 0) for k in range(1, P + 1)) / P
        neg = sum(max(C[k - 1] - C[k], 0) for k in range(1, P + 1)) / P
    else:
        pos = (pos * (P - 1) + max(d, 0)) / P; neg = (neg * (P - 1) + max(-d, 0)) / P
    rsi[i] = 100 - 100 / (1 + pos / neg) if neg != 0 else (100.0 if pos != 0 else 50.0)
# ATR 14 = SMA of true range
tr = [H[0] - L[0]] + [max(H[i], C[i - 1]) - min(L[i], C[i - 1]) for i in range(1, n)]
atr = [NaN] * n
for i in range(P, n): atr[i] = sum(tr[i - P + 1:i + 1]) / P
# Bollinger 20, 2
bu, bm, bl = [NaN] * n, [NaN] * n, [NaN] * n
for i in range(19, n):
    m = sma(C, 20, i); sd = math.sqrt(sum((C[k] - m) ** 2 for k in range(i - 19, i + 1)) / 20)
    bm[i], bu[i], bl[i] = m, m + 2 * sd, m - 2 * sd
# Stochastic 5,3,3 (SMA, low/high)
stk, std = [NaN] * n, [NaN] * n
for i in range(4 + 2, n):
    num = den = 0.0
    for k in range(i - 2, i + 1):
        ll, hh = min(L[k - 4:k + 1]), max(H[k - 4:k + 1]); num += C[k] - ll; den += hh - ll
    stk[i] = 100.0 if den == 0 else num / den * 100
for i in range(8, n): std[i] = sum(stk[i - 2:i + 1]) / 3
# MACD 12,26,9: EMA difference, SMA signal
def ema(src, p):
    k = 2.0 / (p + 1); out = [src[0]]
    for x in src[1:]: out.append(x * k + out[-1] * (1 - k))
    return out
e12, e26 = ema(C, 12), ema(C, 26); macd = [a - b for a, b in zip(e12, e26)]
sig = [NaN] * n
for i in range(8, n): sig[i] = sum(macd[i - 8:i + 1]) / 9
# CCI 14 typical
tp = [(H[i] + L[i] + C[i]) / 3 for i in range(n)]; cci = [NaN] * n
for i in range(13, n):
    m = sma(tp, 14, i); md = sum(abs(tp[k] - m) for k in range(i - 13, i + 1)) * 0.015 / 14
    cci[i] = (tp[i] - m) / md if md != 0 else 0.0
mom = [NaN] * 14 + [C[i] * 100 / C[i - 14] for i in range(14, n)]
wpr = [NaN] * n
for i in range(13, n):
    hh, ll = max(H[i - 13:i + 1]), min(L[i - 13:i + 1]); wpr[i] = -(hh - C[i]) * 100 / (hh - ll) if hh != ll else 0.0
# SMMA 50 of median price: first = SMA, then (prev*(p-1)+price)/p
med = [(H[i] + L[i]) / 2 for i in range(n)]; smma = [NaN] * n
smma[49] = sum(med[:50]) / 50
for i in range(50, n): smma[i] = (smma[i - 1] * 49 + med[i]) / 50
out = {str(T[i]): [rsi[i], atr[i], bu[i], bm[i], bl[i], stk[i], std[i], macd[i], sig[i], cci[i], mom[i], wpr[i], smma[i]] for i in range(n)}
json.dump(out, sys.stdout)
