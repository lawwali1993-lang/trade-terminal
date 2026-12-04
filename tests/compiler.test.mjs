// MQL5 compiler: language semantics (output must equal what MT5 prints), diagnostics, runtime errors, standard library.
import { runScript, check } from './helpers.mjs';
import { compileMql } from '../www/js/mql/compiler.js';
import { STDLIB } from '../www/js/mql/stdlib.js';
import { SAMPLES } from '../www/js/core/samples.js';
import { makeResolver } from '../www/js/core/compile.js';

const prog = `
#define N 5
#define SQR(x) ((x)*(x))
input int Depth = 3; // depth
enum EMode { MODE_A, MODE_B = 5, MODE_C };
struct SPt { double x; double y; };
class CBase { protected: int m_v; public: CBase(void){ m_v=1; } CBase(int v):m_v(v){} virtual string Name(void){ return "base"; } int V(void){ return m_v; } };
class CDer : public CBase { public: CDer(int v):CBase(v*10){} virtual string Name(void){ return "der"; } };
template<typename T> T Max3(T a, T b, T c){ T m=a; if(b>m) m=b; if(c>m) m=c; return m; }
int Sum(int &arr[]) { int s=0; for(int i=0;i<ArraySize(arr);i++) s+=arr[i]; return s; }
void Inc(int &x) { x++; }
int Over(int x){ return 1; } int Over(double x){ return 2; } int Over(string x){ return 3; }
int g_cnt = 0;
int Counter(){ static int c = 0; return ++c; }
void OnStart() {
  int a=7, b=2;
  Print("idiv=", a/b, " fdiv=", (double)a/b, " mod=", a%b);
  double d = 5; Print("d=", d, " third=", 1.0/3, " sum=", 0.1+0.2);
  int arr[]; ArrayResize(arr, N); for(int i=0;i<N;i++) arr[i]=i*i; Print("sum=", Sum(arr));
  ArraySetAsSeries(arr, true); Print("series0=", arr[0]);
  int x=1; Inc(x); Inc(x); Print("x=", x);
  CBase *p = new CDer(4); Print(p.Name(), " ", p.V()); delete p;
  CBase obj; Print(obj.Name(), obj.V());
  SPt pt = {1.5, 2}; SPt q; q = pt; q.x = 9; Print(pt.x, " ", q.x);
  string s = "Gold"; s += " " + IntegerToString(Depth); StringToUpper(s); Print(s, " len=", StringLen(s));
  Print(StringFormat("%.2f|%5d|%-4s|%03d", 3.14159, 42, "ab", 7));
  datetime t = D'2025.03.04 10:30'; Print(t, " ", TimeToString(t, TIME_DATE));
  MqlDateTime st; TimeToStruct(t, st); Print(st.day_of_week, " ", st.hour);
  uchar c = 250; c += 10; Print("uchar=", c);
  int big = 100000*100000; Print("wrap=", big);
  bool f = 3 > 2; Print(f, " ", !f);
  switch(Depth) { case 1: Print("one"); break; case 3: Print("three"); default: Print("fall"); }
  string parts[]; int k = StringSplit("a,b,,c", ',', parts); Print(k, parts[3]);
  Print(NormalizeDouble(2650.12567, 2), " ", DoubleToString(1.5, 3), " ", MathRound(-2.5));
  Print(EnumToString(ORDER_TYPE_SELL_STOP), " ", EnumToString(PERIOD_H4), " ", MODE_C, " ", SQR(3+1));
  Print(Max3(3, 9, 4), " ", Max3(1.5, -2.0, 0.5), " ", Over(1), Over(1.0), Over("a"));
  Counter(); Counter(); Print("static=", Counter());
  Print(StringSubstr("abc",1), StringFind("abc","c"), " ", (string)1.25, " ", (int)"42x", " ", DoubleToString(1e-7,8), " ", 7/2*2.0, " ", IntegerToString(7,4,'0'));
  double vals[] = {3, 1, 2}; ArraySort(vals); Print(vals[0], ",", vals[2], " max idx=", ArrayMaximum(vals));
  Print(MathMax(2, 3.5), " ", MathFloor(-1.5), " ", MathMod(7.5, 2), " ", (int)-7.9, " ", -7/2, " ", -7%3);
  Print(StringFormat("%s %d %.1f %x %e", "x", -3, 2.26, 255, 12345.678));
  Print(ColorToString(clrGold), " ", (color)C'255,0,0' == clrRed, " ", StringToTime("2025.01.02 03:04"));
  ulong m = 770001; Print(m * 2, " ", m >> 1, " ", (m & 1), " ", ~0);
}
`;
const r = runScript(prog);
check('semantics program compiled and ran', r.ok, r.errors || (r.runtime && r.runtime.message));
const expected = [
  'idiv=3 fdiv=3.5 mod=1',
  'd=5.0 third=0.3333333333333333 sum=0.3',
  'sum=30',
  'series0=16',
  'x=3',
  'der 40',
  'base1',
  '1.5 9.0',
  'GOLD 3 len=6',
  '3.14|   42|ab  |007',
  '2025.03.04 10:30:00 2025.03.04',
  '2 10',
  'uchar=4',
  'wrap=1410065408',
  'true false',
  'three',
  'fall',
  '4c',
  '2650.13 1.500 -3.0',
  'ORDER_TYPE_SELL_STOP PERIOD_H4 6 16',
  '9 1.5 123',
  'static=3',
  'bc2 1.25 42 0.00000010 6.0 0007',
  '1.0,3.0 max idx=2',
  '3.5 -2.0 1.5 -7 -3 -1',
  'x -3 2.3 ff 1.234568e+04',
  '255,215,0 true 2025.01.02 03:04:00',
  '1540002 385000 1 -1',
];
if (r.ok) for (let i = 0; i < expected.length; i++) check(`output line ${i + 1}: ${expected[i]}`, r.out[i] === expected[i], r.out[i]);

// --- diagnostics like MetaEditor (message + line:col)
const diag = (src) => compileMql(src, { name: 'a.mq5' }).errors[0] || null;
let e = diag('void OnStart(){ int x = 5\n Print(x); }');
check("missing ';' reported at line 2", e && /';' expected/.test(e.msg) && e.line === 2, e);
e = diag('void OnStart(){ int x = foo(3); }');
check('undeclared identifier', e && /'foo' - undeclared identifier/.test(e.msg) && e.col === 25, e);
e = diag('void OnStart(){ string s = "a"; s.Foo(); }');
check('unknown method on a string reported', !!e, e);
e = diag('class A { private: int v; }; void OnStart(){ A a; a.v = 1; }');
check('private member access rejected', e && /private|cannot access/i.test(e.msg), e);
e = diag('void F(int &x){} void OnStart(){ F(5); }');
check('literal passed by reference rejected', !!e, e);

// --- runtime errors are critical errors with the source line
let rr = runScript('void OnStart(){\n int a[3]; int i=5;\n Print(a[i]); }');
check('array out of range -> critical error', !rr.ok && /array out of range/.test(rr.runtime.message));
rr = runScript('void OnStart(){ int z=0; int x=5/z; Print(x); }');
check('integer zero divide -> critical error', !rr.ok && /zero divide/.test(rr.runtime.message));
rr = runScript('void OnStart(){ double z=0; Print(5/z); }');
check('double division by zero -> inf (no error, as MT5)', rr.ok && rr.out[0] === 'inf', rr.out);

// --- standard library and samples compile
const resolve = makeResolver([]);
for (const inc of ['Trade\\Trade.mqh', 'Trade\\SymbolInfo.mqh', 'Trade\\PositionInfo.mqh', 'Trade\\OrderInfo.mqh', 'Trade\\DealInfo.mqh', 'Trade\\AccountInfo.mqh', 'Trade\\HistoryOrderInfo.mqh', 'Arrays\\ArrayObj.mqh', 'Arrays\\ArrayDouble.mqh', 'Arrays\\ArrayInt.mqh', 'Arrays\\ArrayString.mqh', 'MovingAverages.mqh']) {
  const c = compileMql(`#include <${inc}>\nvoid OnStart(){}`, { name: 'inc.mq5', resolveInclude: resolve });
  check(`stdlib <${inc}> compiles`, c.ok, c.errors);
}
check('STDLIB has CTrade', Object.keys(STDLIB).some((k) => /Trade\.mqh$/i.test(k)));
for (const s of SAMPLES) {
  const c = compileMql(s.source, { name: s.name, resolveInclude: resolve });
  check(`sample ${s.name} compiles (${c.meta ? c.meta.kind : '?'})`, c.ok && (s.kind === 'ea' ? c.meta.kind === 'expert' : c.meta.kind === 'indicator'), c.errors);
}
