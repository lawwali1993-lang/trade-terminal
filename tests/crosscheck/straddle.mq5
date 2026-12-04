// Cross-check EA: hourly pending straddle (buy stop / sell stop) with SL/TP; stale orders deleted each hour.
#include <Trade\Trade.mqh>
CTrade trade;
input int Dist=300, SL=300, TP=600;
input double Lots=0.05;
datetime last=0;
void OnTick(){
  datetime t=iTime(_Symbol,PERIOD_H1,0); if(t==last) return; last=t;
  for(int i=OrdersTotal()-1;i>=0;i--){ ulong tk=OrderGetTicket(i); trade.OrderDelete(tk); }
  if(PositionsTotal()>0) return;
  double ask=SymbolInfoDouble(_Symbol,SYMBOL_ASK), bid=SymbolInfoDouble(_Symbol,SYMBOL_BID);
  double bp=NormalizeDouble(ask+Dist*_Point,_Digits), sp=NormalizeDouble(bid-Dist*_Point,_Digits);
  trade.BuyStop(Lots,bp,_Symbol,NormalizeDouble(bp-SL*_Point,_Digits),NormalizeDouble(bp+TP*_Point,_Digits));
  trade.SellStop(Lots,sp,_Symbol,NormalizeDouble(sp+SL*_Point,_Digits),NormalizeDouble(sp-TP*_Point,_Digits));
}
