#ifndef ARDUHAL_LOG_H
#define ARDUHAL_LOG_H
#include <stdio.h>
#ifdef __cplusplus
extern "C" {
#endif
const char * pathToFileName(const char * path);
#ifdef __cplusplus
}
#endif
#define log_v(format, ...) do{}while(0)
#define log_d(format, ...) do{}while(0)
#define log_i(format, ...) do{}while(0)
#define log_w(format, ...) do{}while(0)
#define log_e(format, ...) do{ extern int g_log_e_count; g_log_e_count++; }while(0)
#define log_n(format, ...) do{}while(0)
#endif
