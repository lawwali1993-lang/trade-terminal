// Built-in structures (prelude) and the standard include library, written in MQL5.
// These are original implementations of the public MQL5 standard-library APIs.

export const PRELUDE = `
struct MqlDateTime { int year; int mon; int day; int hour; int min; int sec; int day_of_week; int day_of_year; };
struct MqlTick { datetime time; double bid; double ask; double last; ulong volume; long time_msc; uint flags; double volume_real; };
struct MqlRates { datetime time; double open; double high; double low; double close; long tick_volume; int spread; long real_volume; };
struct MqlTradeRequest { ENUM_TRADE_REQUEST_ACTIONS action; ulong magic; ulong order; string symbol; double volume; double price; double stoplimit; double sl; double tp; ulong deviation; ENUM_ORDER_TYPE type; ENUM_ORDER_TYPE_FILLING type_filling; ENUM_ORDER_TYPE_TIME type_time; datetime expiration; string comment; ulong position; ulong position_by; };
struct MqlTradeResult { uint retcode; ulong deal; ulong order; double volume; double price; double bid; double ask; string comment; uint request_id; int retcode_external; };
struct MqlTradeCheckResult { uint retcode; double balance; double equity; double profit; double margin; double margin_free; double margin_level; string comment; };
struct MqlTradeTransaction { ulong deal; ulong order; string symbol; ENUM_TRADE_TRANSACTION_TYPE type; ENUM_ORDER_TYPE order_type; ENUM_ORDER_STATE order_state; ENUM_DEAL_TYPE deal_type; ENUM_ORDER_TYPE_TIME time_type; datetime time_expiration; double price; double price_trigger; double price_sl; double price_tp; double volume; ulong position; ulong position_by; };
struct MqlParam { ENUM_DATATYPE type; long integer_value; double double_value; string string_value; };
struct MqlBookInfo { ENUM_BOOK_TYPE type; double price; long volume; double volume_real; };
`;

const OBJECT = `
#define TYPE_OBJECT_BASE 0
class CObject
  {
protected:
   CObject          *m_prev;
   CObject          *m_next;
public:
                     CObject(void) { m_prev=NULL; m_next=NULL; }
                    ~CObject(void) {}
   CObject          *Prev(void) const { return(m_prev); }
   void              Prev(CObject *node) { m_prev=node; }
   CObject          *Next(void) const { return(m_next); }
   void              Next(CObject *node) { m_next=node; }
   virtual bool      Save(const int file_handle) { return(true); }
   virtual bool      Load(const int file_handle) { return(true); }
   virtual int       Type(void) const { return(0); }
   virtual int       Compare(const CObject *node,const int mode=0) const { return(0); }
  };
`;

const SYMBOLINFO = `
#include <Object.mqh>
class CSymbolInfo : public CObject
  {
protected:
   string            m_name;
   MqlTick           m_tick;
   double            m_point;
   double            m_tick_value;
   double            m_tick_size;
   double            m_contract_size;
   double            m_lots_min;
   double            m_lots_max;
   double            m_lots_step;
   double            m_lots_limit;
   double            m_swap_long;
   double            m_swap_short;
   int               m_digits;
   int               m_stops_level;
   int               m_freeze_level;
public:
                     CSymbolInfo(void) { m_name=""; }
   bool              Name(const string name) { m_name=(name==NULL || name=="") ? ::Symbol() : name; return(Refresh()); }
   string            Name(void) const { return(m_name); }
   bool              Refresh(void)
     {
      if(m_name=="") m_name=::Symbol();
      m_point=SymbolInfoDouble(m_name,SYMBOL_POINT);
      m_tick_value=SymbolInfoDouble(m_name,SYMBOL_TRADE_TICK_VALUE);
      m_tick_size=SymbolInfoDouble(m_name,SYMBOL_TRADE_TICK_SIZE);
      m_contract_size=SymbolInfoDouble(m_name,SYMBOL_TRADE_CONTRACT_SIZE);
      m_lots_min=SymbolInfoDouble(m_name,SYMBOL_VOLUME_MIN);
      m_lots_max=SymbolInfoDouble(m_name,SYMBOL_VOLUME_MAX);
      m_lots_step=SymbolInfoDouble(m_name,SYMBOL_VOLUME_STEP);
      m_lots_limit=SymbolInfoDouble(m_name,SYMBOL_VOLUME_LIMIT);
      m_swap_long=SymbolInfoDouble(m_name,SYMBOL_SWAP_LONG);
      m_swap_short=SymbolInfoDouble(m_name,SYMBOL_SWAP_SHORT);
      m_digits=(int)SymbolInfoInteger(m_name,SYMBOL_DIGITS);
      m_stops_level=(int)SymbolInfoInteger(m_name,SYMBOL_TRADE_STOPS_LEVEL);
      m_freeze_level=(int)SymbolInfoInteger(m_name,SYMBOL_TRADE_FREEZE_LEVEL);
      return(RefreshRates());
     }
   bool              RefreshRates(void) { if(m_name=="") m_name=::Symbol(); return(SymbolInfoTick(m_name,m_tick)); }
   bool              Select(void) const { return(true); }
   bool              Select(const bool select) { return(true); }
   bool              IsSynchronized(void) const { return(true); }
   ulong             Volume(void) const { return(m_tick.volume); }
   datetime          Time(void) const { return(m_tick.time); }
   int               Spread(void) const { return((int)SymbolInfoInteger(m_name,SYMBOL_SPREAD)); }
   bool              SpreadFloat(void) const { return(true); }
   int               TicksBookDepth(void) const { return(0); }
   int               StopsLevel(void) const { return(m_stops_level); }
   int               FreezeLevel(void) const { return(m_freeze_level); }
   double            Bid(void) const { return(m_tick.bid); }
   double            BidHigh(void) const { return(SymbolInfoDouble(m_name,SYMBOL_BIDHIGH)); }
   double            BidLow(void) const { return(SymbolInfoDouble(m_name,SYMBOL_BIDLOW)); }
   double            Ask(void) const { return(m_tick.ask); }
   double            AskHigh(void) const { return(SymbolInfoDouble(m_name,SYMBOL_ASKHIGH)); }
   double            AskLow(void) const { return(SymbolInfoDouble(m_name,SYMBOL_ASKLOW)); }
   double            Last(void) const { return(m_tick.last); }
   double            Point(void) const { return(m_point); }
   double            TickValue(void) const { return(m_tick_value); }
   double            TickValueProfit(void) const { return(m_tick_value); }
   double            TickValueLoss(void) const { return(m_tick_value); }
   double            TickSize(void) const { return(m_tick_size); }
   double            ContractSize(void) const { return(m_contract_size); }
   double            LotsMin(void) const { return(m_lots_min); }
   double            LotsMax(void) const { return(m_lots_max); }
   double            LotsStep(void) const { return(m_lots_step); }
   double            LotsLimit(void) const { return(m_lots_limit); }
   double            SwapLong(void) const { return(m_swap_long); }
   double            SwapShort(void) const { return(m_swap_short); }
   int               Digits(void) const { return(m_digits); }
   ENUM_SYMBOL_TRADE_MODE TradeMode(void) const { return((ENUM_SYMBOL_TRADE_MODE)SymbolInfoInteger(m_name,SYMBOL_TRADE_MODE)); }
   ENUM_SYMBOL_TRADE_EXECUTION TradeExecution(void) const { return((ENUM_SYMBOL_TRADE_EXECUTION)SymbolInfoInteger(m_name,SYMBOL_TRADE_EXEMODE)); }
   ENUM_SYMBOL_CALC_MODE TradeCalcMode(void) const { return((ENUM_SYMBOL_CALC_MODE)SymbolInfoInteger(m_name,SYMBOL_TRADE_CALC_MODE)); }
   int               TradeFillFlags(void) const { return((int)SymbolInfoInteger(m_name,SYMBOL_FILLING_MODE)); }
   int               OrderMode(void) const { return((int)SymbolInfoInteger(m_name,SYMBOL_ORDER_MODE)); }
   double            MarginInitial(void) const { return(SymbolInfoDouble(m_name,SYMBOL_MARGIN_INITIAL)); }
   double            MarginMaintenance(void) const { return(SymbolInfoDouble(m_name,SYMBOL_MARGIN_MAINTENANCE)); }
   double            MarginHedged(void) const { return(SymbolInfoDouble(m_name,SYMBOL_MARGIN_HEDGED)); }
   string            CurrencyBase(void) const { return(SymbolInfoString(m_name,SYMBOL_CURRENCY_BASE)); }
   string            CurrencyProfit(void) const { return(SymbolInfoString(m_name,SYMBOL_CURRENCY_PROFIT)); }
   string            CurrencyMargin(void) const { return(SymbolInfoString(m_name,SYMBOL_CURRENCY_MARGIN)); }
   string            Description(void) const { return(SymbolInfoString(m_name,SYMBOL_DESCRIPTION)); }
   string            Path(void) const { return(SymbolInfoString(m_name,SYMBOL_PATH)); }
   bool              InfoInteger(const ENUM_SYMBOL_INFO_INTEGER prop_id,long &var) const { return(SymbolInfoInteger(m_name,prop_id,var)); }
   bool              InfoDouble(const ENUM_SYMBOL_INFO_DOUBLE prop_id,double &var) const { return(SymbolInfoDouble(m_name,prop_id,var)); }
   bool              InfoString(const ENUM_SYMBOL_INFO_STRING prop_id,string &var) const { return(SymbolInfoString(m_name,prop_id,var)); }
   double            NormalizePrice(const double price) const
     {
      if(m_tick_size!=0.0) return(NormalizeDouble(MathRound(price/m_tick_size)*m_tick_size,m_digits));
      return(NormalizeDouble(price,m_digits));
     }
   bool              CheckMarketWatch(void) { return(true); }
  };
`;

const ACCOUNTINFO = `
#include <Object.mqh>
class CAccountInfo : public CObject
  {
public:
                     CAccountInfo(void) {}
   long              Login(void) const { return(AccountInfoInteger(ACCOUNT_LOGIN)); }
   ENUM_ACCOUNT_TRADE_MODE TradeMode(void) const { return((ENUM_ACCOUNT_TRADE_MODE)AccountInfoInteger(ACCOUNT_TRADE_MODE)); }
   string            TradeModeDescription(void) const { return("Demo trading account"); }
   long              Leverage(void) const { return(AccountInfoInteger(ACCOUNT_LEVERAGE)); }
   ENUM_ACCOUNT_STOPOUT_MODE StopoutMode(void) const { return((ENUM_ACCOUNT_STOPOUT_MODE)AccountInfoInteger(ACCOUNT_MARGIN_SO_MODE)); }
   ENUM_ACCOUNT_MARGIN_MODE MarginMode(void) const { return((ENUM_ACCOUNT_MARGIN_MODE)AccountInfoInteger(ACCOUNT_MARGIN_MODE)); }
   string            MarginModeDescription(void) const { return(MarginMode()==ACCOUNT_MARGIN_MODE_RETAIL_HEDGING ? "Retail hedging" : "Retail netting"); }
   bool              TradeAllowed(void) const { return((bool)AccountInfoInteger(ACCOUNT_TRADE_ALLOWED)); }
   bool              TradeExpert(void) const { return((bool)AccountInfoInteger(ACCOUNT_TRADE_EXPERT)); }
   int               LimitOrders(void) const { return((int)AccountInfoInteger(ACCOUNT_LIMIT_ORDERS)); }
   double            Balance(void) const { return(AccountInfoDouble(ACCOUNT_BALANCE)); }
   double            Credit(void) const { return(AccountInfoDouble(ACCOUNT_CREDIT)); }
   double            Profit(void) const { return(AccountInfoDouble(ACCOUNT_PROFIT)); }
   double            Equity(void) const { return(AccountInfoDouble(ACCOUNT_EQUITY)); }
   double            Margin(void) const { return(AccountInfoDouble(ACCOUNT_MARGIN)); }
   double            FreeMargin(void) const { return(AccountInfoDouble(ACCOUNT_MARGIN_FREE)); }
   double            MarginLevel(void) const { return(AccountInfoDouble(ACCOUNT_MARGIN_LEVEL)); }
   double            MarginCall(void) const { return(AccountInfoDouble(ACCOUNT_MARGIN_SO_CALL)); }
   double            MarginStopOut(void) const { return(AccountInfoDouble(ACCOUNT_MARGIN_SO_SO)); }
   string            Name(void) const { return(AccountInfoString(ACCOUNT_NAME)); }
   string            Server(void) const { return(AccountInfoString(ACCOUNT_SERVER)); }
   string            Currency(void) const { return(AccountInfoString(ACCOUNT_CURRENCY)); }
   string            Company(void) const { return(AccountInfoString(ACCOUNT_COMPANY)); }
   long              InfoInteger(const ENUM_ACCOUNT_INFO_INTEGER prop_id) const { return(AccountInfoInteger(prop_id)); }
   double            InfoDouble(const ENUM_ACCOUNT_INFO_DOUBLE prop_id) const { return(AccountInfoDouble(prop_id)); }
   string            InfoString(const ENUM_ACCOUNT_INFO_STRING prop_id) const { return(AccountInfoString(prop_id)); }
   double            OrderProfitCheck(const string symbol,const ENUM_ORDER_TYPE trade_operation,const double volume,const double price_open,const double price_close) const
     { double p=0.0; if(!OrderCalcProfit(trade_operation,symbol,volume,price_open,price_close,p)) return(EMPTY_VALUE); return(p); }
   double            MarginCheck(const string symbol,const ENUM_ORDER_TYPE trade_operation,const double volume,const double price) const
     { double m=0.0; if(!OrderCalcMargin(trade_operation,symbol,volume,price,m)) return(EMPTY_VALUE); return(m); }
   double            FreeMarginCheck(const string symbol,const ENUM_ORDER_TYPE trade_operation,const double volume,const double price) const
     { return(FreeMargin()-MarginCheck(symbol,trade_operation,volume,price)); }
   double            MaxLotCheck(const string symbol,const ENUM_ORDER_TYPE trade_operation,const double price,const double percent=100) const
     {
      double margin=0.0;
      if(!OrderCalcMargin(trade_operation,symbol,1.0,price,margin) || margin<=0.0) return(0.0);
      double vol=FreeMargin()*percent/100.0/margin;
      double step=SymbolInfoDouble(symbol,SYMBOL_VOLUME_STEP);
      double minv=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MIN);
      double maxv=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MAX);
      if(step>0) vol=MathFloor(vol/step)*step;
      if(vol<minv) return(0.0);
      if(vol>maxv) vol=maxv;
      return(NormalizeDouble(vol,8));
     }
  };
`;

const POSITIONINFO = `
#include <Object.mqh>
class CPositionInfo : public CObject
  {
protected:
   ulong             m_ticket;
   ENUM_POSITION_TYPE m_type;
   double            m_volume;
   double            m_price;
   double            m_stop_loss;
   double            m_take_profit;
public:
                     CPositionInfo(void) { m_ticket=0; }
   ulong             Ticket(void) const { return((ulong)PositionGetInteger(POSITION_TICKET)); }
   datetime          Time(void) const { return((datetime)PositionGetInteger(POSITION_TIME)); }
   ulong             TimeMsc(void) const { return((ulong)PositionGetInteger(POSITION_TIME_MSC)); }
   datetime          TimeUpdate(void) const { return((datetime)PositionGetInteger(POSITION_TIME_UPDATE)); }
   ulong             TimeUpdateMsc(void) const { return((ulong)PositionGetInteger(POSITION_TIME_UPDATE_MSC)); }
   ENUM_POSITION_TYPE PositionType(void) const { return((ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE)); }
   string            TypeDescription(void) const { return(PositionType()==POSITION_TYPE_BUY ? "buy" : "sell"); }
   long              Magic(void) const { return(PositionGetInteger(POSITION_MAGIC)); }
   long              Identifier(void) const { return(PositionGetInteger(POSITION_IDENTIFIER)); }
   double            Volume(void) const { return(PositionGetDouble(POSITION_VOLUME)); }
   double            PriceOpen(void) const { return(PositionGetDouble(POSITION_PRICE_OPEN)); }
   double            StopLoss(void) const { return(PositionGetDouble(POSITION_SL)); }
   double            TakeProfit(void) const { return(PositionGetDouble(POSITION_TP)); }
   double            PriceCurrent(void) const { return(PositionGetDouble(POSITION_PRICE_CURRENT)); }
   double            Commission(void) const { return(PositionGetDouble(POSITION_COMMISSION)); }
   double            Swap(void) const { return(PositionGetDouble(POSITION_SWAP)); }
   double            Profit(void) const { return(PositionGetDouble(POSITION_PROFIT)); }
   string            Symbol(void) const { return(PositionGetString(POSITION_SYMBOL)); }
   string            Comment(void) const { return(PositionGetString(POSITION_COMMENT)); }
   string            ExternalId(void) const { return(PositionGetString(POSITION_EXTERNAL_ID)); }
   bool              InfoInteger(const ENUM_POSITION_PROPERTY_INTEGER prop_id,long &var) const { return(PositionGetInteger(prop_id,var)); }
   bool              InfoDouble(const ENUM_POSITION_PROPERTY_DOUBLE prop_id,double &var) const { return(PositionGetDouble(prop_id,var)); }
   bool              InfoString(const ENUM_POSITION_PROPERTY_STRING prop_id,string &var) const { return(PositionGetString(prop_id,var)); }
   bool              Select(const string symbol) { return(PositionSelect(symbol)); }
   bool              SelectByMagic(const string symbol,const ulong magic)
     {
      for(int i=PositionsTotal()-1;i>=0;i--)
        {
         ulong t=PositionGetTicket(i);
         if(t==0) continue;
         if(PositionGetString(POSITION_SYMBOL)==symbol && (ulong)PositionGetInteger(POSITION_MAGIC)==magic) return(true);
        }
      return(false);
     }
   bool              SelectByTicket(const ulong ticket) { if(PositionSelectByTicket(ticket)) { m_ticket=ticket; return(true); } m_ticket=0; return(false); }
   bool              SelectByIndex(const int index) { ulong t=PositionGetTicket(index); if(t==0) return(false); m_ticket=t; return(true); }
   void              StoreState(void) { m_type=PositionType(); m_volume=Volume(); m_price=PriceOpen(); m_stop_loss=StopLoss(); m_take_profit=TakeProfit(); }
   bool              CheckState(void)
     {
      if(m_type==PositionType() && m_volume==Volume() && m_price==PriceOpen() && m_stop_loss==StopLoss() && m_take_profit==TakeProfit()) return(false);
      return(true);
     }
  };
`;

const ORDERINFO = `
#include <Object.mqh>
class COrderInfo : public CObject
  {
protected:
   ulong             m_ticket;
public:
                     COrderInfo(void) { m_ticket=0; }
   ulong             Ticket(void) const { return(m_ticket); }
   datetime          TimeSetup(void) const { return((datetime)OrderGetInteger(ORDER_TIME_SETUP)); }
   ulong             TimeSetupMsc(void) const { return((ulong)OrderGetInteger(ORDER_TIME_SETUP_MSC)); }
   datetime          TimeDone(void) const { return((datetime)OrderGetInteger(ORDER_TIME_DONE)); }
   ENUM_ORDER_TYPE   OrderType(void) const { return((ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE)); }
   string            TypeDescription(void) const { return(StringSubstr(EnumToString(OrderType()),11)); }
   ENUM_ORDER_STATE  State(void) const { return((ENUM_ORDER_STATE)OrderGetInteger(ORDER_STATE)); }
   datetime          TimeExpiration(void) const { return((datetime)OrderGetInteger(ORDER_TIME_EXPIRATION)); }
   ENUM_ORDER_TYPE_FILLING TypeFilling(void) const { return((ENUM_ORDER_TYPE_FILLING)OrderGetInteger(ORDER_TYPE_FILLING)); }
   ENUM_ORDER_TYPE_TIME TypeTime(void) const { return((ENUM_ORDER_TYPE_TIME)OrderGetInteger(ORDER_TYPE_TIME)); }
   long              Magic(void) const { return(OrderGetInteger(ORDER_MAGIC)); }
   long              PositionId(void) const { return(OrderGetInteger(ORDER_POSITION_ID)); }
   double            VolumeInitial(void) const { return(OrderGetDouble(ORDER_VOLUME_INITIAL)); }
   double            VolumeCurrent(void) const { return(OrderGetDouble(ORDER_VOLUME_CURRENT)); }
   double            PriceOpen(void) const { return(OrderGetDouble(ORDER_PRICE_OPEN)); }
   double            StopLoss(void) const { return(OrderGetDouble(ORDER_SL)); }
   double            TakeProfit(void) const { return(OrderGetDouble(ORDER_TP)); }
   double            PriceCurrent(void) const { return(OrderGetDouble(ORDER_PRICE_CURRENT)); }
   double            PriceStopLimit(void) const { return(OrderGetDouble(ORDER_PRICE_STOPLIMIT)); }
   string            Symbol(void) const { return(OrderGetString(ORDER_SYMBOL)); }
   string            Comment(void) const { return(OrderGetString(ORDER_COMMENT)); }
   bool              InfoInteger(const ENUM_ORDER_PROPERTY_INTEGER prop_id,long &var) const { return(OrderGetInteger(prop_id,var)); }
   bool              InfoDouble(const ENUM_ORDER_PROPERTY_DOUBLE prop_id,double &var) const { return(OrderGetDouble(prop_id,var)); }
   bool              InfoString(const ENUM_ORDER_PROPERTY_STRING prop_id,string &var) const { return(OrderGetString(prop_id,var)); }
   bool              Select(void) { return(OrderSelect(m_ticket)); }
   bool              Select(const ulong ticket) { if(OrderSelect(ticket)) { m_ticket=ticket; return(true); } m_ticket=0; return(false); }
   bool              SelectByIndex(const int index) { ulong t=OrderGetTicket(index); if(t==0) { m_ticket=0; return(false); } m_ticket=t; return(true); }
   void              StoreState(void) {}
   bool              CheckState(void) { return(false); }
  };
`;

const DEALINFO = `
#include <Object.mqh>
class CDealInfo : public CObject
  {
protected:
   ulong             m_ticket;
public:
                     CDealInfo(void) { m_ticket=0; }
   void              Ticket(const ulong ticket) { m_ticket=ticket; }
   ulong             Ticket(void) const { return(m_ticket); }
   long              Order(void) const { return(HistoryDealGetInteger(m_ticket,DEAL_ORDER)); }
   datetime          Time(void) const { return((datetime)HistoryDealGetInteger(m_ticket,DEAL_TIME)); }
   ulong             TimeMsc(void) const { return((ulong)HistoryDealGetInteger(m_ticket,DEAL_TIME_MSC)); }
   ENUM_DEAL_TYPE    DealType(void) const { return((ENUM_DEAL_TYPE)HistoryDealGetInteger(m_ticket,DEAL_TYPE)); }
   string            TypeDescription(void) const { return(StringSubstr(EnumToString(DealType()),10)); }
   ENUM_DEAL_ENTRY   Entry(void) const { return((ENUM_DEAL_ENTRY)HistoryDealGetInteger(m_ticket,DEAL_ENTRY)); }
   string            EntryDescription(void) const { return(StringSubstr(EnumToString(Entry()),11)); }
   long              Magic(void) const { return(HistoryDealGetInteger(m_ticket,DEAL_MAGIC)); }
   long              PositionId(void) const { return(HistoryDealGetInteger(m_ticket,DEAL_POSITION_ID)); }
   double            Volume(void) const { return(HistoryDealGetDouble(m_ticket,DEAL_VOLUME)); }
   double            Price(void) const { return(HistoryDealGetDouble(m_ticket,DEAL_PRICE)); }
   double            Commission(void) const { return(HistoryDealGetDouble(m_ticket,DEAL_COMMISSION)); }
   double            Swap(void) const { return(HistoryDealGetDouble(m_ticket,DEAL_SWAP)); }
   double            Profit(void) const { return(HistoryDealGetDouble(m_ticket,DEAL_PROFIT)); }
   string            Symbol(void) const { return(HistoryDealGetString(m_ticket,DEAL_SYMBOL)); }
   string            Comment(void) const { return(HistoryDealGetString(m_ticket,DEAL_COMMENT)); }
   bool              InfoInteger(const ENUM_DEAL_PROPERTY_INTEGER prop_id,long &var) const { return(HistoryDealGetInteger(m_ticket,prop_id,var)); }
   bool              InfoDouble(const ENUM_DEAL_PROPERTY_DOUBLE prop_id,double &var) const { return(HistoryDealGetDouble(m_ticket,prop_id,var)); }
   bool              InfoString(const ENUM_DEAL_PROPERTY_STRING prop_id,string &var) const { return(HistoryDealGetString(m_ticket,prop_id,var)); }
   bool              SelectByIndex(const int index) { ulong t=HistoryDealGetTicket(index); if(t==0) return(false); m_ticket=t; return(true); }
  };
`;

const HISTORYORDERINFO = `
#include <Object.mqh>
class CHistoryOrderInfo : public CObject
  {
protected:
   ulong             m_ticket;
public:
                     CHistoryOrderInfo(void) { m_ticket=0; }
   void              Ticket(const ulong ticket) { m_ticket=ticket; }
   ulong             Ticket(void) const { return(m_ticket); }
   datetime          TimeSetup(void) const { return((datetime)HistoryOrderGetInteger(m_ticket,ORDER_TIME_SETUP)); }
   datetime          TimeDone(void) const { return((datetime)HistoryOrderGetInteger(m_ticket,ORDER_TIME_DONE)); }
   ENUM_ORDER_TYPE   OrderType(void) const { return((ENUM_ORDER_TYPE)HistoryOrderGetInteger(m_ticket,ORDER_TYPE)); }
   ENUM_ORDER_STATE  State(void) const { return((ENUM_ORDER_STATE)HistoryOrderGetInteger(m_ticket,ORDER_STATE)); }
   long              Magic(void) const { return(HistoryOrderGetInteger(m_ticket,ORDER_MAGIC)); }
   long              PositionId(void) const { return(HistoryOrderGetInteger(m_ticket,ORDER_POSITION_ID)); }
   double            VolumeInitial(void) const { return(HistoryOrderGetDouble(m_ticket,ORDER_VOLUME_INITIAL)); }
   double            VolumeCurrent(void) const { return(HistoryOrderGetDouble(m_ticket,ORDER_VOLUME_CURRENT)); }
   double            PriceOpen(void) const { return(HistoryOrderGetDouble(m_ticket,ORDER_PRICE_OPEN)); }
   double            StopLoss(void) const { return(HistoryOrderGetDouble(m_ticket,ORDER_SL)); }
   double            TakeProfit(void) const { return(HistoryOrderGetDouble(m_ticket,ORDER_TP)); }
   string            Symbol(void) const { return(HistoryOrderGetString(m_ticket,ORDER_SYMBOL)); }
   string            Comment(void) const { return(HistoryOrderGetString(m_ticket,ORDER_COMMENT)); }
   bool              SelectByIndex(const int index) { ulong t=HistoryOrderGetTicket(index); if(t==0) return(false); m_ticket=t; return(true); }
  };
`;

const TRADE = `
#include <Object.mqh>
#include <Trade\\SymbolInfo.mqh>
#include <Trade\\AccountInfo.mqh>
#include <Trade\\PositionInfo.mqh>
#include <Trade\\OrderInfo.mqh>
#include <Trade\\DealInfo.mqh>
#include <Trade\\HistoryOrderInfo.mqh>
enum ENUM_LOG_LEVELS { LOG_LEVEL_NO=0, LOG_LEVEL_ERRORS=1, LOG_LEVEL_ALL=2 };
class CTrade : public CObject
  {
protected:
   MqlTradeRequest   m_request;
   MqlTradeResult    m_result;
   MqlTradeCheckResult m_check_result;
   bool              m_async_mode;
   ulong             m_magic;
   ulong             m_deviation;
   ENUM_ORDER_TYPE_FILLING m_type_filling;
   ENUM_ACCOUNT_MARGIN_MODE m_margin_mode;
   ENUM_LOG_LEVELS   m_log_level;
   void              ClearStructures(void) { ZeroMemory(m_request); ZeroMemory(m_result); ZeroMemory(m_check_result); }
   bool              IsStopped(const string function) { return(false); }
   string            FormatRequestText(void)
     {
      string type=StringSubstr(EnumToString(m_request.type),11);
      StringToLower(type);
      StringReplace(type,"_"," ");
      int digits=(int)SymbolInfoInteger(m_request.symbol,SYMBOL_DIGITS);
      string s=(m_request.action==TRADE_ACTION_DEAL ? "market " : "")+type+" "+DoubleToString(m_request.volume,2)+" "+m_request.symbol;
      if(m_request.action==TRADE_ACTION_PENDING) s=s+" at "+DoubleToString(m_request.price,digits);
      if(m_request.sl!=0.0) s=s+" sl: "+DoubleToString(m_request.sl,digits);
      if(m_request.tp!=0.0) s=s+" tp: "+DoubleToString(m_request.tp,digits);
      return(s);
     }
public:
                     CTrade(void) { m_async_mode=false; m_magic=0; m_deviation=10; m_type_filling=ORDER_FILLING_FOK; m_margin_mode=ACCOUNT_MARGIN_MODE_RETAIL_HEDGING; m_log_level=LOG_LEVEL_ERRORS; ClearStructures(); }
                    ~CTrade(void) {}
   void              LogLevel(const ENUM_LOG_LEVELS log_level) { m_log_level=log_level; }
   void              Request(MqlTradeRequest &request) const { request=m_request; }
   ENUM_TRADE_REQUEST_ACTIONS RequestAction(void) const { return(m_request.action); }
   string            RequestActionDescription(void) const { return(EnumToString(m_request.action)); }
   ulong             RequestMagic(void) const { return(m_request.magic); }
   ulong             RequestOrder(void) const { return(m_request.order); }
   ulong             RequestPosition(void) const { return(m_request.position); }
   ulong             RequestPositionBy(void) const { return(m_request.position_by); }
   string            RequestSymbol(void) const { return(m_request.symbol); }
   double            RequestVolume(void) const { return(m_request.volume); }
   double            RequestPrice(void) const { return(m_request.price); }
   double            RequestStopLimit(void) const { return(m_request.stoplimit); }
   double            RequestSL(void) const { return(m_request.sl); }
   double            RequestTP(void) const { return(m_request.tp); }
   ulong             RequestDeviation(void) const { return(m_request.deviation); }
   ENUM_ORDER_TYPE   RequestType(void) const { return(m_request.type); }
   string            RequestTypeDescription(void) const { return(EnumToString(m_request.type)); }
   ENUM_ORDER_TYPE_FILLING RequestTypeFilling(void) const { return(m_request.type_filling); }
   ENUM_ORDER_TYPE_TIME RequestTypeTime(void) const { return(m_request.type_time); }
   datetime          RequestExpiration(void) const { return(m_request.expiration); }
   string            RequestComment(void) const { return(m_request.comment); }
   void              Result(MqlTradeResult &result) const { result=m_result; }
   uint              ResultRetcode(void) const { return(m_result.retcode); }
   string            ResultRetcodeDescription(void) const { return(TradeRetcodeDescription(m_result.retcode)); }
   int               ResultRetcodeExternal(void) const { return(m_result.retcode_external); }
   ulong             ResultDeal(void) const { return(m_result.deal); }
   ulong             ResultOrder(void) const { return(m_result.order); }
   double            ResultVolume(void) const { return(m_result.volume); }
   double            ResultPrice(void) const { return(m_result.price); }
   double            ResultBid(void) const { return(m_result.bid); }
   double            ResultAsk(void) const { return(m_result.ask); }
   string            ResultComment(void) const { return(m_result.comment); }
   void              CheckResult(MqlTradeCheckResult &check_result) const { check_result=m_check_result; }
   uint              CheckResultRetcode(void) const { return(m_check_result.retcode); }
   string            CheckResultRetcodeDescription(void) const { return(TradeRetcodeDescription(m_check_result.retcode)); }
   double            CheckResultBalance(void) const { return(m_check_result.balance); }
   double            CheckResultEquity(void) const { return(m_check_result.equity); }
   double            CheckResultProfit(void) const { return(m_check_result.profit); }
   double            CheckResultMargin(void) const { return(m_check_result.margin); }
   double            CheckResultMarginFree(void) const { return(m_check_result.margin_free); }
   double            CheckResultMarginLevel(void) const { return(m_check_result.margin_level); }
   string            CheckResultComment(void) const { return(m_check_result.comment); }
   void              SetAsyncMode(const bool mode) { m_async_mode=mode; }
   void              SetExpertMagicNumber(const ulong magic) { m_magic=magic; }
   void              SetDeviationInPoints(const ulong deviation) { m_deviation=deviation; }
   void              SetTypeFilling(const ENUM_ORDER_TYPE_FILLING filling) { m_type_filling=filling; }
   bool              SetTypeFillingBySymbol(const string symbol)
     {
      uint filling=(uint)SymbolInfoInteger(symbol,SYMBOL_FILLING_MODE);
      if((filling&SYMBOL_FILLING_FOK)==SYMBOL_FILLING_FOK) { m_type_filling=ORDER_FILLING_FOK; return(true); }
      if((filling&SYMBOL_FILLING_IOC)==SYMBOL_FILLING_IOC) { m_type_filling=ORDER_FILLING_IOC; return(true); }
      m_type_filling=ORDER_FILLING_RETURN;
      return(true);
     }
   void              SetMarginMode(void) { m_margin_mode=(ENUM_ACCOUNT_MARGIN_MODE)AccountInfoInteger(ACCOUNT_MARGIN_MODE); }
   bool              IsHedging(void) const { return(m_margin_mode==ACCOUNT_MARGIN_MODE_RETAIL_HEDGING); }
   virtual bool      OrderCheck(const MqlTradeRequest &request,MqlTradeCheckResult &check_result) { return(::OrderCheck(request,check_result)); }
   virtual bool      OrderSend(const MqlTradeRequest &request,MqlTradeResult &result)
     {
      bool res;
      string action="";
      string fmt="";
      if(m_async_mode) res=::OrderSendAsync(request,result);
      else res=::OrderSend(request,result);
      if(res && result.retcode!=TRADE_RETCODE_DONE && result.retcode!=TRADE_RETCODE_PLACED && result.retcode!=TRADE_RETCODE_DONE_PARTIAL) res=false;
      if(m_log_level>LOG_LEVEL_NO)
        {
         if(!res) PrintFormat("CTrade::OrderSend: %s [%s]",FormatRequestText(),TradeRetcodeDescription(result.retcode));
         else if(m_log_level>LOG_LEVEL_ERRORS) PrintFormat("CTrade::OrderSend: %s [%s]",FormatRequestText(),TradeRetcodeDescription(result.retcode));
        }
      return(res);
     }
   bool              PositionOpen(const string symbol,const ENUM_ORDER_TYPE order_type,const double volume,const double price,const double sl,const double tp,const string comment="")
     {
      ClearStructures();
      if(order_type!=ORDER_TYPE_BUY && order_type!=ORDER_TYPE_SELL) { m_result.retcode=TRADE_RETCODE_INVALID; m_result.comment="Invalid order type"; return(false); }
      m_request.action=TRADE_ACTION_DEAL;
      m_request.symbol=symbol;
      m_request.magic=m_magic;
      m_request.volume=volume;
      m_request.type=order_type;
      m_request.price=price;
      m_request.sl=sl;
      m_request.tp=tp;
      m_request.deviation=m_deviation;
      m_request.type_filling=m_type_filling;
      m_request.comment=comment;
      return(OrderSend(m_request,m_result));
     }
   bool              PositionModify(const string symbol,const double sl,const double tp)
     {
      if(!PositionSelect(symbol)) return(false);
      return(PositionModify((ulong)PositionGetInteger(POSITION_TICKET),sl,tp));
     }
   bool              PositionModify(const ulong ticket,const double sl,const double tp)
     {
      if(!PositionSelectByTicket(ticket)) return(false);
      ClearStructures();
      m_request.action=TRADE_ACTION_SLTP;
      m_request.position=ticket;
      m_request.symbol=PositionGetString(POSITION_SYMBOL);
      m_request.magic=m_magic;
      m_request.sl=sl;
      m_request.tp=tp;
      return(OrderSend(m_request,m_result));
     }
   bool              PositionClose(const string symbol,const ulong deviation=ULONG_MAX)
     {
      if(!PositionSelect(symbol)) return(false);
      return(PositionClose((ulong)PositionGetInteger(POSITION_TICKET),deviation));
     }
   bool              PositionClose(const ulong ticket,const ulong deviation=ULONG_MAX)
     {
      if(!PositionSelectByTicket(ticket)) return(false);
      string symbol=PositionGetString(POSITION_SYMBOL);
      ClearStructures();
      ENUM_POSITION_TYPE ptype=(ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      m_request.action=TRADE_ACTION_DEAL;
      m_request.position=ticket;
      m_request.symbol=symbol;
      m_request.volume=PositionGetDouble(POSITION_VOLUME);
      m_request.magic=m_magic;
      m_request.deviation=(deviation==ULONG_MAX) ? m_deviation : deviation;
      m_request.type_filling=m_type_filling;
      if(ptype==POSITION_TYPE_BUY) { m_request.type=ORDER_TYPE_SELL; m_request.price=SymbolInfoDouble(symbol,SYMBOL_BID); }
      else { m_request.type=ORDER_TYPE_BUY; m_request.price=SymbolInfoDouble(symbol,SYMBOL_ASK); }
      return(OrderSend(m_request,m_result));
     }
   bool              PositionCloseBy(const ulong ticket,const ulong ticket_by)
     {
      if(!PositionSelectByTicket(ticket)) return(false);
      string symbol=PositionGetString(POSITION_SYMBOL);
      ClearStructures();
      m_request.action=TRADE_ACTION_CLOSE_BY;
      m_request.position=ticket;
      m_request.position_by=ticket_by;
      m_request.symbol=symbol;
      m_request.magic=m_magic;
      return(OrderSend(m_request,m_result));
     }
   bool              PositionClosePartial(const string symbol,const double volume,const ulong deviation=ULONG_MAX)
     {
      if(!PositionSelect(symbol)) return(false);
      return(PositionClosePartial((ulong)PositionGetInteger(POSITION_TICKET),volume,deviation));
     }
   bool              PositionClosePartial(const ulong ticket,const double volume,const ulong deviation=ULONG_MAX)
     {
      if(!PositionSelectByTicket(ticket)) return(false);
      string symbol=PositionGetString(POSITION_SYMBOL);
      ClearStructures();
      ENUM_POSITION_TYPE ptype=(ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      double pv=PositionGetDouble(POSITION_VOLUME);
      m_request.action=TRADE_ACTION_DEAL;
      m_request.position=ticket;
      m_request.symbol=symbol;
      m_request.volume=(volume>pv) ? pv : volume;
      m_request.magic=m_magic;
      m_request.deviation=(deviation==ULONG_MAX) ? m_deviation : deviation;
      m_request.type_filling=m_type_filling;
      if(ptype==POSITION_TYPE_BUY) { m_request.type=ORDER_TYPE_SELL; m_request.price=SymbolInfoDouble(symbol,SYMBOL_BID); }
      else { m_request.type=ORDER_TYPE_BUY; m_request.price=SymbolInfoDouble(symbol,SYMBOL_ASK); }
      return(OrderSend(m_request,m_result));
     }
   bool              OrderOpen(const string symbol,const ENUM_ORDER_TYPE order_type,const double volume,const double limit_price,const double price,const double sl,const double tp,ENUM_ORDER_TYPE_TIME type_time=ORDER_TIME_GTC,const datetime expiration=0,const string comment="")
     {
      ClearStructures();
      if(order_type==ORDER_TYPE_BUY || order_type==ORDER_TYPE_SELL) { m_result.retcode=TRADE_RETCODE_INVALID; m_result.comment="Invalid order type"; return(false); }
      if(expiration==0 && type_time==ORDER_TIME_SPECIFIED) type_time=ORDER_TIME_GTC;
      m_request.action=TRADE_ACTION_PENDING;
      m_request.symbol=symbol;
      m_request.magic=m_magic;
      m_request.volume=volume;
      m_request.type=order_type;
      m_request.stoplimit=limit_price;
      m_request.price=price;
      m_request.sl=sl;
      m_request.tp=tp;
      m_request.type_time=type_time;
      m_request.expiration=expiration;
      m_request.type_filling=m_type_filling;
      m_request.comment=comment;
      return(OrderSend(m_request,m_result));
     }
   bool              OrderModify(const ulong ticket,const double price,const double sl,const double tp,const ENUM_ORDER_TYPE_TIME type_time,const datetime expiration,const double stoplimit=0.0)
     {
      if(!OrderSelect(ticket)) return(false);
      ClearStructures();
      m_request.symbol=OrderGetString(ORDER_SYMBOL);
      m_request.action=TRADE_ACTION_MODIFY;
      m_request.magic=m_magic;
      m_request.order=ticket;
      m_request.price=price;
      m_request.stoplimit=stoplimit;
      m_request.sl=sl;
      m_request.tp=tp;
      m_request.type_time=type_time;
      m_request.expiration=expiration;
      return(OrderSend(m_request,m_result));
     }
   bool              OrderDelete(const ulong ticket)
     {
      ClearStructures();
      m_request.action=TRADE_ACTION_REMOVE;
      m_request.magic=m_magic;
      m_request.order=ticket;
      return(OrderSend(m_request,m_result));
     }
   bool              Buy(const double volume,const string symbol=NULL,double price=0.0,const double sl=0.0,const double tp=0.0,const string comment="")
     {
      string sym=(symbol==NULL || symbol=="") ? ::Symbol() : symbol;
      if(price==0.0) price=SymbolInfoDouble(sym,SYMBOL_ASK);
      return(PositionOpen(sym,ORDER_TYPE_BUY,volume,price,sl,tp,comment));
     }
   bool              Sell(const double volume,const string symbol=NULL,double price=0.0,const double sl=0.0,const double tp=0.0,const string comment="")
     {
      string sym=(symbol==NULL || symbol=="") ? ::Symbol() : symbol;
      if(price==0.0) price=SymbolInfoDouble(sym,SYMBOL_BID);
      return(PositionOpen(sym,ORDER_TYPE_SELL,volume,price,sl,tp,comment));
     }
   bool              BuyLimit(const double volume,const double price,const string symbol=NULL,const double sl=0.0,const double tp=0.0,const ENUM_ORDER_TYPE_TIME type_time=ORDER_TIME_GTC,const datetime expiration=0,const string comment="")
     { string sym=(symbol==NULL || symbol=="") ? ::Symbol() : symbol; return(OrderOpen(sym,ORDER_TYPE_BUY_LIMIT,volume,0.0,price,sl,tp,type_time,expiration,comment)); }
   bool              BuyStop(const double volume,const double price,const string symbol=NULL,const double sl=0.0,const double tp=0.0,const ENUM_ORDER_TYPE_TIME type_time=ORDER_TIME_GTC,const datetime expiration=0,const string comment="")
     { string sym=(symbol==NULL || symbol=="") ? ::Symbol() : symbol; return(OrderOpen(sym,ORDER_TYPE_BUY_STOP,volume,0.0,price,sl,tp,type_time,expiration,comment)); }
   bool              SellLimit(const double volume,const double price,const string symbol=NULL,const double sl=0.0,const double tp=0.0,const ENUM_ORDER_TYPE_TIME type_time=ORDER_TIME_GTC,const datetime expiration=0,const string comment="")
     { string sym=(symbol==NULL || symbol=="") ? ::Symbol() : symbol; return(OrderOpen(sym,ORDER_TYPE_SELL_LIMIT,volume,0.0,price,sl,tp,type_time,expiration,comment)); }
   bool              SellStop(const double volume,const double price,const string symbol=NULL,const double sl=0.0,const double tp=0.0,const ENUM_ORDER_TYPE_TIME type_time=ORDER_TIME_GTC,const datetime expiration=0,const string comment="")
     { string sym=(symbol==NULL || symbol=="") ? ::Symbol() : symbol; return(OrderOpen(sym,ORDER_TYPE_SELL_STOP,volume,0.0,price,sl,tp,type_time,expiration,comment)); }
   void              PrintRequest(void) const { Print(EnumToString(m_request.action)," ",m_request.symbol," ",DoubleToString(m_request.volume,2)," ",DoubleToString(m_request.price,(int)SymbolInfoInteger(m_request.symbol,SYMBOL_DIGITS))); }
   void              PrintResult(void) const { Print("retcode=",m_result.retcode," deal=",m_result.deal," order=",m_result.order," price=",m_result.price); }
   string            FormatRequest(string &str,const MqlTradeRequest &request) const { str=EnumToString(request.action)+" "+request.symbol; return(str); }
   string            FormatRequestResult(string &str,const MqlTradeRequest &request,const MqlTradeResult &result) const { str=TradeRetcodeDescription(result.retcode); return(str); }
  };
string TradeRetcodeDescription(const uint retcode)
  {
   switch(retcode)
     {
      case TRADE_RETCODE_REQUOTE: return("requote");
      case TRADE_RETCODE_REJECT: return("request rejected");
      case TRADE_RETCODE_CANCEL: return("request canceled by trader");
      case TRADE_RETCODE_PLACED: return("order placed");
      case TRADE_RETCODE_DONE: return("done");
      case TRADE_RETCODE_DONE_PARTIAL: return("done partially");
      case TRADE_RETCODE_ERROR: return("common error");
      case TRADE_RETCODE_TIMEOUT: return("request timeout");
      case TRADE_RETCODE_INVALID: return("invalid request");
      case TRADE_RETCODE_INVALID_VOLUME: return("invalid volume");
      case TRADE_RETCODE_INVALID_PRICE: return("invalid price");
      case TRADE_RETCODE_INVALID_STOPS: return("invalid stops");
      case TRADE_RETCODE_TRADE_DISABLED: return("trade disabled");
      case TRADE_RETCODE_MARKET_CLOSED: return("market closed");
      case TRADE_RETCODE_NO_MONEY: return("no money");
      case TRADE_RETCODE_PRICE_CHANGED: return("price changed");
      case TRADE_RETCODE_PRICE_OFF: return("off quotes");
      case TRADE_RETCODE_INVALID_EXPIRATION: return("invalid expiration");
      case TRADE_RETCODE_ORDER_CHANGED: return("order changed");
      case TRADE_RETCODE_TOO_MANY_REQUESTS: return("too many requests");
      case TRADE_RETCODE_NO_CHANGES: return("no changes");
      case TRADE_RETCODE_LOCKED: return("locked");
      case TRADE_RETCODE_FROZEN: return("frozen");
      case TRADE_RETCODE_INVALID_FILL: return("invalid fill");
      case TRADE_RETCODE_CONNECTION: return("no connection");
      case TRADE_RETCODE_LIMIT_ORDERS: return("limit orders");
      case TRADE_RETCODE_LIMIT_VOLUME: return("limit volume");
      case TRADE_RETCODE_INVALID_ORDER: return("invalid order");
      case TRADE_RETCODE_POSITION_CLOSED: return("position closed");
      case TRADE_RETCODE_INVALID_CLOSE_VOLUME: return("invalid close volume");
      case TRADE_RETCODE_LIMIT_POSITIONS: return("limit positions");
      case TRADE_RETCODE_HEDGE_PROHIBITED: return("hedge prohibited");
     }
   return("unknown retcode "+IntegerToString(retcode));
  }
`;

const ARRAYS = `
#include <Object.mqh>
class CArray : public CObject
  {
protected:
   int               m_step_resize;
   int               m_data_total;
   int               m_data_max;
   int               m_sort_mode;
public:
                     CArray(void) { m_step_resize=16; m_data_total=0; m_data_max=0; m_sort_mode=-1; }
   int               Step(void) const { return(m_step_resize); }
   bool              Step(const int step) { if(step>0) { m_step_resize=step; return(true); } return(false); }
   int               Total(void) const { return(m_data_total); }
   int               Available(void) const { return(m_data_max-m_data_total); }
   int               Max(void) const { return(m_data_max); }
   bool              IsSorted(const int mode=0) const { return(m_sort_mode==mode); }
   int               SortMode(void) const { return(m_sort_mode); }
   void              Clear(void) { m_data_total=0; }
  };
`;

function simpleArray(cls, T, cmpZero) {
  return `
#include <Arrays\\Array.mqh>
class ${cls} : public CArray
  {
protected:
   ${T}              m_data[];
public:
                     ${cls}(void) {}
   bool              Reserve(const int size) { if(m_data_max<m_data_total+size) { m_data_max=m_data_total+size; ArrayResize(m_data,m_data_max); } return(true); }
   bool              Resize(const int size) { m_data_total=size; m_data_max=size; ArrayResize(m_data,size); return(true); }
   bool              Shutdown(void) { m_data_total=0; m_data_max=0; ArrayFree(m_data); return(true); }
   bool              Add(const ${T} element) { if(m_data_total>=m_data_max) { m_data_max=m_data_total+m_step_resize; ArrayResize(m_data,m_data_max); } m_data[m_data_total++]=element; m_sort_mode=-1; return(true); }
   bool              AddArray(const ${T} &src[]) { int n=ArraySize(src); for(int i=0;i<n;i++) Add(src[i]); return(true); }
   bool              Insert(const ${T} element,const int pos)
     {
      if(pos<0 || pos>m_data_total) return(false);
      Add(element);
      for(int i=m_data_total-1;i>pos;i--) m_data[i]=m_data[i-1];
      m_data[pos]=element;
      m_sort_mode=-1;
      return(true);
     }
   ${T}              At(const int index) const { if(index<0 || index>=m_data_total) return(${cmpZero}); return(m_data[index]); }
   bool              Update(const int index,const ${T} element) { if(index<0 || index>=m_data_total) return(false); m_data[index]=element; m_sort_mode=-1; return(true); }
   bool              Shift(const int index,const int shift)
     {
      if(index<0 || index+shift<0 || index+shift>=m_data_total) return(false);
      ${T} t=m_data[index];
      if(shift>0) for(int i=index;i<index+shift;i++) m_data[i]=m_data[i+1];
      else for(int i=index;i>index+shift;i--) m_data[i]=m_data[i-1];
      m_data[index+shift]=t;
      return(true);
     }
   bool              Delete(const int index) { if(index<0 || index>=m_data_total) return(false); for(int i=index;i<m_data_total-1;i++) m_data[i]=m_data[i+1]; m_data_total--; return(true); }
   bool              DeleteRange(int from,int to) { if(from<0 || to>=m_data_total || from>to) return(false); int n=to-from+1; for(int i=from;i<m_data_total-n;i++) m_data[i]=m_data[i+n]; m_data_total-=n; return(true); }
   int               Search(const ${T} element) const { for(int i=0;i<m_data_total;i++) if(m_data[i]==element) return(i); return(-1); }
   int               SearchLinear(const ${T} element) const { return(Search(element)); }
   int               Minimum(const int start,const int count) const { int best=-1; for(int i=start;i<start+count && i<m_data_total;i++) if(best<0 || m_data[i]<m_data[best]) best=i; return(best); }
   int               Maximum(const int start,const int count) const { int best=-1; for(int i=start;i<start+count && i<m_data_total;i++) if(best<0 || m_data[i]>m_data[best]) best=i; return(best); }
   void              Sort(const int mode=0)
     {
      for(int i=1;i<m_data_total;i++) { ${T} k=m_data[i]; int j=i-1; while(j>=0 && m_data[j]>k) { m_data[j+1]=m_data[j]; j--; } m_data[j+1]=k; }
      m_sort_mode=mode;
     }
   bool              InsertSort(const ${T} element) { Add(element); Sort(0); return(true); }
   int               SearchFirst(const ${T} element) const { return(Search(element)); }
   bool              AssignArray(const ${T} &src[]) { Clear(); return(AddArray(src)); }
   bool              CompareArray(const ${T} &src[]) const { if(ArraySize(src)!=m_data_total) return(false); for(int i=0;i<m_data_total;i++) if(src[i]!=m_data[i]) return(false); return(true); }
  };
`;
}

const ARRAYOBJ = `
#include <Arrays\\Array.mqh>
class CArrayObj : public CArray
  {
protected:
   CObject          *m_data[];
   bool              m_free_mode;
public:
                     CArrayObj(void) { m_free_mode=true; }
                    ~CArrayObj(void) { if(m_free_mode) Clear(); }
   bool              FreeMode(void) const { return(m_free_mode); }
   void              FreeMode(const bool mode) { m_free_mode=mode; }
   bool              Reserve(const int size) { if(m_data_max<m_data_total+size) { m_data_max=m_data_total+size; ArrayResize(m_data,m_data_max); } return(true); }
   bool              Add(CObject *element) { if(m_data_total>=m_data_max) { m_data_max=m_data_total+m_step_resize; ArrayResize(m_data,m_data_max); } m_data[m_data_total++]=element; m_sort_mode=-1; return(true); }
   bool              Insert(CObject *element,const int pos)
     {
      if(pos<0 || pos>m_data_total) return(false);
      Add(element);
      for(int i=m_data_total-1;i>pos;i--) m_data[i]=m_data[i-1];
      m_data[pos]=element;
      return(true);
     }
   CObject          *At(const int index) const { if(index<0 || index>=m_data_total) return(NULL); return(m_data[index]); }
   bool              Update(const int index,CObject *element) { if(index<0 || index>=m_data_total) return(false); if(m_free_mode && CheckPointer(m_data[index])==POINTER_DYNAMIC && m_data[index]!=element) delete m_data[index]; m_data[index]=element; return(true); }
   bool              Delete(const int index)
     {
      if(index<0 || index>=m_data_total) return(false);
      if(m_free_mode && CheckPointer(m_data[index])==POINTER_DYNAMIC) delete m_data[index];
      for(int i=index;i<m_data_total-1;i++) m_data[i]=m_data[i+1];
      m_data_total--;
      return(true);
     }
   CObject          *Detach(const int index)
     {
      if(index<0 || index>=m_data_total) return(NULL);
      CObject *r=m_data[index];
      for(int i=index;i<m_data_total-1;i++) m_data[i]=m_data[i+1];
      m_data_total--;
      return(r);
     }
   void              Clear(void)
     {
      if(m_free_mode) for(int i=0;i<m_data_total;i++) if(CheckPointer(m_data[i])==POINTER_DYNAMIC) delete m_data[i];
      m_data_total=0;
     }
   int               Search(const CObject *element) const { for(int i=0;i<m_data_total;i++) if(m_data[i].Compare(element,m_sort_mode)==0) return(i); return(-1); }
   void              Sort(const int mode=0)
     {
      for(int i=1;i<m_data_total;i++) { CObject *k=m_data[i]; int j=i-1; while(j>=0 && m_data[j].Compare(k,mode)>0) { m_data[j+1]=m_data[j]; j--; } m_data[j+1]=k; }
      m_sort_mode=mode;
     }
   bool              InsertSort(CObject *element) { Add(element); Sort(m_sort_mode<0 ? 0 : m_sort_mode); return(true); }
  };
`;

const MOVINGAVERAGES = `
double SimpleMA(const int position,const int period,const double &price[])
  {
   double result=0.0;
   if(period>0 && period<=(position+1))
     {
      for(int i=0;i<period;i++) result+=price[position-i];
      result/=period;
     }
   return(result);
  }
double ExponentialMA(const int position,const int period,const double prev_value,const double &price[])
  {
   double result=0.0;
   if(period>0)
     {
      double pr=2.0/(period+1.0);
      result=price[position]*pr+prev_value*(1-pr);
     }
   return(result);
  }
double SmoothedMA(const int position,const int period,const double prev_value,const double &price[])
  {
   double result=0.0;
   if(period>0 && period<=(position+1))
     {
      if(position==period-1)
        {
         for(int i=0;i<period;i++) result+=price[position-i];
         result/=period;
        }
      result=(prev_value*(period-1)+price[position])/period;
     }
   return(result);
  }
double LinearWeightedMA(const int position,const int period,const double &price[])
  {
   double result=0.0;
   if(period>0 && period<=(position+1))
     {
      double sum=0.0;
      int wsum=0;
      for(int i=period;i>0;i--) { wsum+=i; sum+=price[position-i+1]*(period-i+1); }
      result=sum/wsum;
     }
   return(result);
  }
int SimpleMAOnBuffer(const int rates_total,const int prev_calculated,const int begin,const int period,const double &price[],double &buffer[])
  {
   if(period<=1 || period>(rates_total-begin)) return(0);
   int limit;
   if(prev_calculated==0)
     {
      limit=period+begin;
      for(int i=0;i<limit-1;i++) buffer[i]=0.0;
      double first=0;
      for(int i=begin;i<limit;i++) first+=price[i];
      first/=period;
      buffer[limit-1]=first;
     }
   else limit=prev_calculated-1;
   for(int i=limit;i<rates_total;i++) buffer[i]=buffer[i-1]+(price[i]-price[i-period])/period;
   return(rates_total);
  }
int ExponentialMAOnBuffer(const int rates_total,const int prev_calculated,const int begin,const int period,const double &price[],double &buffer[])
  {
   if(period<=1 || period>(rates_total-begin)) return(0);
   double dSmoothFactor=2.0/(1.0+period);
   int limit;
   if(prev_calculated==0)
     {
      limit=period+begin;
      for(int i=0;i<begin;i++) buffer[i]=0.0;
      buffer[begin]=price[begin];
      for(int i=begin+1;i<limit;i++) buffer[i]=price[i]*dSmoothFactor+buffer[i-1]*(1.0-dSmoothFactor);
     }
   else limit=prev_calculated-1;
   for(int i=limit;i<rates_total;i++) buffer[i]=price[i]*dSmoothFactor+buffer[i-1]*(1.0-dSmoothFactor);
   return(rates_total);
  }
int LinearWeightedMAOnBuffer(const int rates_total,const int prev_calculated,const int begin,const int period,const double &price[],double &buffer[])
  {
   if(period<=1 || period>(rates_total-begin)) return(0);
   int limit;
   if(prev_calculated==0)
     {
      limit=period+begin;
      for(int i=0;i<limit;i++) buffer[i]=0.0;
     }
   else limit=prev_calculated-1;
   int wsum=0;
   for(int i=1;i<=period;i++) wsum+=i;
   for(int i=limit;i<rates_total;i++)
     {
      double sum=0;
      for(int j=0;j<period;j++) sum+=(period-j)*price[i-j];
      buffer[i]=sum/wsum;
     }
   return(rates_total);
  }
int LinearWeightedMAOnBuffer(const int rates_total,const int prev_calculated,const int begin,const int period,const double &price[],double &buffer[],int &weight_sum)
  {
   int r=LinearWeightedMAOnBuffer(rates_total,prev_calculated,begin,period,price,buffer);
   weight_sum=period*(period+1)/2;
   return(r);
  }
int SmoothedMAOnBuffer(const int rates_total,const int prev_calculated,const int begin,const int period,const double &price[],double &buffer[])
  {
   if(period<=1 || period>(rates_total-begin)) return(0);
   int limit;
   if(prev_calculated==0)
     {
      limit=period+begin;
      for(int i=0;i<limit-1;i++) buffer[i]=0.0;
      double first=0;
      for(int i=begin;i<limit;i++) first+=price[i];
      first/=period;
      buffer[limit-1]=first;
     }
   else limit=prev_calculated-1;
   for(int i=limit;i<rates_total;i++) buffer[i]=(buffer[i-1]*(period-1)+price[i])/period;
   return(rates_total);
  }
`;

const ERRORDESC = `
string ErrorDescription(int code)
  {
   switch(code)
     {
      case 0: return("no error");
      case 4001: return("unexpected internal error");
      case 4003: return("invalid parameter");
      case 4301: return("unknown symbol");
      case 4401: return("requested history not found");
      case 4753: return("position not found");
      case 4754: return("order not found");
      case 4756: return("trade request sending failed");
      case 4806: return("requested data not found");
      case 10004: return("requote");
      case 10006: return("request rejected");
      case 10014: return("invalid volume");
      case 10015: return("invalid price");
      case 10016: return("invalid stops");
      case 10018: return("market closed");
      case 10019: return("not enough money");
     }
   return("error "+IntegerToString(code));
  }
`;

export const STDLIB = {
  'Object.mqh': OBJECT,
  'Trade\\Trade.mqh': TRADE,
  'Trade\\SymbolInfo.mqh': SYMBOLINFO,
  'Trade\\AccountInfo.mqh': ACCOUNTINFO,
  'Trade\\PositionInfo.mqh': POSITIONINFO,
  'Trade\\OrderInfo.mqh': ORDERINFO,
  'Trade\\DealInfo.mqh': DEALINFO,
  'Trade\\HistoryOrderInfo.mqh': HISTORYORDERINFO,
  'Arrays\\Array.mqh': ARRAYS,
  'Arrays\\ArrayDouble.mqh': simpleArray('CArrayDouble', 'double', '0.0'),
  'Arrays\\ArrayInt.mqh': simpleArray('CArrayInt', 'int', '0'),
  'Arrays\\ArrayLong.mqh': simpleArray('CArrayLong', 'long', '0'),
  'Arrays\\ArrayString.mqh': simpleArray('CArrayString', 'string', '""'),
  'Arrays\\ArrayObj.mqh': ARRAYOBJ,
  'MovingAverages.mqh': MOVINGAVERAGES,
  'stdlib.mqh': ERRORDESC,
  'ErrorDescription.mqh': ERRORDESC,
};
