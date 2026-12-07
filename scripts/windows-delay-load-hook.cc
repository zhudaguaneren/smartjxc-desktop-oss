// Windows N-API 绑定通过当前宿主解析 node.exe，兼容 Electron 产品文件名。
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <delayimp.h>
#include <string.h>

static FARPROC WINAPI load_exe_hook(unsigned int event, DelayLoadInfo* info) {
  if (event != dliNotePreLoadLibrary || _stricmp(info->szDll, "node.exe") != 0) return NULL;
  HMODULE module = GetModuleHandleW(L"libnode.dll");
  if (module == NULL) module = GetModuleHandleW(NULL);
  return reinterpret_cast<FARPROC>(module);
}

extern "C" PfnDliHook __pfnDliNotifyHook2 = load_exe_hook;
