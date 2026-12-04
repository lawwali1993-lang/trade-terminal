// Signatures of MQL5 built-in functions, used by the compiler for type checking,
// overload resolution and reference-parameter handling.
// Format per line:  RET NAME(TYPE[&][[]][=], ...)  [@implName]
//   '=' after a param marks it optional; '...' variadic; 'any' matches anything.
//   RET '$num' = promoted numeric type of the arguments.

const SPEC = `
void Print(...)
void PrintFormat(string,...)
string StringFormat(string,...)
void Comment(...)
void Alert(...)
bool PlaySound(string)
bool SendNotification(string)
bool SendMail(string,string)
bool SendFTP(string,string=)
void Sleep(int)
uint GetTickCount()
ulong GetTickCount64()
ulong GetMicrosecondCount()
int GetLastError()
void ResetLastError()
void SetUserError(ushort)
bool IsStopped()
void ExpertRemove()
void DebugBreak()
void TesterStop()
double TesterStatistics(int)
bool TesterHideIndicators(bool)
long MQLInfoInteger(int)
string MQLInfoString(int)
long TerminalInfoInteger(int)
double TerminalInfoDouble(int)
string TerminalInfoString(int)
bool TerminalClose(int)
string Symbol()
int Period()
double Point()
int Digits()
int CheckPointer(any)
any GetPointer(any&) @GetPointer
void ZeroMemory(any&)
int WebRequest(...)
bool CryptEncode(...)
int MathRand()
void MathSrand(int)
$num MathAbs(double)
double MathArccos(double)
double MathArcsin(double)
double MathArctan(double)
double MathArctan2(double,double)
double MathCeil(double)
double MathCos(double)
double MathExp(double)
double MathFloor(double)
double MathLog(double)
double MathLog10(double)
$num MathMax(double,double)
$num MathMin(double,double)
double MathMod(double,double)
double MathPow(double,double)
double MathRound(double)
double MathSin(double)
double MathSqrt(double)
double MathTan(double)
bool MathIsValidNumber(double)
double MathExpm1(double)
double MathLog1p(double)
double MathArccosh(double)
double MathArcsinh(double)
double MathArctanh(double)
double MathCosh(double)
double MathSinh(double)
double MathTanh(double)
void MathSwap(any&,any&)
double fabs(double)
$num fmax(double,double)
$num fmin(double,double)
double fmod(double,double)
double pow(double,double)
double sqrt(double)
double round(double)
double floor(double)
double ceil(double)
double log(double)
double log10(double)
double exp(double)
double sin(double)
double cos(double)
double tan(double)
double asin(double)
double acos(double)
double atan(double)
int rand()
void srand(int)
$num abs(double)
string CharToString(uchar)
string CharArrayToString(uchar&[],int=,int=,uint=)
string ColorToString(color,bool=)
string DoubleToString(double,int=)
string EnumToString(any) @EnumToString
string IntegerToString(long,int=,ushort=)
string ShortToString(ushort)
string ShortArrayToString(ushort&[],int=,int=)
string TimeToString(datetime,int=)
double NormalizeDouble(double,int)
int StringToCharArray(string,uchar&[],int=,int=,uint=)
int StringToShortArray(string,ushort&[],int=,int=)
color StringToColor(string)
double StringToDouble(string)
long StringToInteger(string)
datetime StringToTime(string)
uint ColorToARGB(color,uchar=)
int StringAdd(string&,string)
int StringBufferLen(string)
int StringCompare(string,string,bool=)
int StringConcatenate(string&,...)
bool StringFill(string&,ushort)
int StringFind(string,string,int=)
ushort StringGetCharacter(string,int)
bool StringInit(string&,int=,ushort=)
int StringLen(string)
bool StringSetCharacter(string&,int,ushort)
bool StringSetLength(string&,uint)
int StringReplace(string&,string,string)
int StringReserve(string&,uint)
int StringSplit(string,ushort,string&[])
string StringSubstr(string,int,int=)
bool StringToLower(string&)
bool StringToUpper(string&)
int StringTrimLeft(string&)
int StringTrimRight(string&)
int ArrayBsearch(any&[],any)
int ArrayCopy(any&[],any&[],int=,int=,int=)
int ArrayCompare(any&[],any&[],int=,int=,int=)
void ArrayFree(any&[])
bool ArrayGetAsSeries(any&[])
int ArrayInitialize(any&[],any)
void ArrayFill(any&[],int,int,any)
bool ArrayIsDynamic(any&[])
bool ArrayIsSeries(any&[])
int ArrayMaximum(any&[],int=,int=)
int ArrayMinimum(any&[],int=,int=)
int ArrayRange(any&[],int)
int ArrayResize(any&[],int,int=)
bool ArraySetAsSeries(any&[],bool)
int ArraySize(any&[])
bool ArraySort(any&[])
bool ArrayReverse(any&[],int=,int=)
bool ArrayRemove(any&[],int,int=)
bool ArrayInsert(any&[],any&[],int,int=,int=)
bool ArraySwap(any&[],any&[])
void ArrayPrint(any&[],...)
datetime TimeCurrent() @TimeCurrent
datetime TimeCurrent(MqlDateTime&) @TimeCurrent
datetime TimeTradeServer() @TimeTradeServer
datetime TimeTradeServer(MqlDateTime&) @TimeTradeServer
datetime TimeLocal() @TimeLocal
datetime TimeLocal(MqlDateTime&) @TimeLocal
datetime TimeGMT() @TimeGMT
datetime TimeGMT(MqlDateTime&) @TimeGMT
int TimeDaylightSavings()
int TimeGMTOffset()
bool TimeToStruct(datetime,MqlDateTime&)
datetime StructToTime(MqlDateTime&)
int SymbolsTotal(bool)
string SymbolName(int,bool)
bool SymbolSelect(string,bool)
bool SymbolIsSynchronized(string)
bool SymbolExist(string,bool&)
double SymbolInfoDouble(string,int) @SymbolInfoDouble
bool SymbolInfoDouble(string,int,double&) @SymbolInfoDouble
long SymbolInfoInteger(string,int) @SymbolInfoInteger
bool SymbolInfoInteger(string,int,long&) @SymbolInfoInteger
string SymbolInfoString(string,int) @SymbolInfoString
bool SymbolInfoString(string,int,string&) @SymbolInfoString
bool SymbolInfoTick(string,MqlTick&)
bool SymbolInfoSessionQuote(string,int,uint,datetime&,datetime&)
bool SymbolInfoSessionTrade(string,int,uint,datetime&,datetime&)
bool MarketBookAdd(string)
bool MarketBookRelease(string)
bool MarketBookGet(string,MqlBookInfo&[])
double AccountInfoDouble(int)
long AccountInfoInteger(int)
string AccountInfoString(int)
int Bars(string,int) @Bars
int Bars(string,int,datetime,datetime) @Bars
int iBars(string,int)
int iBarShift(string,int,datetime,bool=)
double iClose(string,int,int)
double iHigh(string,int,int)
double iLow(string,int,int)
double iOpen(string,int,int)
datetime iTime(string,int,int)
long iTickVolume(string,int,int)
long iVolume(string,int,int)
long iRealVolume(string,int,int)
int iHighest(string,int,int,int=,int=)
int iLowest(string,int,int,int=,int=)
int CopyRates(string,int,int,int,MqlRates&[]) @CopyRates_p
int CopyRates(string,int,datetime,int,MqlRates&[]) @CopyRates_t
int CopyRates(string,int,datetime,datetime,MqlRates&[]) @CopyRates_tt
int CopyTime(string,int,int,int,datetime&[]) @CopyTime_p
int CopyTime(string,int,datetime,int,datetime&[]) @CopyTime_t
int CopyTime(string,int,datetime,datetime,datetime&[]) @CopyTime_tt
int CopyOpen(string,int,int,int,double&[]) @CopyOpen_p
int CopyOpen(string,int,datetime,int,double&[]) @CopyOpen_t
int CopyOpen(string,int,datetime,datetime,double&[]) @CopyOpen_tt
int CopyHigh(string,int,int,int,double&[]) @CopyHigh_p
int CopyHigh(string,int,datetime,int,double&[]) @CopyHigh_t
int CopyHigh(string,int,datetime,datetime,double&[]) @CopyHigh_tt
int CopyLow(string,int,int,int,double&[]) @CopyLow_p
int CopyLow(string,int,datetime,int,double&[]) @CopyLow_t
int CopyLow(string,int,datetime,datetime,double&[]) @CopyLow_tt
int CopyClose(string,int,int,int,double&[]) @CopyClose_p
int CopyClose(string,int,datetime,int,double&[]) @CopyClose_t
int CopyClose(string,int,datetime,datetime,double&[]) @CopyClose_tt
int CopyTickVolume(string,int,int,int,long&[]) @CopyTickVolume_p
int CopyTickVolume(string,int,datetime,int,long&[]) @CopyTickVolume_t
int CopyTickVolume(string,int,datetime,datetime,long&[]) @CopyTickVolume_tt
int CopyRealVolume(string,int,int,int,long&[]) @CopyRealVolume_p
int CopyRealVolume(string,int,datetime,int,long&[]) @CopyRealVolume_t
int CopyRealVolume(string,int,datetime,datetime,long&[]) @CopyRealVolume_tt
int CopySpread(string,int,int,int,int&[]) @CopySpread_p
int CopySpread(string,int,datetime,int,int&[]) @CopySpread_t
int CopySpread(string,int,datetime,datetime,int&[]) @CopySpread_tt
int CopyBuffer(int,int,int,int,double&[]) @CopyBuffer_p
int CopyBuffer(int,int,datetime,int,double&[]) @CopyBuffer_t
int CopyBuffer(int,int,datetime,datetime,double&[]) @CopyBuffer_tt
int CopyTicks(string,MqlTick&[],int=,ulong=,uint=)
int CopyTicksRange(string,MqlTick&[],int=,ulong=,ulong=)
long SeriesInfoInteger(string,int,int) @SeriesInfoInteger
bool SeriesInfoInteger(string,int,int,long&) @SeriesInfoInteger
int iMA(string,int,int,int,int,int)
int iRSI(string,int,int,int)
int iMACD(string,int,int,int,int,int)
int iBands(string,int,int,int,double,int)
int iATR(string,int,int)
int iStochastic(string,int,int,int,int,int,int)
int iCCI(string,int,int,int)
int iADX(string,int,int)
int iADXWilder(string,int,int)
int iWPR(string,int,int)
int iMomentum(string,int,int,int)
int iSAR(string,int,double,double)
int iEnvelopes(string,int,int,int,int,int,double)
int iStdDev(string,int,int,int,int,int)
int iDEMA(string,int,int,int,int)
int iTEMA(string,int,int,int,int)
int iAO(string,int)
int iAC(string,int)
int iFractals(string,int)
int iIchimoku(string,int,int,int,int)
int iMFI(string,int,int,int)
int iOBV(string,int,int)
int iRVI(string,int,int)
int iForce(string,int,int,int,int)
int iBearsPower(string,int,int)
int iBullsPower(string,int,int)
int iDeMarker(string,int,int)
int iOsMA(string,int,int,int,int,int)
int iAlligator(string,int,int,int,int,int,int,int,int,int)
int iGator(string,int,int,int,int,int,int,int,int,int)
int iAMA(string,int,int,int,int,int,int)
int iFrAMA(string,int,int,int,int)
int iVIDyA(string,int,int,int,int,int)
int iTriX(string,int,int,int)
int iBWMFI(string,int,int)
int iVolumes(string,int,int)
int iAD(string,int,int)
int iChaikin(string,int,int,int,int,int)
int iCustom(string,int,string,...)
int IndicatorCreate(string,int,int,int=,MqlParam&[]=)
bool IndicatorRelease(int)
int BarsCalculated(int)
bool IndicatorParameters(int,int&,MqlParam&[])
bool SetIndexBuffer(int,double&[],int=)
bool IndicatorSetDouble(int,any,any=)
bool IndicatorSetInteger(int,any,any=)
bool IndicatorSetString(int,any,any=)
bool PlotIndexSetDouble(int,int,double)
bool PlotIndexSetInteger(int,int,any,any=)
bool PlotIndexSetString(int,int,string)
int PlotIndexGetInteger(int,int,int=)
bool ChartIndicatorAdd(long,int,int)
bool ChartIndicatorDelete(long,int,string)
int ChartIndicatorGet(long,int,string)
int ChartIndicatorsTotal(long,int)
string ChartIndicatorName(long,int,int)
bool OrderSend(MqlTradeRequest&,MqlTradeResult&)
bool OrderSendAsync(MqlTradeRequest&,MqlTradeResult&)
bool OrderCheck(MqlTradeRequest&,MqlTradeCheckResult&)
bool OrderCalcMargin(int,string,double,double,double&)
bool OrderCalcProfit(int,string,double,double,double,double&)
int PositionsTotal()
string PositionGetSymbol(int)
bool PositionSelect(string)
bool PositionSelectByTicket(ulong)
ulong PositionGetTicket(int)
double PositionGetDouble(int) @PositionGetDouble
bool PositionGetDouble(int,double&) @PositionGetDouble
long PositionGetInteger(int) @PositionGetInteger
bool PositionGetInteger(int,long&) @PositionGetInteger
string PositionGetString(int) @PositionGetString
bool PositionGetString(int,string&) @PositionGetString
int OrdersTotal()
ulong OrderGetTicket(int)
bool OrderSelect(ulong)
double OrderGetDouble(int) @OrderGetDouble
bool OrderGetDouble(int,double&) @OrderGetDouble
long OrderGetInteger(int) @OrderGetInteger
bool OrderGetInteger(int,long&) @OrderGetInteger
string OrderGetString(int) @OrderGetString
bool OrderGetString(int,string&) @OrderGetString
bool HistorySelect(datetime,datetime)
bool HistorySelectByPosition(long)
bool HistoryOrderSelect(ulong)
int HistoryOrdersTotal()
ulong HistoryOrderGetTicket(int)
double HistoryOrderGetDouble(ulong,int) @HistoryOrderGetDouble
bool HistoryOrderGetDouble(ulong,int,double&) @HistoryOrderGetDouble
long HistoryOrderGetInteger(ulong,int) @HistoryOrderGetInteger
bool HistoryOrderGetInteger(ulong,int,long&) @HistoryOrderGetInteger
string HistoryOrderGetString(ulong,int) @HistoryOrderGetString
bool HistoryOrderGetString(ulong,int,string&) @HistoryOrderGetString
bool HistoryDealSelect(ulong)
int HistoryDealsTotal()
ulong HistoryDealGetTicket(int)
double HistoryDealGetDouble(ulong,int) @HistoryDealGetDouble
bool HistoryDealGetDouble(ulong,int,double&) @HistoryDealGetDouble
long HistoryDealGetInteger(ulong,int) @HistoryDealGetInteger
bool HistoryDealGetInteger(ulong,int,long&) @HistoryDealGetInteger
string HistoryDealGetString(ulong,int) @HistoryDealGetString
bool HistoryDealGetString(ulong,int,string&) @HistoryDealGetString
bool EventSetTimer(int)
bool EventSetMillisecondTimer(int)
void EventKillTimer()
bool EventChartCustom(long,ushort,long,double,string)
bool GlobalVariableCheck(string)
datetime GlobalVariableSet(string,double)
double GlobalVariableGet(string) @GlobalVariableGet
bool GlobalVariableGet(string,double&) @GlobalVariableGet
bool GlobalVariableDel(string)
int GlobalVariablesDeleteAll(string=,datetime=)
int GlobalVariablesTotal()
string GlobalVariableName(int)
datetime GlobalVariableTime(string)
bool GlobalVariableTemp(string)
bool GlobalVariableSetOnCondition(string,double,double)
void GlobalVariablesFlush()
long ChartID()
bool ChartRedraw(long=)
long ChartOpen(string,int)
long ChartFirst()
long ChartNext(long)
bool ChartClose(long=)
string ChartSymbol(long=)
int ChartPeriod(long=)
bool ChartSetInteger(long,int,any,any=)
bool ChartSetDouble(long,int,double)
bool ChartSetString(long,int,string)
long ChartGetInteger(long,int,int=) @ChartGetInteger
bool ChartGetInteger(long,int,int,long&) @ChartGetInteger
double ChartGetDouble(long,int,int=) @ChartGetDouble
bool ChartGetDouble(long,int,int,double&) @ChartGetDouble
string ChartGetString(long,int) @ChartGetString
bool ChartGetString(long,int,string&) @ChartGetString
bool ChartNavigate(long,int,int=)
int ChartWindowFind(...)
bool ChartTimePriceToXY(long,int,datetime,double,int&,int&)
bool ChartXYToTimePrice(long,int,int,int&,datetime&,double&)
bool ChartApplyTemplate(long,string)
bool ChartSaveTemplate(long,string)
bool ChartScreenShot(long,string,int,int,int=)
bool ChartSetSymbolPeriod(long,string,int)
bool ObjectCreate(long,string,int,int,datetime,double,datetime=,double=,datetime=,double=,datetime=,double=,datetime=,double=,datetime=,double=)
bool ObjectDelete(long,string)
int ObjectsDeleteAll(long,any=,int=,int=)
int ObjectFind(long,string)
bool ObjectSetInteger(long,string,int,any,any=)
bool ObjectSetDouble(long,string,int,any,any=)
bool ObjectSetString(long,string,int,any,any=)
long ObjectGetInteger(long,string,int,int=) @ObjectGetInteger
bool ObjectGetInteger(long,string,int,int,long&) @ObjectGetInteger
double ObjectGetDouble(long,string,int,int=) @ObjectGetDouble
bool ObjectGetDouble(long,string,int,int,double&) @ObjectGetDouble
string ObjectGetString(long,string,int,int=) @ObjectGetString
bool ObjectGetString(long,string,int,int,string&) @ObjectGetString
bool ObjectMove(long,string,int,datetime,double)
int ObjectsTotal(long,int=,int=)
string ObjectName(long,int,int=,int=)
double ObjectGetValueByTime(long,string,datetime,int=)
datetime ObjectGetTimeByValue(long,string,double,int=)
int FileOpen(string,int,any=,uint=)
void FileClose(int)
bool FileIsExist(string,int=)
bool FileDelete(string,int=)
void FileFlush(int)
uint FileWrite(int,...)
uint FileWriteString(int,string,int=)
uint FileWriteDouble(int,double)
uint FileWriteInteger(int,int,int=)
uint FileWriteLong(int,long)
string FileReadString(int,int=)
double FileReadNumber(int)
double FileReadDouble(int)
int FileReadInteger(int,int=)
long FileReadLong(int)
bool FileReadBool(int)
datetime FileReadDatetime(int)
bool FileIsEnding(int)
bool FileIsLineEnding(int)
bool FileSeek(int,long,int)
ulong FileSize(int)
ulong FileTell(int)
uint FileWriteArray(int,any&[],int=,int=)
uint FileReadArray(int,any&[],int=,int=)
bool FolderCreate(string,int=)
int FileFindFirst(string,string&,int=)
bool FileFindNext(int,string&)
void FileFindClose(int)
`;

const PRIMS = new Set(['void', 'bool', 'char', 'uchar', 'short', 'ushort', 'int', 'uint', 'long', 'ulong', 'float', 'double', 'string', 'datetime', 'color', 'any', '$num']);

function parseParam(s) {
  s = s.trim();
  const p = { opt: false, ref: false, arr: false, variadic: false };
  if (s === '...') { p.variadic = true; return p; }
  if (s.endsWith('=')) { p.opt = true; s = s.slice(0, -1); }
  if (s.endsWith('[]')) { p.arr = true; s = s.slice(0, -2); }
  if (s.endsWith('&')) { p.ref = true; s = s.slice(0, -1); }
  p.type = s;
  return p;
}

export const BUILTINS = new Map(); // name -> [{ret, params, impl}]
for (const line of SPEC.split('\n')) {
  const l = line.trim();
  if (!l) continue;
  const m = /^(\S+)\s+(\w+)\((.*)\)\s*(?:@(\w+))?$/.exec(l);
  if (!m) throw new Error('bad builtin spec: ' + l);
  const [, ret, name, ps, impl] = m;
  const params = ps.trim() ? ps.split(',').map(parseParam) : [];
  const sig = { ret, name, params, impl: impl || name, prim: PRIMS };
  if (!BUILTINS.has(name)) BUILTINS.set(name, []);
  BUILTINS.get(name).push(sig);
}
