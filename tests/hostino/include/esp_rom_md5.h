#ifndef ESP_ROM_MD5_SHIM
#define ESP_ROM_MD5_SHIM
#include <stdint.h>
#define ESP_ROM_MD5_DIGEST_LEN 16
typedef struct { uint32_t opaque[22]; } md5_context_t;
#ifdef __cplusplus
extern "C" {
#endif
void esp_rom_md5_init(md5_context_t *context);
void esp_rom_md5_update(md5_context_t *context, const void *buf, uint32_t len);
void esp_rom_md5_final(uint8_t *digest, md5_context_t *context);
#ifdef __cplusplus
}
#endif
#endif
