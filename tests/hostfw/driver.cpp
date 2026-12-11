// Host driver: compila plc_runtime.cpp (SIN modificar) contra stubs de Arduino.

#include <ArduinoJson.h>
#include "Arduino.h"
#include "plc_runtime.h"
#include "plc_io.h"
#include "plc_state.h"
#include "scada_cmd.h"
#include "scada_api.h"
#include <iostream>
#include <fstream>
#include <sstream>
unsigned long g_millis = 1000;
SerialT Serial;
static uint32_t gTok=0;
PLC_MODE plcMode = PLC_RUN;
static bool gIn[2]={0,0}; static int gAi[1]={0}; static bool gOut[4]={0}; static int gPwm[4]={0}; static int gPwmRaw[4]={0};  /* gPwmRaw = valor pedido sin recortar (línea de diagnóstico histórica); gPwm = aplicado (recortado, como plc_io.cpp) */
bool plcReadInput(int n){ return gIn[n]; }
int plcReadAnalog(int n){ return gAi[n]; }
void plcWriteOutput(int n,bool s){ gOut[n]=s; }
static bool gPwmAct[4]={0,0,0,0};
void plcRegisterPWM(int){} void plcMarkPinAsPWM(int i){ if(i>=0&&i<4) gPwmAct[i]=true; }
void plcWritePWM(int i,int v){ gPwmRaw[i]=v; gPwm[i]=v<0?0:(v>4095?4095:v); }   // E10: como plc_io.cpp (constrain 0-4095)
int plcPwmApplied(int i){ return (i>=0&&i<4)?gPwm[i]:0; }
bool plcDigitalApplied(int i){ return plcMode==PLC_RUN && i>=0 && i<4 && gOut[i]; }   // RC2: lo efectivo (el modelo de host aplica al instante)
int plcOutputsState(){ return plcMode==PLC_RUN ? 0 : 1; }
bool plcPwmActive(int i){ return (i>=0&&i<4)?gPwmAct[i]:false; }
int main(int argc,char**argv){
  scadaCmdInit();
  std::ifstream f(argv[1]); std::stringstream ss; ss<<f.rdbuf();
  parseProgram(String(ss.str()));
  std::string cmd;
  while(std::cin>>cmd){
    if(cmd=="in"){int i,v;std::cin>>i>>v;gIn[i]=v;}
    else if(cmd=="ai"){int i,v;std::cin>>i>>v;gAi[i]=v;}
    else if(cmd=="scan"){int n;std::cin>>n;while(n--){plcScan();g_millis+=10;}}
    else if(cmd=="adv"){unsigned long ms;std::cin>>ms;g_millis+=ms;}
    else if(cmd=="print"){
      printf("OUT %d %d %d %d PWM %d %d %d %d\n",gOut[0],gOut[1],gOut[2],gOut[3],gPwmRaw[0],gPwmRaw[1],gPwmRaw[2],gPwmRaw[3]);
      fflush(stdout);
    }
    else if(cmd=="reload"){std::string fn;std::cin>>fn;std::ifstream g(fn);std::stringstream s2;s2<<g.rdbuf();parseProgram(String(s2.str()));}
    else if(cmd=="api"){ // api <arm|renew|disarm|cmd> <json en una línea>
      std::string which,line; std::cin>>which; std::getline(std::cin,line);
      { size_t p; while((p=line.find("@TOK"))!=std::string::npos) line.replace(p,4,std::to_string((unsigned long)gTok)); }   // @TOK = token de la última concesión (vcarm)
      char out[512]; int code=0; unsigned long now=g_millis;
      if(which=="arm") code=scadaApiArm(line.c_str(),out,sizeof out,now);
      else if(which=="renew") code=scadaApiRenew(line.c_str(),out,sizeof out,now);
      else if(which=="disarm") code=scadaApiDisarm(line.c_str(),out,sizeof out,now);
      else if(which=="set") code=scadaApiSet(line.c_str(),out,sizeof out,now);
      else code=scadaApiCmd(line.c_str(),out,sizeof out,now);
      printf("API %d %s\n",code,out); fflush(stdout);}
    else if(cmd=="snap"){ char b[SCADA_SNAPSHOT_BUF]; size_t n=scadaBuildSnapshot(b,sizeof b,g_millis); printf("SNAP %zu %s\n",n,b); fflush(stdout);}
    else if(cmd=="info"){ char b[512]; size_t n=scadaBuildInfo(b,sizeof b); printf("INFO %zu %s\n",n,b); fflush(stdout);}
    else if(cmd=="vcarm"){std::string pin;std::cin>>pin; if(pin=="-")pin=""; int rc=scadaCmdArm(pin.c_str(),g_millis,&gTok); printf("VCARM %d\n",rc);fflush(stdout);}
    else if(cmd=="vc"){unsigned long id,ttl;int idx,val;std::cin>>id>>idx>>val>>ttl; printf("VC %d\n",scadaCmdSet(gTok,(uint32_t)id,idx,val,ttl,g_millis));fflush(stdout);}
    else if(cmd=="vcrenew"){printf("VCRENEW %d\n",scadaCmdRenew(gTok,g_millis));fflush(stdout);}
    else if(cmd=="plcmode"){int m;std::cin>>m; plcMode=(PLC_MODE)m; if(!m){ scadaCmdEndSession(); for(int k=0;k<4;k++){gOut[k]=false;gPwm[k]=0;gPwmRaw[k]=0;} } }   /* E10-S2: STOP apaga las 4 salidas (digitales y PWM), espejo de plcOutputsForceOff */
    else if(cmd=="vs"){unsigned long id;int idx;long val;std::cin>>id>>idx>>val; printf("VS %d\n",scadaVsetSet(gTok,(uint32_t)id,idx,(int32_t)val,g_millis));fflush(stdout);}
    else if(cmd=="vsget"){printf("VSGET"); for(int i=0;i<SCADA_VSET_COUNT;i++) printf(" %ld",(long)scadaVsetRead(i)); printf("\n");fflush(stdout);}
    else if(cmd=="vsreset"){scadaVsetReset();}
    else if(cmd=="vcbits"){printf("VCBITS %d\n",scadaCmdBits());fflush(stdout);}
    else if(cmd=="count"){printf("COUNT %d %d\n",nodeCount,execCount);fflush(stdout);}
    else if(cmd=="order"){for(int e=0;e<execCount;e++)printf("%d ",nodes[execOrder[e]].id);printf("\n");fflush(stdout);}
    else if(cmd=="node"){int id;std::cin>>id;for(int i=0;i<nodeCount;i++)if(nodes[i].id==id)printf("NODE %d %s state=%d int=%d\n",id,nodes[i].name.c_str(),nodes[i].state,nodes[i].intValue);fflush(stdout);}
  }
}
