/**
 * Bibliotecas `math`, `os`, `io`, `utf8`, `coroutine` y `debug`.
 */

import { LuaError, toBytes, fromBytes } from "./lexer.js?v=75ecaf6b5b";
                                            
                                                                      
import {
  LuaThread,
  MAX_INT,
  MIN_INT,
  intVal,
  isFunction,
  isInteger,
  isTable,
  isThread,
  toBig,
} from "./luaValues.js?v=75ecaf6b5b";
import { numToStr, strToNum, fmtG } from "./luaNum.js?v=75ecaf6b5b";
import { LuaExit } from "./luaExit.js?v=75ecaf6b5b";
import {
  argError,
  checkAny,
  checkFunction,
  checkInteger,
  checkNumber,
  checkString,
  checkTable,
  optInteger,
  typeArgError,
} from "./luaAux.js?v=75ecaf6b5b";

// ------------------------------------------------------------------ math

export function installMath(I         )           {
  const m = I.newTable();
  const put = (name        , fn                                  ) => I.setNative(m, name, fn);

  put("abs", (args) => {
    const n = checkInteger(args, 1, "abs", I);
    return [typeof n === "bigint" ? (n < 0n ? intVal(-n) : n) : Math.abs(n)];
  });
  put("ceil", (args) => [floatToIntResult(Math.ceil(checkNumber(args, 1, "ceil", I)))]);
  put("floor", (args) => [floatToIntResult(Math.floor(checkNumber(args, 1, "floor", I)))]);
  put("fmod", (args) => {
    const a = checkInteger(args, 1, "fmod", I);
    const b = checkInteger(args, 2, "fmod", I);
    if (typeof a === "bigint" && typeof b === "bigint") {
      if (b === 0n) argError(2, "fmod", "zero");
      return [intVal(BigInt.asIntN(64, a % b))];
    }
    const x = I.toNum(a);
    const y = I.toNum(b);
    if (y === 0) argError(2, "fmod", "zero");
    return [x % y];
  });
  put("modf", (args) => {
    const x = checkNumber(args, 1, "modf", I);
    if (x === Infinity) return [x, 0];
    if (x === -Infinity) return [x, 0];
    const ip = x >= 0 ? Math.floor(x) : Math.ceil(x);
    return [isSafeInt(ip) && Number.isFinite(x) ? intOrFloat(ip) : ip, x - ip];
  });
  put("sqrt", (args) => [Math.sqrt(checkNumber(args, 1, "sqrt", I))]);
  put("exp", (args) => [Math.exp(checkNumber(args, 1, "exp", I))]);
  put("log", (args) => {
    const x = checkNumber(args, 1, "log", I);
    if (args.length >= 2 && args[1] !== null) {
      const base = checkNumber(args, 2, "log", I);
      if (base === 2) return [Math.log2(x)];
      if (base === 10) return [Math.log10(x)];
      return [Math.log(x) / Math.log(base)];
    }
    return [Math.log(x)];
  });
  put("pow", (args) => [Math.pow(checkNumber(args, 1, "pow", I), checkNumber(args, 2, "pow", I))]);
  put("sin", (args) => [Math.sin(checkNumber(args, 1, "sin", I))]);
  put("cos", (args) => [Math.cos(checkNumber(args, 1, "cos", I))]);
  put("tan", (args) => [Math.tan(checkNumber(args, 1, "tan", I))]);
  put("asin", (args) => [Math.asin(checkNumber(args, 1, "asin", I))]);
  put("acos", (args) => [Math.acos(checkNumber(args, 1, "acos", I))]);
  put("atan", (args) => {
    const y = checkNumber(args, 1, "atan", I);
    const x = args.length >= 2 && args[1] !== null ? checkNumber(args, 2, "atan", I) : 1;
    return [Math.atan2(y, x)];
  });
  put("deg", (args) => [(checkNumber(args, 1, "deg", I) * 180) / Math.PI]);
  put("rad", (args) => [(checkNumber(args, 1, "rad", I) * Math.PI) / 180]);
  put("tointeger", (args) => {
    const v = args[0] ?? null;
    if (typeof v === "bigint") return [v];
    const n = I.optNumber(v);
    if (n === null) return [null];
    // El borde importa: -2^63 sí es entero, 2^63 ya no. Comparar con la
    // constante de 64 bits en vez de con `Math.abs`, que confunde los dos.
    if (Number.isInteger(n)) {
      const big = BigInt(n);
      if (big >= MIN_INT && big <= MAX_INT) return [intVal(big)];
    }
    return [null];
  });
  put("type", (args) => {
    const v = args[0] ?? null;
    if (typeof v === "bigint") return ["integer"];
    if (typeof v === "number") return ["float"];
    return [null];
  });
  put("ult", (args) => {
    const a = BigInt.asUintN(64, toBigInt(checkInteger(args, 1, "ult", I)));
    const b = BigInt.asUintN(64, toBigInt(checkInteger(args, 2, "ult", I)));
    return [a < b];
  });
  put("max", (args) => {
    if (args.length === 0) argError(1, "max", "value expected");
    let best = args[0] ?? null;
    for (let i = 1; i < args.length; i++) {
      if (I.lt(best, args[i] ?? null)) best = args[i];
    }
    return [best];
  });
  put("min", (args) => {
    if (args.length === 0) argError(1, "min", "value expected");
    let best = args[0] ?? null;
    for (let i = 1; i < args.length; i++) {
      if (I.lt(args[i] ?? null, best)) best = args[i];
    }
    return [best];
  });
  put("random", (args) => {
    if (args.length === 0) return [Math.random()];
    const r = Math.random();
    if (args.length === 1) {
      const m = Number(checkInteger(args, 1, "random", I));
      if (m === 0) return [intVal(BigInt(Math.floor(r * 2 ** 63)))];
      if (m < 1) argError(1, "random", "interval is empty");
      return [intVal(BigInt(Math.floor(r * m) + 1))];
    }
    const lo = Number(checkInteger(args, 1, "random", I));
    const hi = Number(checkInteger(args, 2, "random", I));
    if (lo > hi) argError(1, "random", "interval is empty");
    return [intVal(BigInt(Math.floor(r * (hi - lo + 1)) + lo))];
  });
  put("randomseed", (args) => {
    if (args.length >= 1 && args[0] !== null) {
      const n = checkNumber(args, 1, "randomseed", I);
      void n;
    }
    return [];
  });

  m.rawset("pi", Math.PI);
  m.rawset("huge", Infinity);
  m.rawset("maxinteger", intVal(MAX_INT));
  m.rawset("mininteger", intVal(MIN_INT));
  return m;
}

function toBigInt(v                 )         {
  return typeof v === "bigint" ? v : BigInt(v);
}

function isSafeInt(n        )          {
  return Number.isFinite(n) && Math.abs(n) <= 9007199254740991;
}

function intOrFloat(n        )           {
  return intVal(BigInt(n));
}

/** `math.floor`/`ceil`: entero si cabe, flotante si no. */
function floatToIntResult(n        )           {
  if (!Number.isFinite(n)) return n;
  if (Math.abs(n) <= 9007199254740991) return intVal(BigInt(n));
  return n;
}

// ------------------------------------------------------------------- os

export function installOS(I         )           {
  const os = I.newTable();
  const put = (name        , fn                                  ) => I.setNative(os, name, fn);

  put("time", (args) => {
    const t = args[0] ?? null;
    if (t === null || t === undefined) return [intVal(BigInt(Math.floor(Date.now() / 1000)))];
    const tbl = checkTable(args, 1, "time", I);
    const field = (k        , def        , required = false)         => {
      const v = tbl.rawget(k);
      if (v === null) {
        if (required) throw new LuaError(`field '${k}' missing in date table`);
        return def;
      }
      const n = I.toInteger(v);
      return Number(n);
    };
    const year = field("year", 0, true);
    const month = field("month", 0, true);
    const day = field("day", 0, true);
    const hour = field("hour", 12);
    const min = field("min", 0);
    const sec = field("sec", 0);
    const days = daysFromCivil(year, month, day);
    const seconds = days * 86400 + hour * 3600 + min * 60 + sec;
    // El Lua oficial usa mktime: los campos son hora LOCAL, no UTC. Aplicamos
    // el desfase de la zona en ese instante (via timestamp, sin la trampa del
    // 1900 de new Date(año, ...) con años 0-99).
    const offset = new Date(seconds * 1000).getTimezoneOffset() * 60;
    return [intVal(BigInt(seconds + offset))];
  });

  put("clock", () => [(Date.now() - I.clockStart) / 1000]);

  put("difftime", (args) => {
    const a = checkNumber(args, 1, "difftime", I);
    const b = args.length >= 2 && args[1] !== null ? checkNumber(args, 2, "difftime", I) : 0;
    return [a - b];
  });

  put("date", (args) => {
    const fmt = args.length >= 1 && args[0] !== null ? checkString(args, 1, "date", I) : "%c";
    const when = args.length >= 2 && args[1] !== null
      ? Math.floor(checkNumber(args, 2, "date", I))
      : Math.floor(Date.now() / 1000);
    if (fmt.startsWith("!")) return [strftime(fmt.slice(1), when, true)];
    return [strftime(fmt, when, false)];
  });

  put("getenv", (args) => {
    const name = checkString(args, 1, "getenv", I);
    const v = I.env[name];
    return [v === undefined ? null : toBytes(v)];
  });

  put("remove", (args) => {
    checkString(args, 1, "remove", I);
    return [null, "No such file or directory", 2];
  });

  put("rename", (args) => {
    checkString(args, 1, "rename", I);
    checkString(args, 2, "rename", I);
    return [null, "No such file or directory", 2];
  });

  put("tmpname", () => [toBytes("/tmp/lua_" + Math.random().toString(36).slice(2))]);

  put("execute", (args) => {
    if (args.length === 0 || args[0] === null) return [true];
    return [null, "exit", 127];
  });

  put("exit", (args) => {
    const code = args.length >= 1 && args[0] !== null
      ? Number(checkInteger(args, 1, "exit", I))
      : 0;
    const close = args.length >= 2 ? I.truthy(args[1]) : false;
    throw new LuaExit(code, close);
  });

  put("setlocale", () => ["C"]);
  return os;
}

// ------------------------------------------------------------------- io

export function installIO(I         )           {
  const io = I.newTable();
  const write = (args            )             => {
    for (const a of args) {
      if (typeof a === "string") I.out.push(a);
      else if (typeof a === "number" || typeof a === "bigint") I.out.push(numToStr(a));
      else throw new LuaError(`bad argument to 'write' (string expected, got ${I.typeName(a)})`);
    }
    return [io];
  };
  I.setNative(io, "write", write);

  const stdout = I.newTable();
  I.setNative(stdout, "write", write);
  I.setNative(stdout, "read", () => [null]);
  I.setNative(stdout, "lines", function* () {
    return [null];
  });
  I.setNative(stdout, "close", () => [true]);
  I.setNative(stdout, "flush", () => [true]);
  I.setNative(stdout, "setvbuf", () => [true]);
  I.setNative(stdout, "seek", () => [null, "Illegal seek"]);
  stdout.rawset("__name", "FILE*");

  io.rawset("stdout", stdout);
  io.rawset("stderr", stdout);
  io.rawset("stdin", stdout);
  I.setNative(io, "read", () => [null]);
  I.setNative(io, "lines", () => [null]);
  I.setNative(io, "close", () => [true]);
  I.setNative(io, "flush", () => [true]);
  I.setNative(io, "open", (args) => {
    checkString(args, 1, "open", I);
    return [null, "No such file or directory", 2];
  });
  I.setNative(io, "output", () => [stdout]);
  I.setNative(io, "input", () => [stdout]);
  I.setNative(io, "popen", () => [null, "not supported"]);
  I.setNative(io, "tmpfile", () => [null, "not supported"]);
  I.setNative(io, "type", (args) => {
    const v = args[0] ?? null;
    if (isTable(v) && v.rawget("__name") !== null) return ["file"];
    return [null];
  });
  return io;
}

// ----------------------------------------------------------------- utf8

export function installUtf8(I         )           {
  const u = I.newTable();
  const put = (name        , fn                                  ) => I.setNative(u, name, fn);

  u.rawset("charpattern", "[\u0000-\u007F\u00C2-\u00FD][\u0080-\u00BF]*");

  put("char", (args) => {
    let out = "";
    for (let i = 0; i < args.length; i++) {
      const cp = Number(checkInteger(args, i + 1, "char", I));
      if (cp < 0 || cp > 0x7fffffff) argError(i + 1, "char", "value out of range");
      out += toBytes(String.fromCodePoint(cp));
    }
    return [out];
  });

  put("codepoint", (args) => {
    const s = checkString(args, 1, "codepoint", I);
    const i = args.length >= 2 && args[1] !== null ? Number(checkInteger(args, 2, "codepoint", I)) : 1;
    let j = args.length >= 3 && args[2] !== null ? Number(checkInteger(args, 3, "codepoint", I)) : i;
    const len = s.length;
    let start = i > 0 ? i - 1 : len + i;
    let end = j > 0 ? j - 1 : len + j;
    if (start < 0) start = 0;
    if (end >= len) end = len - 1;
    const out             = [];
    let k = start;
    while (k <= end) {
      const [cp, size] = decodeUtf8(s, k);
      if (cp < 0) return [null]; // la posición inicial no es un carácter
      out.push(intVal(BigInt(cp)));
      k += size;
    }
    return out;
  });

  put("len", (args) => {
    const s = checkString(args, 1, "len", I);
    const i = args.length >= 2 && args[1] !== null ? Number(checkInteger(args, 2, "len", I)) : 1;
    let j = args.length >= 3 && args[2] !== null ? Number(checkInteger(args, 3, "len", I)) : -1;
    let start = i > 0 ? i - 1 : s.length + i;
    let end = j > 0 ? j : s.length + j + 1;
    if (start < 0 || start > s.length) argError(2, "len", "initial position out of bounds");
    if (end > s.length) argError(3, "len", "final position out of bounds");
    let count = 0;
    let k = start;
    while (k < end) {
      const [cp, size] = decodeUtf8(s, k);
      if (cp < 0) return [null, intVal(BigInt(k + 1))];
      k += size;
      count++;
    }
    return [intVal(BigInt(count))];
  });

  put("offset", (args) => {
    const s = checkString(args, 1, "offset", I);
    const n = Number(checkInteger(args, 2, "offset", I));
    const i = args.length >= 3 && args[2] !== null ? Number(checkInteger(args, 3, "offset", I)) : n >= 0 ? 1 : s.length + 1;
    const len = s.length;
    let pos = i >= 0 ? i : len + i + 1;
    if (pos < 1 || pos > len + 1) argError(3, "offset", "position out of bounds");
    const isCont = (p        ) => p > 0 && p <= len && (s.charCodeAt(p - 1) & 0xc0) === 0x80;
    if (n === 0) {
      while (pos > 1 && isCont(pos)) pos--;
      return [intVal(BigInt(pos))];
    }
    if (isCont(pos)) argError(3, "offset", "initial position is a continuation byte");
    if (n > 0) {
      let count = 1;
      while (count < n) {
        if (pos > len) return [null];
        pos++;
        while (pos <= len && isCont(pos)) pos++;
        count++;
      }
      while (pos <= len && isCont(pos)) pos++;
      return [pos <= len + 1 ? intVal(BigInt(pos)) : null];
    }
    let count = -1;
    while (count > n) {
      if (pos <= 1) return [null];
      pos--;
      while (pos > 1 && isCont(pos)) pos--;
      count--;
    }
    return [intVal(BigInt(pos))];
  });

  put("codes", function* (args) {
    const s = checkString(args, 1, "codes", I);
    let pos = 0;
    const iterator           = {
      kind: "native",
      name: "utf8.codes",
      native: function* () {
        if (pos >= s.length) return [null];
        const bytePos = pos + 1;
        const [cp, size] = decodeUtf8(s, pos);
        if (cp < 0) throw new LuaError("invalid UTF-8 code");
        pos += size;
        return [intVal(BigInt(bytePos)), intVal(BigInt(cp))];
      },
    };
    return [iterator, s, 0];
  });

  return u;
}

function decodeUtf8(s        , at        )                   {
  const b = s.charCodeAt(at);
  if (b < 0x80) return [b, 1];
  if (b >= 0xc2 && b < 0xe0) {
    const b2 = s.charCodeAt(at + 1);
    if ((b2 & 0xc0) !== 0x80) return [-1, 0];
    return [((b & 0x1f) << 6) | (b2 & 0x3f), 2];
  }
  if (b >= 0xe0 && b < 0xf0) {
    const b2 = s.charCodeAt(at + 1);
    const b3 = s.charCodeAt(at + 2);
    if ((b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) return [-1, 0];
    return [((b & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f), 3];
  }
  if (b >= 0xf0 && b < 0xf5) {
    const b2 = s.charCodeAt(at + 1);
    const b3 = s.charCodeAt(at + 2);
    const b4 = s.charCodeAt(at + 3);
    if ((b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80 || (b4 & 0xc0) !== 0x80) return [-1, 0];
    return [((b & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f), 4];
  }
  return [-1, 0];
}

// ------------------------------------------------------------ coroutine

export function installCoroutine(I         )           {
  const co = I.newTable();
  const put = (name        , fn                                                                                  ) => {
    I.setNative(co, name, fn);
  };

  put("create", (args) => {
    const fn = checkFunction(args, 1, "create", I);
    const thread = new LuaThread(++I.tableSeq, fn, I.current);
    return [thread];
  });

  put("resume", function* (args) {
    const thread = args[0] ?? null;
    if (!isThread(thread)) typeArgError(1, "resume", "thread", thread, I);
    return yield* resumeThread(I, thread, args.slice(1));
  });

  put("yield", function* (args) {
    if (I.current === I.mainThread) {
      throw new LuaError("attempt to yield from outside a coroutine");
    }
    const incoming = yield args;
    return incoming;
  });

  put("status", (args) => {
    const thread = args[0] ?? null;
    if (!isThread(thread)) typeArgError(1, "status", "thread", thread, I);
    if (thread === I.current) return ["running"];
    if (thread.status === "dead") return ["dead"];
    if (thread.status === "suspended") return ["suspended"];
    return ["normal"];
  });

  put("running", () => [I.current, I.current === I.mainThread]);

  put("isyieldable", () => [I.current !== I.mainThread]);

  put("wrap", (args) => {
    const fn = checkFunction(args, 1, "wrap", I);
    const thread = new LuaThread(++I.tableSeq, fn, I.current);
    const wrapped           = {
      kind: "native",
      name: "coroutine.wrap",
      native: function* (inner            ) {
        const res = yield* resumeThread(I, thread, inner);
        if (res[0] === false) throw new LuaError(I.toStr(res[1] ?? null));
        return res.slice(1);
      },
    };
    return [wrapped];
  });

  put("close", (args) => {
    const thread = args[0] ?? null;
    if (!isThread(thread)) typeArgError(1, "close", "thread", thread, I);
    if (thread.status === "running") {
      throw new LuaError("cannot close a running coroutine");
    }
    thread.status = "dead";
    thread.gen = null;
    return [true];
  });

  return co;
}

function* resumeThread(I         , thread           , args            )                                                {
  if (thread.status === "dead") return [false, "cannot resume dead coroutine"];
  if (thread.status === "running" || thread.status === "normal") {
    return [false, "cannot resume non-suspended coroutine"];
  }
  const previous = I.current;
  thread.status = "running";
  I.current = thread;
  try {
    if (!thread.started) {
      thread.started = true;
      thread.gen = I.apply(thread.fn, args);
      const first = thread.gen.next();
      return finishResume(I, thread, first);
    }
    const gen = thread.gen ;
    const next = gen.next(args);
    return finishResume(I, thread, next);
  } catch (err) {
    thread.status = "dead";
    thread.gen = null;
    return [false, I.errorValue(err)];
  } finally {
    I.current = previous;
  }
}

function finishResume(
  I         ,
  thread           ,
  result                                        ,
)             {
  if (result.done) {
    thread.status = "dead";
    thread.gen = null;
    return [true, ...result.value];
  }
  thread.status = "suspended";
  return [true, ...result.value];
}

// --------------------------------------------------------------- debug

export function installDebug(I         )           {
  const d = I.newTable();
  const put = (name        , fn                                  ) => I.setNative(d, name, fn);

  put("traceback", (args) => {
    const msg = args.length >= 1 && args[0] !== null ? I.toStr(args[0]) : "";
    const body = I.traceback("");
    return [(msg ? msg + "\n" : "") + body];
  });
  put("getinfo", (args) => {
    const v = args[0] ?? null;
    const t = I.newTable();
    if (isFunction(v)) {
      t.rawset("what", v.kind === "native" ? "C" : "Lua");
      t.rawset("source", v.source ?? "=[C]");
      t.rawset("short_src", v.source ?? "[C]");
      t.rawset("linedefined", 0);
      t.rawset("lastlinedefined", 0);
      t.rawset("nparams", (v.params ?? []).length);
      t.rawset("isvararg", !!v.vararg);
      t.rawset("name", v.name ?? null);
      t.rawset("namewhat", "");
      t.rawset("currentline", -1);
      t.rawset("func", v);
    }
    return [t];
  });
  put("getmetatable", (args) => {
    const meta = I.getMetatable(args[0] ?? null);
    if (meta === null) return [null];
    const protectedMeta = meta.rawget("__metatable");
    return [protectedMeta !== null ? protectedMeta : meta];
  });
  put("setmetatable", (args) => {
    const v = args[0] ?? null;
    if (!isTable(v)) typeArgError(1, "setmetatable", "table", v, I);
    const meta = args[1] ?? null;
    if (meta !== null && !isTable(meta)) typeArgError(2, "setmetatable", "nil or table", meta, I);
    if (v.meta && v.meta.rawget("__metatable") !== null) {
      throw new LuaError("cannot change a protected metatable");
    }
    v.meta = meta                   ;
    return [v];
  });
  put("getregistry", () => [I.registry]);
  put("getupvalue", () => [null]);
  put("setupvalue", () => [null]);
  put("upvalueid", () => [null]);
  put("upvaluejoin", () => []);
  put("getlocal", () => [null]);
  put("setlocal", () => [null]);
  put("sethook", () => []);
  put("gethook", () => [null]);
  put("debug", () => []);
  return d;
}

// ------------------------------------------------------------- fechas

/** Días desde 1970-01-01 para una fecha civil (algoritmo de Howard Hinnant). */
function daysFromCivil(year        , month        , day        )         {
  let y = year;
  const m = month;
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z0        )                           {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return [y + (m <= 2 ? 1 : 0), m, d];
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];

function strftime(fmt        , when        , utc         )         {
  const d = new Date(when * 1000);
  const get = (name        )         => {
    switch (name) {
      case "year": return utc ? d.getUTCFullYear() : d.getFullYear();
      case "month": return (utc ? d.getUTCMonth() : d.getMonth()) + 1;
      case "day": return utc ? d.getUTCDate() : d.getDate();
      case "hour": return utc ? d.getUTCHours() : d.getHours();
      case "min": return utc ? d.getUTCMinutes() : d.getMinutes();
      case "sec": return utc ? d.getUTCSeconds() : d.getSeconds();
      case "wday": return (utc ? d.getUTCDay() : d.getDay()) + 1;
      case "yday": {
        const start = Date.UTC(get("year"), 0, 1) / 1000;
        const now = Date.UTC(get("year"), get("month") - 1, get("day")) / 1000;
        return Math.floor((now - start) / 86400) + 1;
      }
      case "isdst": return 0;
    }
    return 0;
  };
  let out = "";
  for (let i = 0; i < fmt.length; i++) {
    if (fmt[i] !== "%") {
      out += fmt[i];
      continue;
    }
    const c = fmt[++i];
    switch (c) {
      case "a": out += WEEKDAYS[get("wday") - 1].slice(0, 3); break;
      case "A": out += WEEKDAYS[get("wday") - 1]; break;
      case "b": case "h": out += MONTHS[get("month") - 1].slice(0, 3); break;
      case "B": out += MONTHS[get("month") - 1]; break;
      case "c": out += strftime("%a %b %e %H:%M:%S %Y", when, utc); break;
      case "C": out += String(Math.floor(get("year") / 100)).padStart(2, "0"); break;
      case "d": out += String(get("day")).padStart(2, "0"); break;
      case "D": out += strftime("%m/%d/%y", when, utc); break;
      case "e": out += String(get("day")).padStart(2, " "); break;
      case "F": out += strftime("%Y-%m-%d", when, utc); break;
      case "H": out += String(get("hour")).padStart(2, "0"); break;
      case "I": out += String(((get("hour") + 11) % 12) + 1).padStart(2, "0"); break;
      case "j": out += String(get("yday")).padStart(3, "0"); break;
      case "m": out += String(get("month")).padStart(2, "0"); break;
      case "M": out += String(get("min")).padStart(2, "0"); break;
      case "n": out += "\n"; break;
      case "p": out += get("hour") < 12 ? "AM" : "PM"; break;
      case "r": out += strftime("%I:%M:%S %p", when, utc); break;
      case "R": out += strftime("%H:%M", when, utc); break;
      case "S": out += String(get("sec")).padStart(2, "0"); break;
      case "t": out += "\t"; break;
      case "T": out += strftime("%H:%M:%S", when, utc); break;
      case "u": out += String(get("wday") === 1 ? 7 : get("wday") - 1); break;
      case "w": out += String(get("wday") - 1); break;
      case "x": out += strftime("%m/%d/%y", when, utc); break;
      case "X": out += strftime("%H:%M:%S", when, utc); break;
      case "y": out += String(get("year") % 100).padStart(2, "0"); break;
      case "Y": out += String(get("year")); break;
      case "z": {
        const offset = utc ? 0 : -d.getTimezoneOffset();
        const sign = offset < 0 ? "-" : "+";
        const abs = Math.abs(offset);
        out += `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}${String(abs % 60).padStart(2, "0")}`;
        break;
      }
      case "Z": out += utc ? "UTC" : "local"; break;
      case "%": out += "%"; break;
      default: out += "%" + c;
    }
  }
  return toBytes(out);
}

export { civilFromDays, fmtG };
