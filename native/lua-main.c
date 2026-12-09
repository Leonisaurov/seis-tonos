#include <lauxlib.h>
#include <lua.h>
#include <lualib.h>

#include <emscripten.h>
#include <errno.h>
#include <stddef.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <unistd.h>

#define OUTPUT_LIMIT 65536
#define ERROR_LIMIT 8192
#define INPUT_CHUNK_LIMIT (16 * 1024)

static char output[OUTPUT_LIMIT + 1];
static size_t output_length;
static char last_error[ERROR_LIMIT + 1];
extern char **environ;
static char *empty_environment[] = {NULL};

static int module_path_allowed(const char *path, int allow_root) {
  if (path == NULL) return 0;
  if (allow_root && strcmp(path, "/modules") == 0) return 1;
  return strncmp(path, "/modules/", 9) == 0 &&
    strstr(path, "/..") == NULL && strstr(path, "/./") == NULL &&
    strchr(path, '\\') == NULL;
}

static int project_path_allowed(const char *path, int allow_root) {
  if (path == NULL) return 0;
  if (allow_root && strcmp(path, "/project") == 0) return 1;
  if (strncmp(path, "/project/", 9) != 0) return 0;
  const char *component = path + 9;
  const char *cursor = component;
  for (;;) {
    if (*cursor == '\\') return 0;
    if (*cursor == '/' || *cursor == '\0') {
      const size_t length = (size_t)(cursor - component);
      if (length == 0 || (length == 1 && component[0] == '.') ||
          (length == 2 && component[0] == '.' && component[1] == '.')) return 0;
      if (*cursor == '\0') break;
      component = cursor + 1;
    }
    cursor++;
  }
  return 1;
}

static int make_directory(const char *path) {
  if (mkdir(path, 0700) == 0) return 0;
  if (errno != EEXIST) return errno == 0 ? EIO : errno;
  struct stat info;
  if (stat(path, &info) != 0) return errno == 0 ? EIO : errno;
  return S_ISDIR(info.st_mode) ? 0 : ENOTDIR;
}

static int write_output(lua_State *state, const char *text, size_t length) {
  if (length > OUTPUT_LIMIT - output_length) {
    return luaL_error(state, "Lua output exceeds %d bytes", OUTPUT_LIMIT);
  }
  memcpy(output + output_length, text, length);
  output_length += length;
  output[output_length] = '\0';
  return 0;
}

static int capture_print(lua_State *state) {
  const int count = lua_gettop(state);
  for (int i = 1; i <= count; i++) {
    if (i > 1 && write_output(state, "\t", 1) != 0) return 0;
    size_t length = 0;
    const char *value = luaL_tolstring(state, i, &length);
    const int status = write_output(state, value, length);
    lua_pop(state, 1);
    if (status != 0) return status;
  }
  return write_output(state, "\n", 1);
}

static int capture_io_write(lua_State *state) {
  const int count = lua_gettop(state);
  lua_getglobal(state, "io");
  lua_getfield(state, -1, "output");
  lua_call(state, 0, 1);
  lua_getfield(state, -2, "stdout");
  const int writesToStdout = lua_rawequal(state, -1, -2);
  if (!writesToStdout) {
    lua_pop(state, 3);
    lua_pushvalue(state, lua_upvalueindex(1));
    lua_insert(state, 1);
    lua_call(state, count, 1);
    return 1;
  }
  lua_pop(state, 3);
  for (int i = 1; i <= count; i++) {
    size_t length = 0;
    const char *value = luaL_checklstring(state, i, &length);
    const int status = write_output(state, value, length);
    if (status != 0) return status;
  }
  lua_getglobal(state, "io");
  lua_getfield(state, -1, "stdout");
  lua_remove(state, -2);
  return 1;
}

static int denied_execute(lua_State *state) {
  if (lua_gettop(state) == 0 || lua_isnil(state, 1)) {
    lua_pushboolean(state, 1);
    return 1;
  }
  lua_pushnil(state);
  lua_pushliteral(state, "exit");
  lua_pushinteger(state, 127);
  return 3;
}

static int denied_getenv(lua_State *state) {
  (void)state;
  lua_pushnil(state);
  return 1;
}

static int denied_exit(lua_State *state) {
  return luaL_error(state, "os.exit is unavailable in the Worker runtime");
}

EMSCRIPTEN_KEEPALIVE const char *get_lua_output(void) {
  return output;
}

EMSCRIPTEN_KEEPALIVE const char *get_lua_error(void) {
  return last_error;
}

EMSCRIPTEN_KEEPALIVE int make_module_directory(const char *path) {
  if (!module_path_allowed(path, 1)) return EACCES;
  return make_directory(path);
}

static int write_file_chunk(const char *path, const unsigned char *bytes, size_t length,
                            size_t offset, size_t max_bytes) {
  if ((bytes == NULL && length > 0) || length > INPUT_CHUNK_LIMIT || offset > max_bytes ||
      length > max_bytes - offset) return EACCES;
  FILE *file = offset == 0 ? fopen(path, "wb") : fopen(path, "r+b");
  if (file == NULL) return errno == 0 ? EIO : errno;
  if (offset > 0) {
    if (fseek(file, 0, SEEK_END) != 0) {
      const int error = errno == 0 ? EIO : errno;
      fclose(file);
      return error;
    }
    const long current_size = ftell(file);
    if (current_size < 0 || (size_t)current_size != offset) {
      fclose(file);
      return EINVAL;
    }
  }
  const size_t written = length == 0 ? 0 : fwrite(bytes, 1, length, file);
  const int close_status = fclose(file);
  if (written != length || close_status != 0) {
    const int error = errno == 0 ? EIO : errno;
    unlink(path);
    return error;
  }
  return 0;
}

EMSCRIPTEN_KEEPALIVE int write_module_file(const char *path, const unsigned char *bytes, size_t length) {
  if (!module_path_allowed(path, 0) || (bytes == NULL && length > 0) || length > 4 * 1024 * 1024) {
    return EACCES;
  }
  FILE *file = fopen(path, "wb");
  if (file == NULL) return errno == 0 ? EIO : errno;
  const size_t written = length == 0 ? 0 : fwrite(bytes, 1, length, file);
  const int close_status = fclose(file);
  if (written != length || close_status != 0) {
    const int error = errno == 0 ? EIO : errno;
    unlink(path);
    return error;
  }
  return 0;
}

EMSCRIPTEN_KEEPALIVE int write_module_file_chunk(const char *path, const unsigned char *bytes,
                                                 size_t length, size_t offset) {
  if (!module_path_allowed(path, 0)) return EACCES;
  return write_file_chunk(path, bytes, length, offset, 4 * 1024 * 1024);
}

EMSCRIPTEN_KEEPALIVE int remove_module_file(const char *path) {
  if (!module_path_allowed(path, 0)) return EACCES;
  if (unlink(path) == 0 || errno == ENOENT) return 0;
  return errno == 0 ? EIO : errno;
}

EMSCRIPTEN_KEEPALIVE int make_project_directory(const char *path) {
  if (!project_path_allowed(path, 1)) return EACCES;
  return make_directory(path);
}

EMSCRIPTEN_KEEPALIVE int write_project_file(const char *path, const unsigned char *bytes, size_t length) {
  if (!project_path_allowed(path, 0) || (bytes == NULL && length > 0) || length > 4 * 1024 * 1024) {
    return EACCES;
  }
  FILE *file = fopen(path, "wb");
  if (file == NULL) return errno == 0 ? EIO : errno;
  const size_t written = length == 0 ? 0 : fwrite(bytes, 1, length, file);
  const int close_status = fclose(file);
  if (written != length || close_status != 0) {
    const int error = errno == 0 ? EIO : errno;
    unlink(path);
    return error;
  }
  return 0;
}

EMSCRIPTEN_KEEPALIVE int write_project_file_chunk(const char *path, const unsigned char *bytes,
                                                  size_t length, size_t offset) {
  if (!project_path_allowed(path, 0)) return EACCES;
  return write_file_chunk(path, bytes, length, offset, 4 * 1024 * 1024);
}

EMSCRIPTEN_KEEPALIVE int remove_project_file(const char *path) {
  if (!project_path_allowed(path, 0)) return EACCES;
  if (unlink(path) == 0 || errno == ENOENT) return 0;
  return errno == 0 ? EIO : errno;
}

static int run_lua_internal(const char *source, int project_enabled) {
  environ = empty_environment;
  output_length = 0;
  output[0] = '\0';
  last_error[0] = '\0';

  if (source == NULL) {
    memcpy(last_error, "missing Lua source", sizeof("missing Lua source"));
    return 2;
  }

  lua_State *state = luaL_newstate();
  if (state == NULL) {
    memcpy(last_error, "cannot create Lua state", sizeof("cannot create Lua state"));
    return 1;
  }

  if (chdir("/") != 0) {
    memcpy(last_error, "cannot reset Lua working directory", sizeof("cannot reset Lua working directory"));
    return 1;
  }
  luaL_openlibs(state);
  if (project_enabled) {
    if (chdir("/project") != 0) {
      memcpy(last_error, "cannot enter Lua project directory", sizeof("cannot enter Lua project directory"));
      lua_close(state);
      return 1;
    }
    lua_getglobal(state, "package");
    lua_pushliteral(state, "/project/?.lua;/project/?/init.lua");
    lua_setfield(state, -2, "path");
    lua_pop(state, 1);
  }
  lua_getglobal(state, "os");
  lua_pushcfunction(state, denied_execute);
  lua_setfield(state, -2, "execute");
  lua_pushcfunction(state, denied_getenv);
  lua_setfield(state, -2, "getenv");
  lua_pushcfunction(state, denied_exit);
  lua_setfield(state, -2, "exit");
  lua_pop(state, 1);
  lua_getglobal(state, "package");
  lua_pushliteral(state, "/modules/?.so");
  lua_setfield(state, -2, "cpath");
  lua_pop(state, 1);
  lua_pushcfunction(state, capture_print);
  lua_setglobal(state, "print");
  lua_getglobal(state, "io");
  lua_getfield(state, -1, "write");
  lua_pushcclosure(state, capture_io_write, 1);
  lua_setfield(state, -2, "write");
  lua_pop(state, 1);
  int status = luaL_loadstring(state, source);
  if (status == LUA_OK) {
    status = lua_pcall(state, 0, LUA_MULTRET, 0);
  }
  if (status != LUA_OK) {
    const char *message = lua_tostring(state, -1);
    if (message == NULL) message = "unknown Lua error";
    const size_t length = strlen(message);
    const size_t copy_length = length > ERROR_LIMIT ? ERROR_LIMIT : length;
    memcpy(last_error, message, copy_length);
    last_error[copy_length] = '\0';
  }

  lua_close(state);
  return status;
}

EMSCRIPTEN_KEEPALIVE int run_lua(const char *source) {
  return run_lua_internal(source, 0);
}

EMSCRIPTEN_KEEPALIVE int run_lua_project(const char *source) {
  return run_lua_internal(source, 1);
}