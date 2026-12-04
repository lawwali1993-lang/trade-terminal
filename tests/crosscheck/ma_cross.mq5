// Cross-check EA: EMA(10/30) cross on M15, fixed SL/TP, always-in-market reversal.
#include <Trade\Trade.mqh>
CTrade trade;
input int Fast=10, Slow=30;
input double Lots=0.1;
input int SL=1000, TP=2000;
int hf, hs;
datetime last=0;
int OnInit(){ hf=iMA(_Symbol,PERIOD_M15,Fast,0,MODE_EMA,PRICE_CLOSE); hs=iMA(_Symbol,PERIOD_M15,Slow,0,MODE_EMA,PRICE_CLOSE); return INIT_SUCCEEDED; }
void OnTick(){
  datetime t=iTime(_Symbol,PERIOD_M15,0); if(t==last) return; last=t;
  double f[],s[]; ArraySetAsSeries(f,true); ArraySetAsSeries(s,true);
  if(CopyBuffer(hf,0,0,3,f)<3||CopyBuffer(hs,0,0,3,s)<3) return;
  bool cu=f[1]>s[1]&&f[2]<=s[2], cd=f[1]<s[1]&&f[2]>=s[2];
  if(!cu&&!cd) return;
  for(int i=PositionsTotal()-1;i>=0;i--){ ulong tk=PositionGetTicket(i); trade.PositionClose(tk); }
  double ask=SymbolInfoDouble(_Symbol,SYMBOL_ASK), bid=SymbolInfoDouble(_Symbol,SYMBOL_BID);
  if(cu) trade.Buy(Lots,_Symbol,ask,ask-SL*_Point,ask+TP*_Point);
  else trade.Sell(Lots,_Symbol,bid,bid+SL*_Point,bid-TP*_Point);
}
