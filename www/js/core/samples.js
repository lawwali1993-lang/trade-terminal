// Built-in sample programs (MQL5 experts & indicators)
export const SAMPLES = [
  {
    name: 'MA_Cross_EA.mq5', kind: 'ea', desc: 'تقاطع متوسطين EMA مع وقف خسارة وهدف بالنقاط',
    source: `//+------------------------------------------------------------------+
//|                                                  MA_Cross_EA.mq5 |
//|  روبوت تقاطع المتوسطات — مثال كامل باستخدام CTrade                |
//+------------------------------------------------------------------+
#property copyright "Robot Lab"
#property version   "1.00"
#include <Trade\\Trade.mqh>

input group "الإشارة"
input ENUM_TIMEFRAMES InpTF      = PERIOD_M15; // الفريم
input int             InpFast    = 10;         // المتوسط السريع
input int             InpSlow    = 30;         // المتوسط البطيء
input ENUM_MA_METHOD  InpMethod  = MODE_EMA;   // نوع المتوسط
input group "إدارة الصفقة"
input double          InpLots    = 0.01;       // اللوت
input int             InpSL      = 800;        // وقف الخسارة (نقاط)
input int             InpTP      = 1600;       // الهدف (نقاط)
input ulong           InpMagic   = 770101;     // الرقم السحري

CTrade        trade;
CPositionInfo pos;
int hFast=INVALID_HANDLE, hSlow=INVALID_HANDLE;
datetime lastBar=0;

int OnInit()
  {
   if(InpFast>=InpSlow) { Print("المتوسط السريع يجب أن يكون أصغر من البطيء"); return(INIT_PARAMETERS_INCORRECT); }
   hFast=iMA(_Symbol,InpTF,InpFast,0,InpMethod,PRICE_CLOSE);
   hSlow=iMA(_Symbol,InpTF,InpSlow,0,InpMethod,PRICE_CLOSE);
   if(hFast==INVALID_HANDLE || hSlow==INVALID_HANDLE) return(INIT_FAILED);
   trade.SetExpertMagicNumber(InpMagic);
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   IndicatorRelease(hFast);
   IndicatorRelease(hSlow);
  }

bool HasPosition(ENUM_POSITION_TYPE &type)
  {
   for(int i=PositionsTotal()-1;i>=0;i--)
      if(pos.SelectByIndex(i) && pos.Magic()==(long)InpMagic && pos.Symbol()==_Symbol)
        { type=pos.PositionType(); return(true); }
   return(false);
  }

void OnTick()
  {
   datetime t=iTime(_Symbol,InpTF,0);
   if(t==lastBar) return;          // نعمل مرة واحدة عند افتتاح شمعة جديدة
   lastBar=t;
   double f[],s[];
   ArraySetAsSeries(f,true); ArraySetAsSeries(s,true);
   if(CopyBuffer(hFast,0,0,3,f)<3 || CopyBuffer(hSlow,0,0,3,s)<3) return;
   bool crossUp   = f[1]>s[1] && f[2]<=s[2];
   bool crossDown = f[1]<s[1] && f[2]>=s[2];
   ENUM_POSITION_TYPE ptype;
   bool has=HasPosition(ptype);
   double ask=SymbolInfoDouble(_Symbol,SYMBOL_ASK), bid=SymbolInfoDouble(_Symbol,SYMBOL_BID);
   if(crossUp)
     {
      if(has && ptype==POSITION_TYPE_SELL) trade.PositionClose(pos.Ticket());
      if(!has || ptype==POSITION_TYPE_SELL)
         trade.Buy(InpLots,_Symbol,ask,NormalizeDouble(ask-InpSL*_Point,_Digits),NormalizeDouble(ask+InpTP*_Point,_Digits),"MA cross buy");
     }
   if(crossDown)
     {
      if(has && ptype==POSITION_TYPE_BUY) trade.PositionClose(pos.Ticket());
      if(!has || ptype==POSITION_TYPE_BUY)
         trade.Sell(InpLots,_Symbol,bid,NormalizeDouble(bid+InpSL*_Point,_Digits),NormalizeDouble(bid-InpTP*_Point,_Digits),"MA cross sell");
     }
  }
`,
  },
  {
    name: 'Grid_Straddle_EA.mq5', kind: 'ea', desc: 'شبكة أوامر معلقة شراء/بيع حول السعر مع هدف جماعي بالدولار',
    source: `//+------------------------------------------------------------------+
//|                                             Grid_Straddle_EA.mq5 |
//|  شبكة أوامر Buy Stop / Sell Stop مع إغلاق جماعي عند ربح محدد       |
//+------------------------------------------------------------------+
#property copyright "Robot Lab"
#property version   "1.00"
#include <Trade\\Trade.mqh>

input int    InpLevels   = 7;      // عدد المستويات لكل جهة
input int    InpStep     = 100;    // المسافة بين المستويات (نقاط)
input double InpLot      = 0.01;   // اللوت الثابت
input double InpBasketTP = 2.0;    // هدف السلة (عملة الحساب)
input double InpMaxDD    = 0;      // أقصى خسارة للسلة (0 = بدون)
input ulong  InpMagic    = 770202; // الرقم السحري

CTrade trade; CPositionInfo pos; COrderInfo ord;
int cycles=0;

double BasketProfit()
  {
   double p=0;
   for(int i=PositionsTotal()-1;i>=0;i--)
      if(pos.SelectByIndex(i) && pos.Magic()==(long)InpMagic) p+=pos.Profit()+pos.Swap();
   return(p);
  }
int MyPositions() { int n=0; for(int i=PositionsTotal()-1;i>=0;i--) if(pos.SelectByIndex(i) && pos.Magic()==(long)InpMagic) n++; return(n); }
int MyOrders()    { int n=0; for(int i=OrdersTotal()-1;i>=0;i--) if(ord.SelectByIndex(i) && ord.Magic()==(long)InpMagic) n++; return(n); }

void CloseAll()
  {
   for(int i=PositionsTotal()-1;i>=0;i--) if(pos.SelectByIndex(i) && pos.Magic()==(long)InpMagic) trade.PositionClose(pos.Ticket());
   for(int i=OrdersTotal()-1;i>=0;i--)    if(ord.SelectByIndex(i) && ord.Magic()==(long)InpMagic) trade.OrderDelete(ord.Ticket());
  }

void BuildGrid()
  {
   double ask=SymbolInfoDouble(_Symbol,SYMBOL_ASK), bid=SymbolInfoDouble(_Symbol,SYMBOL_BID);
   for(int i=1;i<=InpLevels;i++)
     {
      trade.BuyStop (InpLot,NormalizeDouble(ask+i*InpStep*_Point,_Digits),_Symbol,0,0,ORDER_TIME_GTC,0,"grid buy "+IntegerToString(i));
      trade.SellStop(InpLot,NormalizeDouble(bid-i*InpStep*_Point,_Digits),_Symbol,0,0,ORDER_TIME_GTC,0,"grid sell "+IntegerToString(i));
     }
  }

int OnInit() { trade.SetExpertMagicNumber(InpMagic); return(INIT_SUCCEEDED); }

void OnTick()
  {
   if(MyPositions()==0 && MyOrders()==0) { BuildGrid(); return; }
   if(MyPositions()>0)
     {
      double p=BasketProfit();
      if(p>=InpBasketTP || (InpMaxDD>0 && p<=-InpMaxDD))
        {
         CloseAll();
         cycles++;
         Comment("دورات مكتملة: ",cycles);
        }
     }
  }

void OnDeinit(const int reason) { Print("عدد الدورات = ",cycles); }
`,
  },
  {
    name: 'RSI_Averaging_EA.mq5', kind: 'ea', desc: 'دخول عند تشبع RSI مع تعزيز بدون وقف خسارة وإغلاق السلة بهدف مالي',
    source: `//+------------------------------------------------------------------+
//|                                             RSI_Averaging_EA.mq5 |
//|  RSI + Williams %R: دخول عند التشبع، تعزيز كل مسافة، هدف السلة      |
//+------------------------------------------------------------------+
#property copyright "Robot Lab"
#include <Trade\\Trade.mqh>

input int    InpRSI      = 14;     // فترة RSI
input double InpLow      = 25;     // مستوى التشبع البيعي
input double InpHigh     = 75;     // مستوى التشبع الشرائي
input int    InpWPR      = 20;     // فترة Williams %R
input double InpLot      = 0.01;   // اللوت
input int    InpAddStep  = 300;    // مسافة التعزيز (نقاط)
input int    InpMaxTrades= 6;      // أقصى عدد صفقات
input double InpTargetUSD= 1.5;    // هدف السلة ($)
input ulong  InpMagic    = 770303; // الرقم السحري

CTrade trade; CPositionInfo pos;
int hRsi, hWpr;

int OnInit()
  {
   hRsi=iRSI(_Symbol,PERIOD_M1,InpRSI,PRICE_CLOSE);
   hWpr=iWPR(_Symbol,PERIOD_M1,InpWPR);
   trade.SetExpertMagicNumber(InpMagic);
   return(hRsi==INVALID_HANDLE || hWpr==INVALID_HANDLE ? INIT_FAILED : INIT_SUCCEEDED);
  }

struct SBasket { int count; double profit; double lastPrice; int dir; };

void ReadBasket(SBasket &b)
  {
   ZeroMemory(b);
   datetime latest=0;
   for(int i=PositionsTotal()-1;i>=0;i--)
     {
      if(!pos.SelectByIndex(i) || pos.Magic()!=(long)InpMagic) continue;
      b.count++;
      b.profit+=pos.Profit()+pos.Swap();
      b.dir=(pos.PositionType()==POSITION_TYPE_BUY) ? 1 : -1;
      if(pos.Time()>=latest) { latest=pos.Time(); b.lastPrice=pos.PriceOpen(); }
     }
  }

void OnTick()
  {
   static datetime bar=0;
   SBasket b; ReadBasket(b);
   if(b.count>0 && b.profit>=InpTargetUSD)
     {
      for(int i=PositionsTotal()-1;i>=0;i--) if(pos.SelectByIndex(i) && pos.Magic()==(long)InpMagic) trade.PositionClose(pos.Ticket());
      return;
     }
   datetime t=iTime(_Symbol,PERIOD_M1,0);
   if(t==bar) return;
   bar=t;
   double r[2], w[2];
   if(CopyBuffer(hRsi,0,1,2,r)!=2 || CopyBuffer(hWpr,0,1,2,w)!=2) return;
   double ask=SymbolInfoDouble(_Symbol,SYMBOL_ASK), bid=SymbolInfoDouble(_Symbol,SYMBOL_BID);
   bool buySig  = r[1]<InpLow  && w[1]<-80 && iClose(_Symbol,PERIOD_M1,1)>iOpen(_Symbol,PERIOD_M1,1);
   bool sellSig = r[1]>InpHigh && w[1]>-20 && iClose(_Symbol,PERIOD_M1,1)<iOpen(_Symbol,PERIOD_M1,1);
   if(b.count==0)
     {
      if(buySig) trade.Buy(InpLot);
      else if(sellSig) trade.Sell(InpLot);
      return;
     }
   if(b.count>=InpMaxTrades) return;
   if(b.dir>0 && buySig && ask<=b.lastPrice-InpAddStep*_Point) trade.Buy(InpLot,_Symbol,0,0,0,"add #"+IntegerToString(b.count+1));
   if(b.dir<0 && sellSig && bid>=b.lastPrice+InpAddStep*_Point) trade.Sell(InpLot,_Symbol,0,0,0,"add #"+IntegerToString(b.count+1));
  }
`,
  },
  {
    name: 'Session_Breakout_EA.mq5', kind: 'ea', desc: 'كسر نطاق الجلسة الآسيوية بأوامر معلقة تنتهي آخر اليوم + OnTimer',
    source: `//+------------------------------------------------------------------+
//|                                          Session_Breakout_EA.mq5 |
//|  يحسب قمة وقاع الجلسة ثم يضع Buy Stop و Sell Stop مع انتهاء يومي   |
//+------------------------------------------------------------------+
#property copyright "Robot Lab"
#include <Trade\\Trade.mqh>

input int    InpRangeStart = 0;    // بداية النطاق (ساعة السيرفر)
input int    InpRangeEnd   = 7;    // نهاية النطاق (ساعة السيرفر)
input int    InpBuffer     = 50;   // هامش فوق/تحت النطاق (نقاط)
input double InpLot        = 0.01; // اللوت
input double InpRR         = 1.5;  // نسبة الهدف إلى الوقف
input ulong  InpMagic      = 770404;

CTrade trade;
datetime placedDay=0;

int OnInit() { trade.SetExpertMagicNumber(InpMagic); EventSetTimer(60); return(INIT_SUCCEEDED); }
void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer()
  {
   MqlDateTime dt; TimeCurrent(dt);
   datetime day=TimeCurrent()-(TimeCurrent()%86400);
   if(dt.hour!=InpRangeEnd || placedDay==day) return;
   if(dt.day_of_week==0 || dt.day_of_week==6) return;
   int bars=InpRangeEnd-InpRangeStart;
   if(bars<=0) return;
   int hi=iHighest(_Symbol,PERIOD_H1,MODE_HIGH,bars,1), lo=iLowest(_Symbol,PERIOD_H1,MODE_LOW,bars,1);
   if(hi<0 || lo<0) return;
   double top=iHigh(_Symbol,PERIOD_H1,hi)+InpBuffer*_Point, bot=iLow(_Symbol,PERIOD_H1,lo)-InpBuffer*_Point;
   double range=top-bot;
   datetime exp=day+23*3600;
   trade.BuyStop(InpLot,NormalizeDouble(top,_Digits),_Symbol,NormalizeDouble(bot,_Digits),NormalizeDouble(top+range*InpRR,_Digits),ORDER_TIME_SPECIFIED,exp,"range buy");
   trade.SellStop(InpLot,NormalizeDouble(bot,_Digits),_Symbol,NormalizeDouble(top,_Digits),NormalizeDouble(bot-range*InpRR,_Digits),ORDER_TIME_SPECIFIED,exp,"range sell");
   placedDay=day;
   ObjectCreate(0,"range_"+TimeToString(day,TIME_DATE),OBJ_RECTANGLE,0,day+InpRangeStart*3600,top,day+InpRangeEnd*3600,bot);
   ObjectSetInteger(0,"range_"+TimeToString(day,TIME_DATE),OBJPROP_COLOR,clrGold);
  }

void OnTradeTransaction(const MqlTradeTransaction &trans,const MqlTradeRequest &request,const MqlTradeResult &result)
  {
   // عند تفعيل أحد الأمرين نلغي الأمر المعاكس (OCO)
   if(trans.type!=TRADE_TRANSACTION_DEAL_ADD) return;
   if(!HistoryDealSelect(trans.deal)) return;
   if(HistoryDealGetInteger(trans.deal,DEAL_ENTRY)!=DEAL_ENTRY_IN) return;
   for(int i=OrdersTotal()-1;i>=0;i--)
     {
      ulong t=OrderGetTicket(i);
      if(t>0 && OrderGetInteger(ORDER_MAGIC)==(long)InpMagic) trade.OrderDelete(t);
     }
  }

void OnTick() {}
`,
  },
  {
    name: 'ZigZag_Simple.mq5', kind: 'ind', desc: 'مؤشر زيجزاج لرسم القمم والقيعان',
    source: `//+------------------------------------------------------------------+
//|                                                ZigZag_Simple.mq5 |
//|  زيجزاج بنسبة انعكاس بالنقاط                                       |
//+------------------------------------------------------------------+
#property indicator_chart_window
#property indicator_buffers 1
#property indicator_plots   1
#property indicator_type1   DRAW_SECTION
#property indicator_color1  clrGold
#property indicator_width1  2
#property indicator_label1  "ZigZag"

input int InpReversal = 500; // الانعكاس (نقاط)

double ZZ[];

int OnInit()
  {
   SetIndexBuffer(0,ZZ,INDICATOR_DATA);
   PlotIndexSetDouble(0,PLOT_EMPTY_VALUE,0.0);
   IndicatorSetString(INDICATOR_SHORTNAME,"ZigZag("+IntegerToString(InpReversal)+")");
   return(INIT_SUCCEEDED);
  }

int OnCalculate(const int rates_total,const int prev_calculated,const datetime &time[],const double &open[],const double &high[],const double &low[],const double &close[],const long &tick_volume[],const long &volume[],const int &spread[])
  {
   if(rates_total<3) return(0);
   ArrayInitialize(ZZ,0.0);
   double rev=InpReversal*_Point;
   int dir=0, lastIdx=0;
   double lastPrice=close[0];
   for(int i=1;i<rates_total;i++)
     {
      if(dir>=0)
        {
         if(high[i]>=lastPrice || dir==0) { if(dir==0 && low[i]<lastPrice-rev) { dir=-1; lastPrice=low[i]; lastIdx=i; continue; } if(high[i]>=lastPrice) { lastPrice=high[i]; lastIdx=i; dir=1; } }
         else if(low[i]<=lastPrice-rev) { ZZ[lastIdx]=lastPrice; dir=-1; lastPrice=low[i]; lastIdx=i; }
        }
      else
        {
         if(low[i]<=lastPrice) { lastPrice=low[i]; lastIdx=i; }
         else if(high[i]>=lastPrice+rev) { ZZ[lastIdx]=lastPrice; dir=1; lastPrice=high[i]; lastIdx=i; }
        }
     }
   ZZ[lastIdx]=lastPrice;
   return(rates_total);
  }
`,
  },
  {
    name: 'Donchian_Channel.mq5', kind: 'ind', desc: 'قناة دونشيان مع تعبئة لونية',
    source: `//+------------------------------------------------------------------+
//|                                             Donchian_Channel.mq5 |
//+------------------------------------------------------------------+
#property indicator_chart_window
#property indicator_buffers 3
#property indicator_plots   2
#property indicator_type1   DRAW_FILLING
#property indicator_color1  clrDodgerBlue,clrTomato
#property indicator_label1  "Upper;Lower"
#property indicator_type2   DRAW_LINE
#property indicator_color2  clrSilver
#property indicator_style2  STYLE_DOT
#property indicator_label2  "Middle"

input int InpPeriod = 20; // الفترة

double Up[], Dn[], Mid[];

int OnInit()
  {
   SetIndexBuffer(0,Up,INDICATOR_DATA);
   SetIndexBuffer(1,Dn,INDICATOR_DATA);
   SetIndexBuffer(2,Mid,INDICATOR_DATA);
   PlotIndexSetInteger(0,PLOT_DRAW_BEGIN,InpPeriod);
   PlotIndexSetInteger(1,PLOT_DRAW_BEGIN,InpPeriod);
   return(INIT_SUCCEEDED);
  }

int OnCalculate(const int rates_total,const int prev_calculated,const datetime &time[],const double &open[],const double &high[],const double &low[],const double &close[],const long &tick_volume[],const long &volume[],const int &spread[])
  {
   int start=MathMax(InpPeriod-1,prev_calculated-1);
   for(int i=start;i<rates_total;i++)
     {
      double hh=high[i], ll=low[i];
      for(int k=1;k<InpPeriod;k++) { hh=MathMax(hh,high[i-k]); ll=MathMin(ll,low[i-k]); }
      Up[i]=hh; Dn[i]=ll; Mid[i]=(hh+ll)/2.0;
     }
   return(rates_total);
  }
`,
  },
  {
    name: 'RSI_Histogram.mq5', kind: 'ind', desc: 'RSI ملون كهستوجرام في نافذة منفصلة',
    source: `//+------------------------------------------------------------------+
//|                                                RSI_Histogram.mq5 |
//+------------------------------------------------------------------+
#property indicator_separate_window
#property indicator_buffers 3
#property indicator_plots   1
#property indicator_type1   DRAW_COLOR_HISTOGRAM
#property indicator_color1  clrLimeGreen,clrTomato,clrGray
#property indicator_width1  3
#property indicator_level1  20
#property indicator_level2  -20
#property indicator_label1  "RSI-50"

input int InpPeriod=14; // فترة RSI

double H[], C[], R[];
int hRSI;

int OnInit()
  {
   SetIndexBuffer(0,H,INDICATOR_DATA);
   SetIndexBuffer(1,C,INDICATOR_COLOR_INDEX);
   SetIndexBuffer(2,R,INDICATOR_CALCULATIONS);
   hRSI=iRSI(_Symbol,PERIOD_CURRENT,InpPeriod,PRICE_CLOSE);
   IndicatorSetInteger(INDICATOR_DIGITS,1);
   return(hRSI==INVALID_HANDLE ? INIT_FAILED : INIT_SUCCEEDED);
  }

int OnCalculate(const int rates_total,const int prev_calculated,const datetime &time[],const double &open[],const double &high[],const double &low[],const double &close[],const long &tick_volume[],const long &volume[],const int &spread[])
  {
   int n=CopyBuffer(hRSI,0,0,rates_total,R);
   if(n<rates_total) return(0);
   int start=MathMax(InpPeriod,prev_calculated-1);
   for(int i=start;i<rates_total;i++)
     {
      H[i]=R[i]-50.0;
      C[i]= H[i]>=20 ? 0 : (H[i]<=-20 ? 1 : 2);
     }
   return(rates_total);
  }
`,
  },
  {
    name: 'Fractal_Arrows.mq5', kind: 'ind', desc: 'أسهم على القمم والقيعان المكتملة (فراكتل 5 شموع)',
    source: `//+------------------------------------------------------------------+
//|                                               Fractal_Arrows.mq5 |
//+------------------------------------------------------------------+
#property indicator_chart_window
#property indicator_buffers 2
#property indicator_plots   2
#property indicator_type1   DRAW_ARROW
#property indicator_color1  clrTomato
#property indicator_label1  "Top"
#property indicator_type2   DRAW_ARROW
#property indicator_color2  clrDeepSkyBlue
#property indicator_label2  "Bottom"

double Top[], Bot[];

int OnInit()
  {
   SetIndexBuffer(0,Top,INDICATOR_DATA);
   SetIndexBuffer(1,Bot,INDICATOR_DATA);
   PlotIndexSetInteger(0,PLOT_ARROW,234);
   PlotIndexSetInteger(1,PLOT_ARROW,233);
   PlotIndexSetDouble(0,PLOT_EMPTY_VALUE,EMPTY_VALUE);
   PlotIndexSetDouble(1,PLOT_EMPTY_VALUE,EMPTY_VALUE);
   return(INIT_SUCCEEDED);
  }

int OnCalculate(const int rates_total,const int prev_calculated,const datetime &time[],const double &open[],const double &high[],const double &low[],const double &close[],const long &tick_volume[],const long &volume[],const int &spread[])
  {
   int start=MathMax(2,prev_calculated-3);
   for(int i=start;i<rates_total;i++)
     {
      Top[i]=EMPTY_VALUE; Bot[i]=EMPTY_VALUE;
      if(i>=rates_total-2) continue;
      if(high[i]>high[i-1] && high[i]>high[i-2] && high[i]>=high[i+1] && high[i]>=high[i+2]) Top[i]=high[i];
      if(low[i]<low[i-1] && low[i]<low[i-2] && low[i]<=low[i+1] && low[i]<=low[i+2]) Bot[i]=low[i];
     }
   return(rates_total);
  }
`,
  },
];
