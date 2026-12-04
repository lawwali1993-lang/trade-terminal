// Prints the closed-bar values of MT5 built-in indicators on H1 at every new bar.
int hR,hA,hB,hS,hM,hC,hMo,hW,hSM;
int OnInit(){
  hR=iRSI(_Symbol,PERIOD_H1,14,PRICE_CLOSE); hA=iATR(_Symbol,PERIOD_H1,14);
  hB=iBands(_Symbol,PERIOD_H1,20,0,2.0,PRICE_CLOSE); hS=iStochastic(_Symbol,PERIOD_H1,5,3,3,MODE_SMA,STO_LOWHIGH);
  hM=iMACD(_Symbol,PERIOD_H1,12,26,9,PRICE_CLOSE); hC=iCCI(_Symbol,PERIOD_H1,14,PRICE_TYPICAL);
  hMo=iMomentum(_Symbol,PERIOD_H1,14,PRICE_CLOSE); hW=iWPR(_Symbol,PERIOD_H1,14); hSM=iMA(_Symbol,PERIOD_H1,50,0,MODE_SMMA,PRICE_MEDIAN);
  return INIT_SUCCEEDED;
}
datetime last=0;
double V(int h,int buf){ double a[1]; if(CopyBuffer(h,buf,1,1,a)!=1) return EMPTY_VALUE; return a[0]; }
void OnTick(){
  datetime t=iTime(_Symbol,PERIOD_H1,0); if(t==last) return; last=t;
  PrintFormat("IND,%I64d,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f",
    (long)iTime(_Symbol,PERIOD_H1,1), V(hR,0),V(hA,0),V(hB,1),V(hB,0),V(hB,2),V(hS,0),V(hS,1),V(hM,0),V(hM,1),V(hC,0),V(hMo,0),V(hW,0),V(hSM,0));
}
