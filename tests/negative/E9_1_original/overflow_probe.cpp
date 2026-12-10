#include "plc_tags.h"
#include <SPIFFS.h>
unsigned long g_millis=0; SerialT Serial; SpiffsFault g_fs; SPIFFSFS SPIFFS;
int main(){ tagsInit();
  for(int i=0;i<16;i++){ char n[24]; memset(n,'"',23); n[23]=0; tagSet(TAG_RDI,i,n,"c"); }
  for(int i=16;i<64;i++){ tagSet(TAG_RDI,i,"nombre_largo_de_prueba_xx","comentario largo de prueba para ocupar espacio xx"); }
  static char b[4096+64]; memset(b,0x5A,sizeof b); tagsToJSON(b,4096);
  int bad=0; for(int i=4096;i<4160;i++) if((unsigned char)b[i]!=0x5A) bad++;
  printf("bytes pisados fuera del buffer: %d\n",bad);
  tagsInit(); printf("tagSet(DI,40): "); tagSet(TAG_DI,40,"x"); printf("(escribió en otro slot: %s)\n", tags[40].used?"sí":"no");
  tagsInit(); tagSet(TAG_MEM,0,"a\"b",""); char o[4096]; tagsToJSON(o,sizeof o); printf("%s\n", strstr(o,"a\"b")? "JSON roto: comilla sin escapar":"ok");
}
