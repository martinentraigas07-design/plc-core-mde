#pragma once
// Shim de SPIFFS para pruebas de host: archivos reales en un directorio, con inyección de fallos.
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <string>
#include "Arduino.h"
struct CrashSim { int op; };                       // se lanza para simular un corte de energía
struct SpiffsFault {
  long ops = 0;                // operaciones realizadas (open-w, write, close, remove, rename)
  long crashAt = -1;           // lanzar CrashSim al llegar a esta operación (-1 = nunca)
  long writeQuota = -1;        // bytes que aún se pueden escribir (-1 = ilimitado): simula SPIFFS llena
  bool failRename = false, failOpenW = false;
  std::string dir = "/tmp/spiffs_host";
};
extern SpiffsFault g_fs;
inline void fsOp() { if (g_fs.crashAt >= 0 && g_fs.ops++ == g_fs.crashAt) throw CrashSim{(int)g_fs.ops}; else if (g_fs.crashAt < 0) g_fs.ops++; }
class File {
  FILE* f = nullptr; bool w = false;
public:
  File() {}
  File(FILE* p, bool wr) : f(p), w(wr) {}
  File(const File&) = delete; File& operator=(const File&) = delete;
  File(File&& o) noexcept : f(o.f), w(o.w) { o.f = nullptr; }
  File& operator=(File&& o) noexcept { if (this != &o) { close(); f = o.f; w = o.w; o.f = nullptr; } return *this; }
  ~File() { if (f) fclose(f); }
  explicit operator bool() const { return f != nullptr; }
  size_t size() { if (!f) return 0; long c = ftell(f); fseek(f, 0, SEEK_END); long e = ftell(f); fseek(f, c, SEEK_SET); return (size_t)e; }
  size_t read(uint8_t* b, size_t n) { return f ? fread(b, 1, n, f) : 0; }
  size_t write(const uint8_t* b, size_t n) {
    if (!f) return 0; fsOp();
    if (g_fs.writeQuota >= 0) { if ((long)n > g_fs.writeQuota) { size_t k = (size_t)g_fs.writeQuota; g_fs.writeQuota = 0; fwrite(b, 1, k, f); return k; } g_fs.writeQuota -= (long)n; }
    return fwrite(b, 1, n, f);
  }
  size_t print(const char* s) { return write((const uint8_t*)s, strlen(s)); }
  String readString() { std::string acc; if (f) { char c[512]; size_t n; while ((n = fread(c, 1, sizeof c, f)) > 0) acc.append(c, n); } return String(acc.c_str()); }   // solo para compilar el plc_tags.cpp ORIGINAL de E9.1 (pruebas negativas)
  void close() { if (f) { fflush(f); fclose(f); f = nullptr; fsOp(); } }
};
struct SPIFFSFS {
  std::string P(const char* p) { return g_fs.dir + p; }
  bool begin(bool = false) { return true; }
  File open(const char* path, const char* mode = "r") {
    bool wr = mode[0] == 'w';
    if (wr) { fsOp(); if (g_fs.failOpenW) return File(); }
    FILE* f = fopen(P(path).c_str(), wr ? "wb" : "rb"); return File(f, wr);
  }
  bool exists(const char* path) { FILE* f = fopen(P(path).c_str(), "rb"); if (f) fclose(f); return f != nullptr; }
  bool remove(const char* path) { fsOp(); return ::remove(P(path).c_str()) == 0; }
  bool rename(const char* a, const char* b) { fsOp(); if (g_fs.failRename) return false; return ::rename(P(a).c_str(), P(b).c_str()) == 0; }
};
extern SPIFFSFS SPIFFS;
