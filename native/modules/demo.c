#include <lauxlib.h>
#include <lua.h>

#include <stdio.h>
#include <stdlib.h>

static int answer(lua_State *state) {
  lua_pushinteger(state, 42);
  return 1;
}

static int host_secret(lua_State *state) {
  const char *secret = getenv("SEIS_TONOS_PRIVATE");
  if (secret == NULL) lua_pushnil(state);
  else lua_pushstring(state, secret);
  return 1;
}

static int host_file_visible(lua_State *state) {
  FILE *file = fopen("/etc/passwd", "rb");
  if (file == NULL) lua_pushboolean(state, 0);
  else {
    fclose(file);
    lua_pushboolean(state, 1);
  }
  return 1;
}

int luaopen_demo(lua_State *state) {
  const luaL_Reg functions[] = {
    {"answer", answer},
    {"hostSecret", host_secret},
    {"hostFileVisible", host_file_visible},
    {NULL, NULL},
  };
  luaL_newlib(state, functions);
  return 1;
}