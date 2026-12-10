#ifndef MD5_HASH_SHIM
#define MD5_HASH_SHIM
#include <stdint.h>
#include <stddef.h>
struct MD5Context { uint8_t opaque[88]; };
#ifdef __cplusplus
extern "C" {
#endif
void esp_rom_md5_init(struct MD5Context* c); void esp_rom_md5_update(struct MD5Context* c, const void* b, size_t n); void esp_rom_md5_final(uint8_t* d, struct MD5Context* c);
#ifdef __cplusplus
}
#endif
#endif
