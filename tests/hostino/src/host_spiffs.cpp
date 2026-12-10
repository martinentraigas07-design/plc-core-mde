// host_spiffs.cpp — SPIFFSFS de host: hereda del FS REAL (clase SPIFFSFS de SPIFFS.h 2.0.17) y usa el VFSImpl REAL (vfs_api.cpp)
// montado sobre un directorio de host. Fallos inyectados con --wrap de libc (fopen/fwrite/fclose/fflush/rename/unlink).
// MODELO (no es el SPIFFS real): capacidad lógica, rename que no pisa destino, nombres <= 31 caracteres, corte de energía simulado.
#include <Arduino.h>
#include "SPIFFS.h"
#include "vfs_api.h"
#include "hostino.h"
#include <dirent.h>
#include <sys/stat.h>
#include <errno.h>
#include <unistd.h>
#include <fstream>
#include <sstream>
#include <algorithm>
#include <cstdio>
using namespace fs;
namespace hostino { FsFaults fsf; static std::string g_dir; }
using namespace hostino;
SPIFFSFS::SPIFFSFS() : FS(FSImplPtr(new VFSImpl())) { partitionLabel_ = NULL; }
SPIFFSFS::~SPIFFSFS() {}
bool SPIFFSFS::begin(bool formatOnFail, const char*, uint8_t, const char*) {
    (void)formatOnFail; if (g_dir.empty()) return false;
    _impl->mountpoint(g_dir.c_str()); return true;
}
bool SPIFFSFS::format() { fsRemoveAll(); return true; }
static long dirBytes() { long t = 0; if (DIR* d = opendir(g_dir.c_str())) { while (auto* e = readdir(d)) { if (e->d_name[0] == '.') continue; struct stat st; std::string p = g_dir + "/" + e->d_name; if (!stat(p.c_str(), &st)) t += (long)st.st_size; } closedir(d); } return t; }
size_t SPIFFSFS::totalBytes() { return fsf.capacityBytes >= 0 ? (size_t)fsf.capacityBytes : (size_t)1441792; }
size_t SPIFFSFS::usedBytes() { return (size_t)dirBytes(); }
void SPIFFSFS::end() { _impl->mountpoint(nullptr); }
SPIFFSFS SPIFFS;
void hostino::fsMount(const std::string& dir) { g_dir = dir; mkdir(dir.c_str(), 0777); }
std::string hostino::fsDir() { return g_dir; }
void hostino::fsFaultsReset() { fsf = FsFaults(); }
void hostino::fsPowerCycle() { fsf.crashed = false; fsf.failOpenN = fsf.failCloseN = fsf.failRenameN = fsf.failRemoveN = fsf.failFlushN = 0; fsf.failWriteAfterBytes = -1; fsf.crashAfterOps = -1; fsf.ops = 0; fsf.bytesWritten = 0; fsf.silentTruncateAt = -1; fsf.silentWritten = 0; }
void hostino::fsPutFile(const std::string& n, const std::string& data) { std::ofstream f(g_dir + "/" + n, std::ios::binary | std::ios::trunc); f << data; }
bool hostino::fsGetFile(const std::string& n, std::string* out) { std::ifstream f(g_dir + "/" + n, std::ios::binary); if (!f) return false; std::stringstream ss; ss << f.rdbuf(); if (out) *out = ss.str(); return true; }
bool hostino::fsExists(const std::string& n) { struct stat st; return !stat((g_dir + "/" + n).c_str(), &st); }
void hostino::fsRemoveAll() { for (auto& n : fsList()) ::remove((g_dir + "/" + n).c_str()); }
std::vector<std::string> hostino::fsList() { std::vector<std::string> v; if (DIR* d = opendir(g_dir.c_str())) { while (auto* e = readdir(d)) if (e->d_name[0] != '.') v.push_back(e->d_name); closedir(d); } std::sort(v.begin(), v.end()); return v; }
// ---------------- --wrap de libc ----------------
extern "C" {
FILE* __real_fopen(const char*, const char*);
size_t __real_fwrite(const void*, size_t, size_t, FILE*);
int __real_fclose(FILE*);
int __real_fflush(FILE*);
int __real_rename(const char*, const char*);
int __real_unlink(const char*);
static bool inDir(const char* p) { return !g_dir.empty() && strncmp(p, g_dir.c_str(), g_dir.size()) == 0; }
static bool mutating() { fsf.ops++; if (fsf.crashAfterOps >= 0 && fsf.ops > fsf.crashAfterOps) fsf.crashed = true; return !fsf.crashed; }
FILE* __wrap_fopen(const char* p, const char* m) {
    if (!inDir(p)) return __real_fopen(p, m);
    fsf.countOpen++;
    bool w = strchr(m, 'w') || strchr(m, 'a') || strchr(m, '+');
    if (fsf.crashed) { errno = EIO; return nullptr; }
    if (fsf.failOpenN > 0 && --fsf.failOpenN == 0) { errno = EIO; return nullptr; }
    if (w) { const char* b = strrchr(p, '/'); size_t len = strlen(b ? b + 1 : p); if (len > 31) { errno = ENAMETOOLONG; return nullptr; } if (!mutating()) { errno = EIO; return nullptr; } }
    FILE* f = __real_fopen(p, m); if (f && w) setvbuf(f, nullptr, _IONBF, 0);   // sin búfer: lo escrito ya está "en flash" y un corte no pierde ni conserva más
    return f;
}
size_t __wrap_fwrite(const void* b, size_t s, size_t n, FILE* f) {
    if (!mutating()) { errno = EIO; return 0; }
    size_t want = s * n;
    long allow = (long)want;
    if (fsf.capacityBytes >= 0) { long room = fsf.capacityBytes - dirBytes(); if (room < 0) room = 0; if (room < allow) allow = room; }
    if (fsf.failWriteAfterBytes >= 0) { long room = fsf.failWriteAfterBytes - fsf.bytesWritten; if (room < 0) room = 0; if (room < allow) allow = room; }
    if (allow < (long)want) { size_t w = allow > 0 ? __real_fwrite(b, 1, (size_t)allow, f) : 0; fsf.bytesWritten += (long)w; errno = ENOSPC; return s ? w / s : 0; }
    if (fsf.silentTruncateAt >= 0) {                         // el medio miente: devuelve éxito pero descarta el resto
        long room = fsf.silentTruncateAt - fsf.silentWritten; if (room < 0) room = 0; if (room > (long)want) room = (long)want;
        if (room > 0) __real_fwrite(b, 1, (size_t)room, f);
        fsf.silentWritten += room; fsf.bytesWritten += (long)want; return n;
    }
    size_t w = __real_fwrite(b, s, n, f); fsf.bytesWritten += (long)(w * s); return w;
}
int __wrap_fflush(FILE* f) { if (f) { fsf.countFlush++; if (fsf.failFlushN > 0 && --fsf.failFlushN == 0) { errno = EIO; return EOF; } } return __real_fflush(f); }
int __wrap_fclose(FILE* f) { fsf.countClose++; if (fsf.failCloseN > 0 && --fsf.failCloseN == 0) { __real_fclose(f); errno = EIO; return EOF; } return __real_fclose(f); }
int __wrap_rename(const char* a, const char* b) {
    if (!inDir(a)) return __real_rename(a, b);
    fsf.countRename++;
    if (!mutating()) { errno = EIO; return -1; }
    if (fsf.failRenameN > 0 && --fsf.failRenameN == 0) { errno = EIO; return -1; }
    struct stat st; if (fsf.renameOverwriteFails && !stat(b, &st)) { errno = EEXIST; return -1; }
    return __real_rename(a, b);
}
int __wrap_unlink(const char* p) {
    if (!inDir(p)) return __real_unlink(p);
    fsf.countRemove++;
    if (!mutating()) { errno = EIO; return -1; }
    if (fsf.failRemoveN > 0 && --fsf.failRemoveN == 0) { errno = EIO; return -1; }
    return __real_unlink(p);
}
}
