/* ===========================================================================
   Seis tonos del cantonés — el paquete JavaScript de la página, en UN archivo.

   Generado por scripts/build-client.mjs: traduce client/*.lua a JavaScript
   (src/emit.ts) y enlaza aquí los módulos del mundo de valores y del puente de
   DOM (src/*.ts) junto con los programas traducidos. No editar a mano.

   18 módulos enlazados, cada uno en su IIFE y en orden de dependencias:
   un módulo destruye las exportaciones de los que tiene encima y devuelve las
   suyas, así que no queda ni un `import` y hace falta una sola petición. Por
   eso este archivo es un script clásico (<script defer>) y no un módulo; y por
   eso basta el ?v= de la etiqueta para cachear el paquete entero: no se puede
   mezclar un arranque nuevo con un luaHost viejo. No está minificado a
   propósito: se lee, y cada bloque va precedido de su nombre de archivo.
   =========================================================================== */

(function () {
"use strict";

/* ---------- rt/lexer.js ---------- */
const mod_rt_lexer = (function () {
/**
 * Analizador léxico de Lua 5.4.
 *
 * Las cadenas se guardan como "cadenas de bytes": cada unidad de la cadena de
 * JavaScript es un byte (0..255). Así `#s` cuenta bytes, `string.byte`
 * devuelve lo que devuelve Lua y los literales UTF-8 del fuente se conservan
 * tal cual.
 */

class LuaError extends Error {
  line        ;
  value         ;
  /** Nivel de `error(msg, level)`: 0 no añade posición. */
  level = 1;
  /** Ya lleva `chunk:línea:` delante y no hay que repetirlo. */
  atPosition = false;
  /**
   * Nombre del metamétodo... no: nombre *corto* de la función que falló.
   *
   * El binario escribe `bad argument #1 to 'coroutine.close'` cuando quien llama
   * es otra C (`pcall(coroutine.close, ...)`), pero `bad argument #1 to 'close'`
   * cuando llama código Lua — y en ese segundo caso es cuando el mensaje
   * recibe además `chunk:línea:`. Así que la regla cabe toda en `atError`: el
   * que añade la posición es el que destapa el nombre corto.
   */
  nombreCorto         ;
  traceback         ;
  constructor(message        , line = 0, value          ) {
    super(message);
    this.line = line;
    this.value = value;
  }
}

function luaError(message        , line = 0)           {
  return new LuaError(message, line);
}

/**
 * Error que lanza la propia C de Lua sin posición: `attempt to yield from
 * outside a coroutine` y `attempt to yield across a C-call boundary` salen así,
 * pelados, del binario. Con `atPosition` el traductor y `apply` no les añaden
 * la línea del llamador.
 */
function luaCCallError(message        )           {
  const err = new LuaError(message);
  err.atPosition = true;
  return err;
}

const KEYWORDS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "goto", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then",
  "true", "until", "while",
]);

const OPS = [
  "...", "..", "==", "~=", "<=", ">=", "//", "::", "<<", ">>",
  "+", "-", "*", "/", "%", "^", "#", "&", "~", "|", "<", ">", "=",
  "(", ")", "{", "}", "[", "]", ";", ":", ",", ".",
];

const isDigit = (c        ) => c >= "0" && c <= "9";
const isHex = (c        ) =>
  (c >= "0" && c <= "9") || (c >= "a" && c <= "f") || (c >= "A" && c <= "F");
const isAlpha = (c        ) =>
  (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";

/** Convierte texto UTF-8 a la cadena de bytes de Lua. */
function toBytes(text        )         {
  if (!/[^\x00-\x7f]/.test(text)) return text;
  const out           = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ;
    if (cp < 0x80) out.push(String.fromCharCode(cp));
    else if (cp < 0x800) {
      out.push(String.fromCharCode(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)));
    } else if (cp < 0x10000) {
      out.push(String.fromCharCode(
        0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)));
    } else {
      out.push(String.fromCharCode(
        0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)));
    }
  }
  return out.join("");
}

/** Convierte una cadena de bytes de Lua a texto UTF-8. */
function fromBytes(bytes        )         {
  if (!/[\x80-\xff]/.test(bytes)) return bytes;
  const out           = [];
  for (let i = 0; i < bytes.length; ) {
    const b = bytes.charCodeAt(i);
    if (b < 0x80) {
      out.push(String.fromCharCode(b));
      i += 1;
    } else if (b >= 0xc0 && b < 0xe0) {
      out.push(String.fromCharCode(((b & 0x1f) << 6) | (bytes.charCodeAt(i + 1) & 0x3f)));
      i += 2;
    } else if (b >= 0xe0 && b < 0xf0) {
      out.push(String.fromCharCode(
        ((b & 0x0f) << 12) | ((bytes.charCodeAt(i + 1) & 0x3f) << 6) |
        (bytes.charCodeAt(i + 2) & 0x3f)));
      i += 3;
    } else {
      out.push(String.fromCodePoint(
        ((b & 0x07) << 18) | ((bytes.charCodeAt(i + 1) & 0x3f) << 12) |
        ((bytes.charCodeAt(i + 2) & 0x3f) << 6) | (bytes.charCodeAt(i + 3) & 0x3f)));
      i += 4;
    }
  }
  return out.join("");
}

class Lexer {
  src        ;
  pos = 0;
  line = 1;
  tokens          = [];

  constructor(src        ) {
    // Un `#!` inicial se ignora, como en el intérprete oficial.
    this.src = src.startsWith("#!") ? src.replace(/^#![^\n]*/, "") : src;
  }

          peek(offset = 0)         {
    return this.src[this.pos + offset] ?? "";
  }

          advance(n = 1) {
    for (let i = 0; i < n; i++) {
      if (this.src[this.pos] === "\n") this.line++;
      this.pos++;
    }
  }

  /** Devuelve el nivel de una apertura larga `[=*[`, o -1. */
          longBracketLevel()         {
    if (this.peek() !== "[") return -1;
    let i = 1;
    while (this.peek(i) === "=") i++;
    return this.peek(i) === "[" ? i - 1 : -1;
  }

          readLongString(level        , line        )         {
    this.advance(level + 2);
    if (this.peek() === "\r") this.advance();
    if (this.peek() === "\n") this.advance();
    const close = "]" + "=".repeat(level) + "]";
    const start = this.pos;
    while (this.pos < this.src.length) {
      if (this.src.startsWith(close, this.pos)) {
        const text = this.src.slice(start, this.pos);
        this.advance(close.length);
        return text;
      }
      this.advance();
    }
    throw luaError("unfinished long string", line);
  }

          readString(quote        , line        )         {
    this.advance();
    const out           = [];
    for (;;) {
      const c = this.peek();
      if (c === "") throw luaError("unfinished string", line);
      if (c === quote) {
        this.advance();
        return out.join("");
      }
      if (c === "\n") throw luaError("unfinished string", line);
      if (c !== "\\") {
        out.push(c);
        this.advance();
        continue;
      }
      this.advance();
      const e = this.peek();
      switch (e) {
        case "a": out.push("\x07"); this.advance(); break;
        case "b": out.push("\b"); this.advance(); break;
        case "f": out.push("\f"); this.advance(); break;
        case "n": out.push("\n"); this.advance(); break;
        case "r": out.push("\r"); this.advance(); break;
        case "t": out.push("\t"); this.advance(); break;
        case "v": out.push("\v"); this.advance(); break;
        case "\\": out.push("\\"); this.advance(); break;
        case '"': out.push('"'); this.advance(); break;
        case "'": out.push("'"); this.advance(); break;
        case "\n": out.push("\n"); this.advance(); break;
        case "x": {
          this.advance();
          let hex = "";
          while (hex.length < 2 && isHex(this.peek())) {
            hex += this.peek();
            this.advance();
          }
          if (!hex) throw luaError("hexadecimal digit expected", this.line);
          out.push(String.fromCharCode(parseInt(hex, 16)));
          break;
        }
        case "z": {
          this.advance();
          while (/[ \t\r\n\v\f]/.test(this.peek())) this.advance();
          break;
        }
        case "u": {
          this.advance();
          if (this.peek() !== "{") throw luaError("missing '{' in \\u{xxxx}", this.line);
          this.advance();
          let hex = "";
          while (isHex(this.peek())) {
            hex += this.peek();
            this.advance();
          }
          if (this.peek() !== "}") throw luaError("missing '}' in \\u{xxxx}", this.line);
          this.advance();
          const cp = parseInt(hex || "0", 16);
          if (cp > 0x7fffffff) throw luaError("UTF-8 value too large", this.line);
          out.push(toBytes(String.fromCodePoint(cp)));
          break;
        }
        default: {
          if (isDigit(e)) {
            let dec = "";
            while (dec.length < 3 && isDigit(this.peek())) {
              dec += this.peek();
              this.advance();
            }
            const byte = parseInt(dec, 10);
            if (byte > 255) throw luaError("decimal escape too large", this.line);
            out.push(String.fromCharCode(byte));
            break;
          }
          throw luaError(`invalid escape sequence '\\${e}'`, this.line);
        }
      }
    }
  }

          readNumber(line        )        {
    const start = this.pos;
    let isFloat = false;
    let isHexNum = false;
    if (this.peek() === "0" && (this.peek(1) === "x" || this.peek(1) === "X")) {
      isHexNum = true;
      this.advance(2);
      while (isHex(this.peek())) this.advance();
      if (this.peek() === ".") {
        isFloat = true;
        this.advance();
        while (isHex(this.peek())) this.advance();
      }
      if (this.peek() === "p" || this.peek() === "P") {
        isFloat = true;
        this.advance();
        if (this.peek() === "+" || this.peek() === "-") this.advance();
        while (isDigit(this.peek())) this.advance();
      }
    } else {
      while (isDigit(this.peek())) this.advance();
      if (this.peek() === ".") {
        isFloat = true;
        this.advance();
        while (isDigit(this.peek())) this.advance();
      }
      if (this.peek() === "e" || this.peek() === "E") {
        isFloat = true;
        this.advance();
        if (this.peek() === "+" || this.peek() === "-") this.advance();
        while (isDigit(this.peek())) this.advance();
      }
    }
    const text = this.src.slice(start, this.pos);

    if (isFloat) {
      const value = isHexNum ? parseHexFloat(text) : Number(text);
      if (Number.isNaN(value)) throw luaError(`malformed number near '${text}'`, line);
      return { kind: "number", text, line, num: value };
    }
    if (isHexNum) {
      const value = BigInt.asIntN(64, BigInt(text));
      return { kind: "number", text, line, num: value };
    }
    const big = BigInt(text);
    const min = -(2n ** 63n);
    const max = 2n ** 63n - 1n;
    if (big < min || big > max) {
      return { kind: "number", text, line, num: Number(text) };
    }
    return { kind: "number", text, line, num: big };
  }

  /** Lee tokens hasta el final. */
  tokenize()          {
    const out          = [];
    let line = 1;
    for (;;) {
      const c = this.peek();
      if (c === "") {
        out.push({ kind: "eof", text: "<eof>", line: this.line });
        this.tokens = out;
        return out;
      }
      if (c === "\n" || c === "\r" || c === " " || c === "\t" || c === "\v" || c === "\f") {
        this.advance();
        continue;
      }
      line = this.line;

      if (c === "-" && this.peek(1) === "-") {
        this.advance(2);
        const level = this.longBracketLevel();
        if (level >= 0) {
          this.readLongString(level, line);
          continue;
        }
        while (this.peek() !== "" && this.peek() !== "\n") this.advance();
        continue;
      }

      if (isAlpha(c)) {
        const start = this.pos;
        while (isAlpha(this.peek()) || isDigit(this.peek())) this.advance();
        const text = this.src.slice(start, this.pos);
        out.push({
          kind: KEYWORDS.has(text) ? "keyword" : "name",
          text,
          line,
        });
        continue;
      }

      if (isDigit(c) || (c === "." && isDigit(this.peek(1)))) {
        out.push(this.readNumber(line));
        continue;
      }

      if (c === '"' || c === "'") {
        const str = this.readString(c, line);
        out.push({ kind: "string", text: str, line, str: toBytes(str) });
        continue;
      }

      if (c === "[") {
        const level = this.longBracketLevel();
        if (level >= 0) {
          const str = this.readLongString(level, line);
          out.push({ kind: "string", text: str, line, str: toBytes(str) });
          continue;
        }
      }

      const op = OPS.find((o) => this.src.startsWith(o, this.pos));
      if (op) {
        this.advance(op.length);
        out.push({ kind: "op", text: op, line });
        continue;
      }

      throw luaError(`unexpected symbol near '${c}'`, line);
    }
  }
}

/** Interpreta un literal hexadecimal con exponente binario, como 0x1p4. */
function parseHexFloat(text        )         {
  const m = /^0[xX]([0-9a-fA-F]*)(?:\.([0-9a-fA-F]*))?(?:[pP]([-+]?\d+))?$/.exec(text);
  if (!m) return NaN;
  const intPart = m[1] ? parseInt(m[1], 16) : 0;
  const fracDigits = m[2] ?? "";
  let frac = 0;
  for (let i = 0; i < fracDigits.length; i++) {
    frac += parseInt(fracDigits[i], 16) / 16 ** (i + 1);
  }
  const exp = m[3] ? parseInt(m[3], 10) : 0;
  return (intPart + frac) * 2 ** exp;
}

function tokenize(src        )          {
  return new Lexer(src).tokenize();
}

return {
  LuaError,
  luaError,
  luaCCallError,
  toBytes,
  fromBytes,
  Lexer,
  tokenize,
};
})();

/* ---------- rt/luaValues.js ---------- */
const mod_rt_luaValues = (function () {
/**
 * Valores, tablas, ámbitos e hilos de Lua 5.4.
 *
 * Los enteros se guardan como `number` mientras son exactos y como `bigint`
 * cuando no; las operaciones que desbordan dan la vuelta a 64 bits como en el
 * Lua oficial. Las cadenas son cadenas de bytes (ver lexer.ts).
 */

const { LuaError } = mod_rt_lexer;

                                                     

/** Las funciones nativas son generadores para poder suspenderlas. */

const MAX_INT = 2n ** 63n - 1n;
const MIN_INT = -(2n ** 63n);

function isTable(v          )                {
  return v instanceof LuaTable;
}

function isFunction(v          )                   {
  return (
    typeof v === "object" &&
    v !== null &&
    !(v instanceof LuaTable) &&
    !(v instanceof LuaThread) &&
    ((v               ).kind === "lua" || (v               ).kind === "native")
  );
}

function isThread(v          )                 {
  return v instanceof LuaThread;
}

function isInteger(v          )              {
  return typeof v === "bigint";
}

/**
 * Enteros de Lua: siempre `bigint`, con vuelta a 64 bits con signo.
 * (Un `number` es siempre un flotante, como en el intérprete oficial.)
 */
function intVal(n        )         {
  return BigInt.asIntN(64, n);
}

function toBig(v                 )         {
  return typeof v === "bigint" ? v : BigInt(v);
}

/**
 * Un hilo (corrutina). El generador se crea al primer `resume` y se reanuda
 * con `next`, así que un `yield` en el fondo de la pila suspende todo.
 */
class LuaThread {
  id        ;
  status              ;
  fn          ;
  gen                                                       = null;
  /** El hilo que lo reanudó, para `coroutine.status` y las trazas. */
  parent                  ;
  started = false;
  /** Error que mató al hilo, si murió por error. */
  error           = null;

  constructor(id        , fn           = null, parent                   = null) {
    this.id = id;
    this.fn = fn;
    this.parent = parent;
    this.status = "suspended";
  }
}

class LuaTable {
  arr             = [];
  hash = new Map                  ();
  meta                  = null;
  id        ;

  constructor(id        ) {
    this.id = id;
  }

  rawget(key          )           {
    if (typeof key === "number" || typeof key === "bigint") {
      const k = normNumKey(key);
      if (typeof k === "bigint") {
        if (k >= 1n && k <= BigInt(this.arr.length)) {
          const v = this.arr[Number(k) - 1];
          return v === undefined ? null : v;
        }
      }
      return this.hash.get(k) ?? null;
    }
    if (key === null) return null;
    return this.hash.get(key          ) ?? null;
  }

  rawset(key          , value          )       {
    if (typeof key === "number" || typeof key === "bigint") {
      const k = normNumKey(key);
      if (typeof k === "bigint" && k >= 1n && k <= 9007199254740991n) {
        const idx = Number(k) - 1;
        if (idx < this.arr.length) {
          this.arr[idx] = value;
          if (value === null) this.trim();
          return;
        }
        if (idx === this.arr.length) {
          if (value !== null) {
            this.arr.push(value);
            // La clave puede llevar en el hash desde antes de que la parte
            // array llegara hasta aquí (t[3] primero, t[1] y t[2] después).
            // Si no se quita, queda duplicada y `next` vuelve a entregarla
            // después del array: el bucle `pairs` no termina nunca.
            this.hash.delete(k);
            // Y arrastra del hash las claves que continúan la secuencia: es
            // lo que consigue el rehash del Lua oficial al crecer la parte
            // array. Sin esto, # de una tabla ya contigua se queda corto.
            let next = k + 1n;
            while (this.hash.has(next)) {
              this.arr.push(this.hash.get(next)            );
              this.hash.delete(next);
              next += 1n;
            }
          }
          return;
        }
      }
      if (value === null) this.hash.delete(k);
      else this.hash.set(k, value);
      return;
    }
    if (key === null) throw new LuaError("table index is nil");
    if (typeof key === "number" && Number.isNaN(key)) {
      throw new LuaError("table index is NaN");
    }
    if (value === null) this.hash.delete(key          );
    else this.hash.set(key          , value);
  }

          trim() {
    while (this.arr.length && this.arr[this.arr.length - 1] === null) this.arr.pop();
  }

  /** Devuelve una frontera válida, como el `#` de Lua. */
  len()         {
    this.trim();
    return this.arr.length;
  }

  keys()           {
    const out           = [];
    for (let i = 0; i < this.arr.length; i++) {
      if (this.arr[i] !== null && this.arr[i] !== undefined) out.push(BigInt(i + 1));
    }
    for (const k of this.hash.keys()) out.push(k);
    return out;
  }

  next(key          )                            {
    const count = this.arr.length;
    if (key === null) {
      for (let i = 0; i < count; i++) {
        if (this.arr[i] !== null && this.arr[i] !== undefined) return [BigInt(i + 1), this.arr[i]];
      }
      for (const [k, v] of this.hash) return [k, v];
      return null;
    }
    const nk = normNumKey(key);
    if (typeof nk === "bigint" && nk >= 1n && nk <= BigInt(count)) {
      for (let i = Number(nk); i < count; i++) {
        if (this.arr[i] !== null && this.arr[i] !== undefined) return [BigInt(i + 1), this.arr[i]];
      }
      for (const [k, v] of this.hash) return [k, v];
      return null;
    }
    let found = false;
    for (const [k, v] of this.hash) {
      if (found) return [k, v];
      if (k === nk) found = true;
    }
    return null;
  }
}

/**
 * Las claves numéricas enteras se guardan como `bigint`. Un flotante con valor
 * entero es la misma clave, igual que en Lua.
 */
function normNumKey(k                 )                  {
  if (typeof k === "bigint") return BigInt.asIntN(64, k);
  if (Number.isNaN(k)) return k;
  if (!Number.isFinite(k)) return k;
  if (Number.isInteger(k) && Math.abs(k) < 9223372036854775808) {
    return intVal(BigInt(k));
  }
  return k;
}

class Scope {
  vars = new Map                  ();
  parent              ;
  /** Argumentos extra de una función vararg, vistos por `...`. */
  varargs                    = null;
  /**
   * Tabla de globales (`_ENV`). Solo la usa el ámbito raíz: una variable que
   * no existe en ningún ámbito se lee y se escribe ahí.
   */
  fallback                  = null;
  /**
   * Locales `<close>` declaradas aquí, para cerrarlas al salir del bloque.
   * `pc` es el índice de la sentencia que las declaró: un `goto` hacia atrás
   * dentro del mismo bloque cierra sólo las que van después de la etiqueta.
   */
  toClose                                                   = [];
  /** Nombres `<const>` declarados aquí: asignarles es el error de Lua. */
  consts = new Set        ();

  constructor(parent               = null) {
    this.parent = parent;
  }

  has(name        )          {
    let s               = this;
    while (s) {
      if (s.vars.has(name)) return true;
      s = s.parent;
    }
    const globals = this.root().fallback;
    return globals ? globals.rawget(name) !== null : false;
  }

  get(name        )           {
    let s               = this;
    while (s) {
      if (s.vars.has(name)) return s.vars.get(name) ;
      s = s.parent;
    }
    const globals = this.root().fallback;
    return globals ? globals.rawget(name) : null;
  }

  getVarargs()             {
    let s               = this;
    while (s) {
      if (s.varargs) return s.varargs;
      s = s.parent;
    }
    return [];
  }

  /** Verdadero si el nombre es una local (no una global) visible aquí. */
  isLocal(name        )          {
    let s               = this;
    while (s) {
      if (s.vars.has(name)) return true;
      s = s.parent;
    }
    return false;
  }

  set(name        , value          ) {
    let s               = this;
    while (s) {
      if (s.vars.has(name)) {
        s.vars.set(name, value);
        return;
      }
      s = s.parent;
    }
    if (this.fallback) this.fallback.rawset(name, value);
    else this.root().vars.set(name, value);
  }

  /** ¿El nombre es una `<const>` visible desde aquí? */
  isConst(name        )          {
    let s               = this;
    while (s) {
      if (s.consts.has(name)) return true;
      if (s.vars.has(name)) return false;
      s = s.parent;
    }
    return false;
  }

  declare(name        , value          ) {
    this.vars.set(name, value);
  }

  root()        {
    let s        = this;
    while (s.parent) s = s.parent;
    return s;
  }
}

return {
  MAX_INT,
  MIN_INT,
  isTable,
  isFunction,
  isThread,
  isInteger,
  intVal,
  toBig,
  LuaThread,
  LuaTable,
  Scope,
};
})();

/* ---------- rt/luaNum.js ---------- */
const mod_rt_luaNum = (function () {
/**
 * Números de Lua: conversión de cadenas, formato `%g` y `tostring`.
 *
 * Los enteros son `bigint` (siempre) y los flotantes son `number`. Así el
 * intérprete distingue `1` de `1.0`, como el Lua real.
 */

const { MAX_INT, MIN_INT, intVal } = mod_rt_luaValues;

/**
 * Redondeo decimal como el de C: se redondea el valor *exacto* del flotante
 * (mitad a par), no una aproximación en coma flotante. Así `%.1f` de 1.25 da
 * `1.2`, igual que `printf`.
 */
function scaleRound(x        , digits        )         {
  if (!Number.isFinite(x)) return String(x);
  if (x === 0 || Object.is(x, -0)) {
    const zero = digits > 0 ? "0." + "0".repeat(digits) : "0";
    return Object.is(x, -0) ? "-" + zero : zero;
  }
  const ax = Math.abs(x);
  // Descomposición binaria exacta de un double: ax = m * 2^e2.
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, ax);
  const bits = view.getBigUint64(0);
  const expoBits = Number((bits >> 52n) & 0x7ffn);
  let m = bits & ((1n << 52n) - 1n);
  let e2        ;
  if (expoBits === 0) e2 = -1074;
  else {
    m |= 1n << 52n;
    e2 = expoBits - 1075;
  }
  // Queremos round(m * 2^e2 * 10^digits) como entero.
  let num = m;
  let den = 1n;
  if (e2 >= 0) num <<= BigInt(e2);
  else den <<= BigInt(-e2);
  if (digits >= 0) num *= 10n ** BigInt(digits);
  else den *= 10n ** BigInt(-digits);
  let q = num / den;
  const r2 = (num % den) * 2n;
  if (r2 > den || (r2 === den && q % 2n === 1n)) q += 1n;
  let text = q.toString();
  const negative = x < 0;
  if (digits > 0) {
    while (text.length <= digits) text = "0" + text;
    text = text.slice(0, text.length - digits) + "." + text.slice(text.length - digits);
  }
  return (negative ? "-" : "") + text;
}

/** `%.Ng` de C, para N dígitos significativos. */
function fmtG(x        , prec        )         {
  if (prec < 1) prec = 1;
  if (Number.isNaN(x)) return "nan";
  if (x === Infinity) return "inf";
  if (x === -Infinity) return "-inf";
  const neg = x < 0 || Object.is(x, -0);
  const sign = neg ? "-" : "";
  const body = Math.abs(x).toExponential(Math.max(0, prec - 1));
  const at = body.indexOf("e");
  const mant = trimZeros(body.slice(0, at));
  const expo = parseInt(body.slice(at + 1), 10);
  void body;
  // `%g` usa notación científica si el exponente es < -4 o >= precisión.
  const useExpo = expo < -4 || expo >= prec;
  let text        ;
  if (useExpo) {
    const abs = Math.abs(expo);
    text = `${mant}e${expo < 0 ? "-" : "+"}${abs < 10 ? "0" + abs : abs}`;
  } else {
    text = trimZeros(scaleRound(Math.abs(x), Math.max(0, prec - 1 - expo)));
  }
  return sign + text;
}

function trimZeros(text        )         {
  if (!text.includes(".")) return text;
  return text.replace(/0+$/, "").replace(/\.$/, "");
}

/** `tostring` de un flotante: `%.14g` y luego `.0` si parece entero. */
function floatToStr(x        )         {
  const out = fmtG(x, 14);
  if (out === "inf" || out === "-inf" || out === "nan" || out === "-nan") return out;
  if (/[.eEnN]/.test(out)) return out;
  return out + ".0";
}

/** `tostring` de un número Lua (entero o flotante). */
function numToStr(x                 )         {
  return typeof x === "bigint" ? x.toString() : floatToStr(x);
}

/**
 * Convierte una cadena a número como `tonumber`, o null.
 * Rechaza `inf`/`nan`, como el Lua oficial.
 */
function strToNum(s        )                         {
  const text = s.trim();
  if (text === "") return null;
  if (/[nN]/.test(text)) return null;

  // Enteros decimales y hexadecimales, con vuelta a 64 bits.
  const m = /^([-+]?)(?:(\d+)|0[xX]([0-9a-fA-F]+))$/.exec(text);
  if (m) {
    let big        ;
    if (m[3] !== undefined) big = BigInt("0x" + m[3]);
    else big = BigInt(m[2]);
    if (m[1] === "-") big = -big;
    // El hexadecimal da la vuelta sobre 64 bits (`0x10000000000000000` es 0,
    // `0xffffffffffffffff` es -1); el decimal que no cabe se vuelve flotante
    // y pierde precisión, que es lo que hace `tonumber("18446744073709551615")`.
    if (m[3] !== undefined) return intVal(BigInt.asIntN(64, big));
    if (big < MIN_INT || big > MAX_INT) return Number(big);
    return intVal(big);
  }

  // Flotantes: decimales con exponente o hexadecimales con `p`.
  if (/^[-+]?0[xX]/.test(text)) {
    const value = hexFloat(text);
    return value === null ? null : value;
  }
  if (!/^[-+]?(\d+\.\d*|\.\d+|\d+)([eE][-+]?\d+)?$/.test(text)) return null;
  const value = Number(text);
  if (Number.isNaN(value)) return null;
  // Un decimal en el rango entero sigue siendo flotante: "3" aquí ya se
  // resolvió como entero, así que solo quedan formas con punto o exponente.
  return value;
}

function hexFloat(text        )                {
  const sign = text.startsWith("-") ? -1 : 1;
  const body = text.replace(/^[-+]/, "");
  const m = /^0[xX]([0-9a-fA-F]*)(?:\.([0-9a-fA-F]*))?(?:[pP]([-+]?\d+))?$/.exec(body);
  if (!m) return null;
  if (m[1] === "" && (m[2] ?? "") === "") return null;
  const intPart = m[1] ? parseInt(m[1], 16) : 0;
  let frac = 0;
  const digits = m[2] ?? "";
  for (let i = 0; i < digits.length; i++) frac += parseInt(digits[i], 16) / 16 ** (i + 1);
  const exp = m[3] ? parseInt(m[3], 10) : 0;
  return sign * (intPart + frac) * 2 ** exp;
}

/** Igual que `strToNum`; nombre que usa el intérprete al coercionar. */
const strToNumLoose = strToNum;

/** Comprueba que una cadena sea un entero válido para `tonumber`. */
function strToInt(s        )                         {
  const n = strToNum(s);
  if (n === null) return null;
  if (typeof n === "bigint") return n;
  // `Number(MAX_INT)` redondea a 2^63, así que la comparación se hace en
  // bigint: 9223372036854775808.0 no cabe y debe dar nil, no -2^63.
  if (Number.isInteger(n)) {
    const big = BigInt(n);
    if (big >= MIN_INT && big <= MAX_INT) return big;
  }
  return null;
}

/** Formatea un número como `%q` de Lua (literal reconstruible). */
function quoteNumber(x                 )         {
  if (typeof x === "bigint") return x.toString();
  if (Number.isInteger(x) && Math.abs(x) < 1e15) return floatToStr(x);
  if (x === Infinity) return "1e9999";
  if (x === -Infinity) return "-1e9999";
  if (Number.isNaN(x)) return "(0/0)";
  const s = fmtG(x, 17);
  return s.includes(".") || s.includes("e") ? s : s + ".0";
}

/** Formatea una cadena como literal de Lua (`%q`). */
function quoteString(s        )         {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const code = s.charCodeAt(i);
    if (c === '"' || c === "\\" || c === "\n") {
      out += "\\" + c;
    } else if (code < 32 || code === 127) {
      const next = s[i + 1] ?? "";
      if (next >= "0" && next <= "9") out += "\\" + String(code).padStart(3, "0");
      else out += "\\" + String(code);
    } else {
      out += c;
    }
  }
  return out + '"';
}

return {
  scaleRound,
  fmtG,
  floatToStr,
  numToStr,
  strToNum,
  strToNumLoose,
  strToInt,
  quoteNumber,
  quoteString,
};
})();

/* ---------- rt/luaOps.js ---------- */
const mod_rt_luaOps = (function () {
/**
 * Operaciones primitivas de Lua 5.4 sobre números y cadenas.
 *
 * Los enteros son `bigint` y dan la vuelta a 64 bits con signo, igual que
 * `lua_Integer`. Los flotantes son `number` (double). La comparación entre
 * ambos es exacta, como en `ltnum`/`lenum` de `lvm.c`.
 */

const { MAX_INT, MIN_INT, intVal, toBig } = mod_rt_luaValues;
const { numToStr } = mod_rt_luaNum;

const ARITH_META                         = {
  "+": "__add",
  "-": "__sub",
  "*": "__mul",
  "/": "__div",
  "//": "__idiv",
  "%": "__mod",
  "^": "__pow",
  "&": "__band",
  "|": "__bor",
  "~": "__bxor",
  "<<": "__shl",
  ">>": "__shr",
};

const COMPARE_META                         = {
  "==": "__eq",
  "<": "__lt",
  "<=": "__le",
};

function isNum(v          )                       {
  return typeof v === "number" || typeof v === "bigint";
}

/** Igualdad numérica exacta entre entero y flotante. */
function numEq(a                 , b                 )          {
  if (typeof a === "bigint" && typeof b === "bigint") return a === b;
  if (typeof a === "number" && typeof b === "number") return a === b;
  const i = typeof a === "bigint" ? a : (b          );
  const f = typeof a === "bigint" ? (b          ) : (a          );
  if (!Number.isInteger(f)) return false;
  if (f < -9223372036854775808 || f >= 9223372036854775808) return false;
  return BigInt(f) === BigInt.asIntN(64, i);
}

/** -1, 0, 1 o null si no son comparables. */
function numCompare(a                 , b                 )                {
  if (typeof a === "bigint" && typeof b === "bigint") return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isNaN(a) || Number.isNaN(b)) return null;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (typeof a === "bigint") return cmpIntFloat(a, b          );
  return negate(cmpIntFloat(b          , a          ));
}

function negate(n               )                {
  return n === null ? null : -n;
}

function cmpIntFloat(i        , f        )                {
  if (Number.isNaN(f)) return null;
  if (f === Infinity) return -1;
  if (f === -Infinity) return 1;
  if (f >= 9223372036854775808) return -1;
  if (f < -9223372036854775808) return 1;
  // `Math.floor` es exacto en este rango; si `i` es menor que el suelo de `f`,
  // entonces es menor que `f`.
  const floor = Math.floor(f);
  const b = BigInt(floor);
  const ic = BigInt.asIntN(64, i);
  if (ic < b) return -1;
  if (ic > b) return 1;
  return 0;
}

/** Texto de un valor en una concatenación, o null si no es convertible. */
function concatStr(v          )                {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "bigint") return numToStr(v);
  return null;
}

function intDiv(x        , y        )         {
  let q = x / y;
  if (x % y !== 0n && (x < 0n) !== (y < 0n)) q -= 1n;
  return BigInt.asIntN(64, q);
}

function intMod(x        , y        )         {
  let r = x % y;
  if (r !== 0n && (r < 0n) !== (y < 0n)) r += y;
  return BigInt.asIntN(64, r);
}

/** Desplazamiento lógico de 64 bits, como `luaV_shiftl`. */
function shiftLeft(x        , n        )         {
  if (n < 0n) return shiftRight(x, -n);
  if (n >= 64n) return 0n;
  return intVal(BigInt.asUintN(64, x) << n);
}

function shiftRight(x        , n        )         {
  if (n < 0n) return shiftLeft(x, -n);
  if (n >= 64n) return 0n;
  return intVal(BigInt.asUintN(64, x) >> n);
}

/** Aplica un operador aritmético a dos enteros, con vuelta a 64 bits. */
function intArith(op        , a        , b        )           {
  const x = BigInt.asIntN(64, a);
  const y = BigInt.asIntN(64, b);
  switch (op) {
    case "+": return intVal(x + y);
    case "-": return intVal(x - y);
    case "*": return intVal(x * y);
    case "//":
      if (y === 0n) throw new RangeError("attempt to divide by zero");
      return intVal(intDiv(x, y));
    case "%":
      if (y === 0n) throw new RangeError("attempt to perform 'n%%0'");
      return intVal(intMod(x, y));
    case "&": return intVal(BigInt.asIntN(64, x & y));
    case "|": return intVal(BigInt.asIntN(64, x | y));
    case "~": return intVal(BigInt.asIntN(64, x ^ y));
    case "<<": return shiftLeft(x, y);
    case ">>": return shiftRight(x, y);
  }
  throw new RangeError(`unsupported integer operator '${op}'`);
}

/** Aplica un operador aritmético a dos flotantes. */
function floatArith(op        , a        , b        )         {
  switch (op) {
    case "+": return a + b;
    case "-": return a - b;
    case "*": return a * b;
    case "/": return a / b;
    case "//": return Math.floor(a / b);
    case "%": {
      if (b === 0) return NaN;
      if (a === Infinity) return NaN;
      let r = a % b;
      if (r !== 0 && (r < 0) !== (b < 0)) r += b;
      return r;
    }
    case "^": return Math.pow(a, b);
  }
  throw new RangeError(`unsupported float operator '${op}'`);
}

return {
  ARITH_META,
  COMPARE_META,
  isNum,
  numEq,
  numCompare,
  concatStr,
  intDiv,
  intMod,
  shiftLeft,
  shiftRight,
  intArith,
  floatArith,
  MAX_INT,
  MIN_INT,
  toBig,
};
})();

/* ---------- rt/luaAux.js ---------- */
const mod_rt_luaAux = (function () {
/**
 * Ayudas para implementar la librería estándar: comprobación de argumentos,
 * conversión de índices y mensajes de error como los de `luaL_argerror`.
 */

const { LuaError } = mod_rt_lexer;

const { isTable, LuaTable, isInteger } = mod_rt_luaValues;
const { strToNum } = mod_rt_luaNum;

/** Error de argumento: `bad argument #n to 'fn' (msg)`. */
function argError(n        , fn        , message        )        {
  throw new LuaError(`bad argument #${n} to '${fn}' (${message})`);
}

function typeArgError(
  n        ,
  fn        ,
  expected        ,
  got                      ,
  I         ,
)        {
  // Sin argumento, `luaL_typename` dice "no value" (no "nil"): es lo que imprime
  // el binario en `bad argument #1 to 'coroutine.create'`.
  const tipo = got === undefined ? "no value" : I.typeName(got);
  const err = new LuaError(`bad argument #${n} to '${fn}' (${expected} expected, got ${tipo})`);
  const punto = fn.lastIndexOf(".");
  if (punto >= 0) err.nombreCorto = fn.slice(punto + 1);
  throw err;
}

function checkAny(args            , n        , fn        )           {
  if (n > args.length) argError(n, fn, "value expected");
  return args[n - 1] ?? null;
}

function checkString(args            , n        , fn        , I         )         {
  const v = n <= args.length ? args[n - 1] : null;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "bigint") return I.toStr(v);
  return typeArgError(n, fn, "string", v, I);
}

/** Cadena o número: `luaL_checknumber` acepta cadenas numéricas. */
function checkNumber(args            , n        , fn        , I         )         {
  const v = n <= args.length ? args[n - 1] : null;
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string") {
    const x = strToNum(v);
    if (x !== null) return Number(x);
  }
  return typeArgError(n, fn, "number", v, I);
}

function checkInteger(args            , n        , fn        , I         )                  {
  const v = n <= args.length ? args[n - 1] : null;
  if (typeof v === "bigint") return v;
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string") {
    const x = strToNum(v);
    if (x !== null && isInteger(x)) return x;
    if (x !== null) argError(n, fn, "number has no integer representation");
  }
  return typeArgError(n, fn, "number", v, I);
}

function optInteger(args            , n        , fn        , I         , def                 )                  {
  const v = n <= args.length ? args[n - 1] : null;
  if (v === null || v === undefined) return def;
  return checkInteger(args, n, fn, I);
}

function checkTable(args            , n        , fn        , I         )           {
  const v = n <= args.length ? args[n - 1] : null;
  if (isTable(v)) return v;
  return typeArgError(n, fn, "table", v, I);
}

function optTable(args            , n        , fn        , I         )                  {
  const v = n <= args.length ? args[n - 1] : null;
  if (v === null || v === undefined) return null;
  return checkTable(args, n, fn, I);
}

function checkFunction(args            , n        , fn        , I         )           {
  const v = n <= args.length ? args[n - 1] : undefined;
  if (typeof v === "object" && v !== null && "kind" in (v          )) return v;
  return typeArgError(n, fn, "function", v, I);
}

/** Índice relativo a una cadena: `posrelatI`. */
function posRelative(pos        , len        )         {
  if (pos >= 0) return pos;
  if (pos < -len) return 0;
  return len + pos + 1;
}

/** Índice normalizado a base 0; -1 si cae fuera. */
function strIndex(pos        , len        )         {
  const p = posRelative(pos, len);
  if (p < 1 || p > len + 1) return -1;
  return p - 1;
}

function toInt(v          , I         )         {
  const x = I.toInteger(v);
  return Number(x);
}

return {
  argError,
  typeArgError,
  checkAny,
  checkString,
  checkNumber,
  checkInteger,
  optInteger,
  checkTable,
  optTable,
  checkFunction,
  posRelative,
  strIndex,
  toInt,
};
})();

/* ---------- rt/luaPattern.js ---------- */
const mod_rt_luaPattern = (function () {
/**
 * Patrones de Lua (`string.find`, `match`, `gmatch`, `gsub`).
 *
 * Traducción de `lstrlib.c`: pila de capturas con niveles, retroceso,
 * clases `%a %d %s …`, conjuntos `[...]`, cuantificadores `* + - ?`, anclas,
 * `%bxy`, `%f[...]` y referencias hacia atrás `%1`.
 */

const MAX_CAPTURES = 32;
const CAP_UNFINISHED = -1;
const CAP_POSITION = -2;

class Pattern {
  src        ;
  s        ;
  capture            = [];
  level = 0;

  constructor(src        , s        ) {
    this.src = src;
    this.s = s;
  }

  // ------------------------------------------------------------ clases

          classEnd(pi        )         {
    const p = this.src;
    switch (p[pi]) {
      case "%": {
        if (pi + 1 >= p.length) throw new Error("malformed pattern (ends with '%')");
        return pi + 2;
      }
      case "[": {
        let i = pi + 1;
        if (p[i] === "^") i++;
        do {
          if (i >= p.length) throw new Error("malformed pattern (missing ']')");
          if (p[i] === "%") i++;
          i++;
        } while (p[i] !== "]");
        return i + 1;
      }
      default:
        return pi + 1;
    }
  }

          matchClass(c        , cl        )          {
    const code = c.charCodeAt(0);
    let res         ;
    switch (cl.toLowerCase()) {
      case "a": res = (code >= 65 && code <= 90) || (code >= 97 && code <= 122); break;
      case "c": res = code < 32 || code === 127; break;
      case "d": res = code >= 48 && code <= 57; break;
      case "g": res = code > 32 && code < 127; break;
      case "l": res = code >= 97 && code <= 122; break;
      case "p": res = isPunct(code); break;
      case "s": res = code === 32 || (code >= 9 && code <= 13); break;
      case "u": res = code >= 65 && code <= 90; break;
      case "w": res = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122); break;
      case "x": res = (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102); break;
      default: return cl === c;
    }
    const lower = cl.toLowerCase();
    return cl === lower ? res : !res;
  }

          matchBracketClass(c        , pi        , ec        )          {
    const p = this.src;
    let i = pi + 1;
    let negate = false;
    if (p[i] === "^") {
      negate = true;
      i++;
    }
    while (i < ec) {
      if (p[i] === "%") {
        i++;
        if (this.matchClass(c, p[i])) return !negate;
        i++;
      } else if (p[i + 1] === "-" && i + 2 < ec) {
        i += 2;
        if (p[i - 2].charCodeAt(0) <= c.charCodeAt(0) && c.charCodeAt(0) <= p[i].charCodeAt(0)) {
          return !negate;
        }
        i++;
      } else {
        if (p[i] === c) return !negate;
        i++;
      }
    }
    return negate;
  }

          singleMatch(si        , pi        , ep        )          {
    if (si >= this.s.length) return false;
    const c = this.s[si];
    switch (this.src[pi]) {
      case ".": return true;
      case "%": return this.matchClass(c, this.src[pi + 1]);
      case "[": return this.matchBracketClass(c, pi, ep - 1);
      default: return this.src[pi] === c;
    }
  }

          matchBalance(si        , pi        )         {
    if (pi + 1 >= this.src.length) throw new Error("missing arguments to '%b'");
    const open = this.src[pi];
    const close = this.src[pi + 1];
    if (si >= this.s.length || this.s[si] !== open) return -1;
    let count = 1;
    let i = si + 1;
    while (i < this.s.length) {
      if (this.s[i] === close) {
        if (--count === 0) return i + 1;
      } else if (this.s[i] === open) {
        count++;
      }
      i++;
    }
    return -1;
  }

  // --------------------------------------------------------- capturas

          captureToClose()         {
    for (let l = this.level - 1; l >= 0; l--) {
      if (this.capture[l].len === CAP_UNFINISHED) return l;
    }
    throw new Error("invalid pattern capture");
  }

          startCapture(si        , pi        )         {
    if (this.level >= MAX_CAPTURES) throw new Error("too many captures");
    this.capture[this.level] = { start: si, len: CAP_UNFINISHED };
    this.level++;
    const res = this.match(si, pi);
    if (res < 0) this.level--;
    return res;
  }

          endCapture(si        , pi        )         {
    const l = this.captureToClose();
    this.capture[l].len = si - this.capture[l].start;
    const res = this.match(si, pi);
    if (res < 0) this.capture[l].len = CAP_UNFINISHED;
    return res;
  }

          matchCapture(si        , l        )         {
    const cap = this.capture[l];
    if (!cap || cap.len === CAP_UNFINISHED) throw new Error("invalid capture index");
    if (cap.len === CAP_POSITION) {
      // Una captura de posición solo vale como valor, no como patrón.
      throw new Error("invalid capture index");
    }
    const text = this.s.slice(cap.start, cap.start + cap.len);
    if (this.s.startsWith(text, si)) return si + cap.len;
    return -1;
  }

  // ------------------------------------------------------- expansiones

          maxExpand(si        , pi        , ep        )         {
    let count = 0;
    while (this.singleMatch(si + count, pi, ep)) count++;
    while (count >= 0) {
      const res = this.match(si + count, ep + 1);
      if (res >= 0) return res;
      count--;
    }
    return -1;
  }

          minExpand(si        , pi        , ep        )         {
    for (;;) {
      const res = this.match(si, ep + 1);
      if (res >= 0) return res;
      if (this.singleMatch(si, pi, ep)) si++;
      else return -1;
    }
  }

  // ------------------------------------------------------------- motor

  /** Coincidencia desde (si, pi); restaura el nivel de capturas al fallar. */
  match(si        , pi        )         {
    const savedLevel = this.level;
    const res = this.matchInner(si, pi);
    if (res < 0) this.level = savedLevel;
    return res;
  }

          matchInner(si        , pi        )         {
    const p = this.src;
    for (;;) {
      if (pi >= p.length) return si;
      switch (p[pi]) {
        case "(": {
          if (p[pi + 1] === ")") {
            // Captura de posición.
            if (this.level >= MAX_CAPTURES) throw new Error("too many captures");
            this.capture[this.level] = { start: si, len: CAP_POSITION };
            this.level++;
            const res = this.match(si, pi + 2);
            if (res < 0) this.level--;
            return res;
          }
          return this.startCapture(si, pi + 1);
        }
        case ")":
          return this.endCapture(si, pi + 1);
        case "$":
          if (pi + 1 === p.length) return si === this.s.length ? si : -1;
          break;
        case "%": {
          const next = p[pi + 1];
          if (next === "b") {
            const res = this.matchBalance(si, pi + 2);
            if (res < 0) return -1;
            si = res;
            pi += 4;
            continue;
          }
          if (next === "f") {
            pi += 2;
            if (p[pi] !== "[") throw new Error("missing '[' after '%f' in pattern");
            const ep = this.classEnd(pi);
            const previous = si === 0 ? "\0" : this.s[si - 1];
            const current = si < this.s.length ? this.s[si] : "\0";
            if (!this.matchBracketClass(previous, pi, ep - 1) &&
              this.matchBracketClass(current, pi, ep - 1)) {
              pi = ep;
              continue;
            }
            return -1;
          }
          if (next >= "1" && next <= "9") {
            const res = this.matchCapture(si, next.charCodeAt(0) - 49);
            if (res < 0) return -1;
            si = res;
            pi += 2;
            continue;
          }
          break;
        }
        default:
          break;
      }

      const ep = this.classEnd(pi);
      const quant = p[ep];
      if (!this.singleMatch(si, pi, ep)) {
        if (quant === "*" || quant === "?" || quant === "-") {
          pi = ep + 1;
          continue;
        }
        return -1;
      }
      switch (quant) {
        case "?": {
          const res = this.match(si + 1, ep + 1);
          if (res >= 0) return res;
          pi = ep + 1;
          continue;
        }
        case "+":
          return this.maxExpand(si + 1, pi, ep);
        case "*":
          return this.maxExpand(si, pi, ep);
        case "-":
          return this.minExpand(si, pi, ep);
        default: {
          si++;
          pi = ep;
          continue;
        }
      }
    }
  }

  // ------------------------------------------------------------- API

  exec(init        , anchor         )                     {
    let si = init;
    if (anchor) {
      this.level = 0;
      const end = this.match(si, 0);
      if (end < 0) return null;
      return { start: si, end, captures: this.capture.slice(0, this.level) };
    }
    while (si <= this.s.length) {
      this.level = 0;
      this.capture = [];
      const end = this.match(si, 0);
      if (end >= 0) {
        return { start: si, end, captures: this.capture.slice(0, this.level) };
      }
      si++;
    }
    return null;
  }
}

function isPunct(code        )          {
  return (code >= 33 && code <= 47) || (code >= 58 && code <= 64) ||
    (code >= 91 && code <= 96) || (code >= 123 && code <= 126);
}

function stripAnchor(pat        )                                    {
  if (pat.startsWith("^")) return { anchor: true, body: pat.slice(1) };
  return { anchor: false, body: pat };
}

/** Índice base 0 de `init` (1 = primero), con signo relativo al final. */
function normalizeInit(init        , len        )         {
  if (init > 0) return init - 1;
  if (init === 0) return 0;
  if (init < -len) return 0;
  return len + init;
}

return {
  Pattern,
  stripAnchor,
  normalizeInit,
  CAP_POSITION,
};
})();

/* ---------- rt/luaString.js ---------- */
const mod_rt_luaString = (function () {
/**
 * Biblioteca `string` de Lua 5.4.
 *
 * Las cadenas son cadenas de bytes: los índices cuentan bytes y `string.byte`
 * devuelve el código de byte, como el Lua real.
 */

const { LuaError } = mod_rt_lexer;

const { LuaTable: Table, intVal, isFunction, isTable } = mod_rt_luaValues;
const { Pattern, stripAnchor, CAP_POSITION } = mod_rt_luaPattern;
const { strToNum, quoteNumber, quoteString, fmtG, scaleRound } = mod_rt_luaNum;
const { argError, checkInteger, checkNumber, checkString, checkTable, optInteger, posRelative, strIndex, typeArgError } = mod_rt_luaAux;

function installString(I         ) {
  const str = I.newTable();
  const put = (name        , fn                                                                                  ) => {
    I.setNative(str, name, fn);
  };
  // La metatabla de las cadenas apunta a esta misma tabla: `("x"):upper()`.
  const method = (name        , fn                                  ) => put(name, fn);

  I.stringMeta = I.newTable();
  I.stringMeta.rawset("__index", str);
  I.stringMethods = str;

  method("len", (args) => {
    const s = checkString(args, 1, "len", I);
    return [BigInt(s.length)];
  });

  method("sub", (args) => {
    const s = checkString(args, 1, "sub", I);
    const len = s.length;
    const i = Number(checkInteger(args, 2, "sub", I));
    let j = args.length >= 3 && args[2] !== null ? Number(checkInteger(args, 3, "sub", I)) : -1;
    let start = posRelative(i, len);
    let end = posRelative(j, len);
    if (start < 1) start = 1;
    if (end > len) end = len;
    if (start > end) return [""];
    return [s.slice(start - 1, end)];
  });

  method("upper", (args) => {
    const s = checkString(args, 1, "upper", I);
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      out += c >= 97 && c <= 122 ? String.fromCharCode(c - 32) : s[i];
    }
    return [out];
  });

  method("lower", (args) => {
    const s = checkString(args, 1, "lower", I);
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      out += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : s[i];
    }
    return [out];
  });

  method("rep", (args) => {
    const s = checkString(args, 1, "rep", I);
    const n = Number(checkInteger(args, 2, "rep", I));
    const sep = args.length >= 3 && args[2] !== null ? checkString(args, 3, "rep", I) : "";
    if (n <= 0) return [""];
    if (n === 1) return [s];
    if (s.length * n > 200_000_000) argError(1, "rep", "resulting string too large");
    if (sep === "") return [s.repeat(n)];
    const parts           = [];
    for (let i = 0; i < n; i++) parts.push(s);
    return [parts.join(sep)];
  });

  method("reverse", (args) => {
    const s = checkString(args, 1, "reverse", I);
    return [s.split("").reverse().join("")];
  });

  method("byte", (args) => {
    const s = checkString(args, 1, "byte", I);
    const len = s.length;
    let i = args.length >= 2 && args[1] !== null ? Number(checkInteger(args, 2, "byte", I)) : 1;
    let j = args.length >= 3 && args[2] !== null ? Number(checkInteger(args, 3, "byte", I)) : i;
    i = posRelative(i, len);
    j = posRelative(j, len);
    if (i < 1) i = 1;
    if (j > len) j = len;
    const out             = [];
    for (let k = i; k <= j; k++) out.push(BigInt(s.charCodeAt(k - 1)));
    return out;
  });

  method("char", (args) => {
    let out = "";
    for (let i = 0; i < args.length; i++) {
      const n = Number(checkInteger(args, i + 1, "char", I));
      if (n < 0 || n > 255) argError(i + 1, "char", "value out of range");
      out += String.fromCharCode(n);
    }
    return [out];
  });

  // ------------------------------------------------------------- patrones

  method("find", (args) => {
    const s = checkString(args, 1, "find", I);
    const pat = checkString(args, 2, "find", I);
    const init = args.length >= 3 && args[2] !== null ? Number(checkInteger(args, 3, "find", I)) : 1;
    const plain = args.length >= 4 ? I.truthy(args[3]) : false;
    let start = posRelative(init, s.length);
    if (start < 1) start = 1;
    if (start > s.length + 1) return [null];

    if (plain || !/[%^$*+?.(\[\]-]/.test(pat)) {
      const idx = s.indexOf(pat, start - 1);
      if (idx < 0) return [null];
      return [BigInt(idx + 1), BigInt(idx + pat.length)];
    }

    const { anchor, body } = stripAnchor(pat);
    const pm = new Pattern(body, s);
    const res = pm.exec(start - 1, anchor);
    if (res === null) return [null];
    const out             = [BigInt(res.start + 1), BigInt(res.end)];
    for (const cap of res.captures) {
      if (cap.len === CAP_POSITION) out.push(BigInt(cap.start + 1));
      else out.push(s.slice(cap.start, cap.start + cap.len));
    }
    return out;
  });

  method("match", (args) => {
    const s = checkString(args, 1, "match", I);
    const pat = checkString(args, 2, "match", I);
    const init = args.length >= 3 && args[2] !== null ? Number(checkInteger(args, 3, "match", I)) : 1;
    let start = posRelative(init, s.length);
    if (start < 1) start = 1;
    if (start > s.length + 1) return [null];
    const { anchor, body } = stripAnchor(pat);
    const pm = new Pattern(body, s);
    const res = pm.exec(start - 1, anchor);
    if (res === null) return [null];
    if (res.captures.length === 0) return [s.slice(res.start, res.end)];
    return captureValues(res.captures, s);
  });

  method("gmatch", (args) => {
    const s = checkString(args, 1, "gmatch", I);
    const pat = checkString(args, 2, "gmatch", I);
    const pm = new Pattern(pat, s);
    let pos = 0;
    let lastEnd = -1;
    const state = new Table(0);
    void state;
    const iterator           = {
      kind: "native",
      name: "for iterator",
      native: function* ()                                                {
        while (pos <= s.length) {
          const res = pm.exec(pos, false);
          if (res === null) return [null];
          if (res.end === lastEnd) {
            pos = res.start + 1;
            continue;
          }
          pos = lastEnd = res.end;
          if (res.captures.length === 0) return [s.slice(res.start, res.end)];
          return captureValues(res.captures, s);
        }
        return [null];
      },
    };
    return [iterator];
  });

  method("gsub", (args) => {
    const s = checkString(args, 1, "gsub", I);
    let pat = checkString(args, 2, "gsub", I);
    const repl = args.length >= 3 ? args[2] : null;
    const maxN = args.length >= 4 && args[3] !== null
      ? Number(checkInteger(args, 4, "gsub", I))
      : s.length + 1;
    const replType = I.typeName(repl);
    if (replType !== "string" && replType !== "number" && replType !== "function" && replType !== "table") {
      argError(3, "gsub", "string/function/table expected");
    }

    let anchor = false;
    if (pat.startsWith("^")) {
      anchor = true;
      pat = pat.slice(1);
    }

    const pm = new Pattern(pat, s);
    const out           = [];
    let src = 0;
    let lastMatch = -1;
    let n = 0;
    let changed = false;

    while (n < maxN) {
      const res = pm.exec(src, false);
      if (res === null) break;
      if (res.end === lastMatch) {
        if (src < s.length) out.push(s[src++]);
        else break;
        if (anchor) break;
        continue;
      }
      n++;
      out.push(s.slice(src, res.start));
      out.push(replacementFor(res, s, repl, I));
      changed = true;
      src = lastMatch = res.end;
      if (anchor) break;
    }

    if (!changed) return [s, intVal(BigInt(n))];
    out.push(s.slice(src));
    return [out.join(""), intVal(BigInt(n))];
  });

  method("format", (args) => {
    const fmt = checkString(args, 1, "format", I);
    return [formatString(fmt, args, I)];
  });

  method("dump", () => {
    throw new LuaError("unable to dump given function");
  });

  // ------------------------------------------------------- pack / unpack

  method("pack", (args) => {
    const fmt = checkString(args, 1, "pack", I);
    const [bytes, _] = packBytes(fmt, args.slice(1), I, "pack");
    return [bytes];
  });

  method("packsize", (args) => {
    const fmt = checkString(args, 1, "packsize", I);
    return [packSizeTest(fmt)];
  });

  method("unpack", (args) => {
    const fmt = checkString(args, 1, "unpack", I);
    const data = checkString(args, 2, "unpack", I);
    const pos = args.length >= 3 && args[2] !== null ? Number(checkInteger(args, 3, "unpack", I)) : 1;
    return unpackBytes(fmt, data, pos, I);
  });

  return str;
}

function captureValues(caps           , s        )             {
  return caps.map((c) =>
    c.len === CAP_POSITION ? BigInt(c.start + 1) : s.slice(c.start, c.start + c.len),
  );
}

function replacementFor(
  res                                                     ,
  s        ,
  repl          ,
  I         ,
)         {
  const whole = s.slice(res.start, res.end);
  if (typeof repl === "string" || typeof repl === "number" || typeof repl === "bigint") {
    return expandReplacement(typeof repl === "string" ? repl : I.toStr(repl), res, s, whole);
  }
  if (isFunction(repl)) {
    const caps = res.captures.length ? captureValues(res.captures, s) : [whole];
    const out = I.callValue(repl, caps)[0] ?? null;
    if (out === null || out === false) return whole;
    return I.toStr(out);
  }
  if (!isTable(repl)) return whole;
  // Tabla: la primera captura (o la coincidencia entera) es la clave.
  const key = res.captures.length ? captureValues(res.captures, s)[0] : whole;
  const out = I.index(repl, key);
  if (out === null || out === false) return whole;
  return I.toStr(out);
}

function expandReplacement(
  template        ,
  res                         ,
  s        ,
  whole        ,
)         {
  let out = "";
  for (let i = 0; i < template.length; i++) {
    const c = template[i];
    if (c !== "%") {
      out += c;
      continue;
    }
    const n = template[++i];
    if (n === undefined) throw new LuaError("invalid use of '%' in replacement string");
    if (n === "%") out += "%";
    else if (n === "0") out += whole;
    else if (n >= "1" && n <= "9") {
      const cap = res.captures[Number(n) - 1];
      if (!cap) throw new LuaError(`invalid capture index %${n}`);
      out += cap.len === CAP_POSITION ? String(cap.start + 1) : s.slice(cap.start, cap.start + cap.len);
    } else {
      throw new LuaError(`invalid use of '%' in replacement string`);
    }
  }
  return out;
}

// ------------------------------------------------------------- string.format

const FLAGS = "-+#0 ";

function formatString(fmt        , args            , I         )         {
  let out = "";
  let arg = 1;
  let i = 0;
  while (i < fmt.length) {
    const c = fmt[i];
    if (c !== "%") {
      out += c;
      i++;
      continue;
    }
    i++;
    if (fmt[i] === "%") {
      out += "%";
      i++;
      continue;
    }
    const specStart = i;
    while (i < fmt.length && (FLAGS.includes(fmt[i]) || /[0-9.]/.test(fmt[i]))) i++;
    const conv = fmt[i++];
    const spec = fmt.slice(specStart, i - 1);
    if (conv === undefined) throw new LuaError("invalid conversion '%' to 'format'");
    arg++;
    if (arg > args.length) argError(arg, "format", "no value");
    const value = args[arg - 1] ?? null;

    switch (conv) {
      case "c": {
        validateSpec(spec, "-", false);
        const n = Number(I.toInteger(value));
        out += String.fromCharCode(n & 0xff);
        break;
      }
      case "d":
      case "i": {
        validateSpec(spec, "-+0 ", true);
        const n = I.toInteger(value);
        out += applyIntSpec(spec, n.toString(), n < 0 || n < 0n);
        break;
      }
      case "u": {
        validateSpec(spec, "-0", true);
        const n = BigInt.asUintN(64, toBigIntChecked(value, I));
        out += applyIntSpec(spec, n.toString(), false);
        break;
      }
      case "o":
      case "x":
      case "X": {
        validateSpec(spec, "-#0", true);
        const n = toBigIntChecked(value, I);
        let text = n.toString(conv === "o" ? 8 : 16);
        if (conv === "X") text = text.toUpperCase();
        if (spec.includes("#")) {
          if (conv === "o") text = "0" + text;
          else text = (conv === "X" ? "0X" : "0x") + text;
        }
        out += applyIntSpec(spec.replace("#", ""), text, false);
        break;
      }
      case "e":
      case "E":
      case "f":
      case "g":
      case "G": {
        validateSpec(spec, "-+#0 ", true);
        out += applyFloatSpec(spec, conv, I.toNum(value));
        break;
      }
      case "a":
      case "A": {
        validateSpec(spec, "-+#0 ", true);
        out += applyFloatSpec(spec, conv, I.toNum(value));
        break;
      }
      case "q": {
        if (spec !== "") throw new LuaError("specifier '%q' cannot have modifiers");
        out += quoteValue(value, I);
        break;
      }
      case "s": {
        validateSpec(spec, "-", true);
        let text = I.toStr(value);
        if (spec !== "") text = applyStrSpec(spec, text);
        out += text;
        break;
      }
      default:
        throw new LuaError(`invalid conversion '%${spec}${conv}' to 'format'`);
    }
  }
  return out;
}

function toBigIntChecked(v          , I         )         {
  const n = I.toInteger(v);
  return typeof n === "bigint" ? n : BigInt(n);
}

function quoteValue(v          , I         )         {
  if (typeof v === "string") return quoteString(v);
  if (typeof v === "number" || typeof v === "bigint") return quoteNumber(v);
  if (v === null) return "nil";
  if (typeof v === "boolean") return v ? "true" : "false";
  return I.toStr(v);
}

function validateSpec(spec        , allowed        , precision         ) {
  let i = 0;
  while (i < spec.length && FLAGS.includes(spec[i])) {
    if (!allowed.includes(spec[i])) {
      throw new LuaError(`invalid conversion specification: '%${spec}'`);
    }
    i++;
  }
  while (i < spec.length && /[0-9]/.test(spec[i])) i++;
  if (i < spec.length && spec[i] === ".") {
    if (!precision) throw new LuaError(`invalid conversion specification: '%${spec}'`);
    i++;
    while (i < spec.length && /[0-9]/.test(spec[i])) i++;
  }
  if (i !== spec.length) throw new LuaError(`invalid conversion specification: '%${spec}'`);
}

function parseSpec(spec        )       {
  const s       = { left: false, plus: false, space: false, zero: false, width: 0, prec: null };
  let i = 0;
  while (i < spec.length && FLAGS.includes(spec[i])) {
    if (spec[i] === "-") s.left = true;
    else if (spec[i] === "+") s.plus = true;
    else if (spec[i] === " ") s.space = true;
    else if (spec[i] === "0") s.zero = true;
    i++;
  }
  let w = "";
  while (i < spec.length && /[0-9]/.test(spec[i])) w += spec[i++];
  if (w) s.width = parseInt(w, 10);
  if (i < spec.length && spec[i] === ".") {
    i++;
    let p = "";
    while (i < spec.length && /[0-9]/.test(spec[i])) p += spec[i++];
    s.prec = p ? parseInt(p, 10) : 0;
  }
  return s;
}

function pad(body        , s      , numericZero         )         {
  if (body.length >= s.width) return body;
  const padLen = s.width - body.length;
  if (s.left) return body + " ".repeat(padLen);
  if (s.zero && numericZero) {
    const sign = body[0] === "-" || body[0] === "+" || body[0] === " " ? body[0] : "";
    const rest = sign ? body.slice(1) : body;
    return sign + "0".repeat(padLen) + rest;
  }
  return " ".repeat(padLen) + body;
}

function applyIntSpec(spec        , digits        , negative         )         {
  const s = parseSpec(spec);
  let body = digits;
  if (negative) body = "-" + body;
  else if (s.plus) body = "+" + body;
  else if (s.space) body = " " + body;
  return pad(body, s, true);
}

function applyStrSpec(spec        , text        )         {
  const s = parseSpec(spec);
  let body = text;
  if (s.prec !== null) body = body.slice(0, s.prec);
  return pad(body, s, false);
}

function applyFloatSpec(spec        , conv        , x        )         {
  const s = parseSpec(spec);
  const prec = s.prec;
  let digits        ;
  let expo = "";
  switch (conv) {
    case "f":
      digits = scaleRound(x, prec ?? 6);
      break;
    case "e":
    case "E": {
      const p = prec ?? 6;
      const text = x.toExponential(p);
      const at = text.indexOf("e");
      digits = text.slice(0, at);
      const raw = text.slice(at + 1);
      const e = parseInt(raw, 10);
      expo = "e" + (e < 0 ? "-" : "+") + String(Math.abs(e)).padStart(2, "0");
      break;
    }
    case "g":
    case "G": {
      const p = prec === 0 ? 1 : prec ?? 6;
      const g = fmtG(x, p);
      const at = g.indexOf("e");
      if (at >= 0) {
        digits = g.slice(0, at);
        expo = "e" + g.slice(at + 1);
      } else {
        digits = g;
      }
      break;
    }
    case "a":
    case "A":
      return hexFloatText(s, x, conv === "A");
  }
  let sign = "";
  if (digits.startsWith("-")) {
    sign = "-";
    digits = digits.slice(1);
  } else if (s.plus) sign = "+";
  else if (s.space) sign = " ";
  if (conv === "E" || conv === "G") expo = expo.toUpperCase();
  const body = sign + digits + expo;
  return pad(body, s, true);
}

function hexFloatText(s      , x        , upper         )         {
  const sign = x < 0 || Object.is(x, -0) ? "-" : s.plus ? "+" : s.space ? " " : "";
  const ax = Math.abs(x);
  let text        ;
  if (ax === 0) text = "0x0p+0";
  else {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setFloat64(0, ax);
    const bits = buf.getBigUint64(0);
    const expoBits = Number((bits >> 52n) & 0x7ffn);
    const mant = bits & ((1n << 52n) - 1n);
    const e = expoBits - 1023;
    text = `0x1.${mant.toString(16).padStart(13, "0").replace(/0+$/, "")}p${e >= 0 ? "+" : ""}${e}`;
    if (text.includes(".")) text = text.replace(/\.p/, "p");
  }
  if (s.prec !== null && !text.includes("x0p")) {
    const [mant, exp] = text.slice(2).split("p");
    const [int, frac = ""] = mant.split(".");
    text = "0x" + int + (s.prec > 0 ? "." + frac.padEnd(s.prec, "0").slice(0, s.prec) : "") + "p" + exp;
  }
  if (upper) text = text.toUpperCase();
  return pad(sign + text, s, true);
}

// ------------------------------------------------------------ pack / unpack

function packSizeTest(fmt        )         {
  let size = 0;
  let i = 0;
  while (i < fmt.length) {
    const c = fmt[i];
    if (c === " ") {
      i++;
      continue;
    }
    if ("bBhHlLjJTiIfdn".includes(c)) {
      size += ({ b: 1, B: 1, h: 2, H: 2, l: 8, L: 8, j: 8, J: 8, T: 8, i: 4, I: 4, f: 4, d: 8, n: 8 }                          )[c];
      i++;
      continue;
    }
    throw new LuaError(`invalid format option '${c}'`);
  }
  return size;
}

function packBytes(fmt        , values            , I         , fn        )                    {
  let out = "";
  let argi = 0;
  let i = 0;
  const littleEndian = (() => {
    const b = new Uint8Array(new Uint16Array([1]).buffer);
    return b[0] === 1;
  })();
  let big = !littleEndian;
  const sizes                         = { b: 1, B: 1, h: 2, H: 2, l: 8, L: 8, j: 8, J: 8, T: 8, i: 4, I: 4, f: 4, d: 8, n: 8 };
  while (i < fmt.length) {
    const c = fmt[i++];
    if (c === " ") continue;
    if (c === "<") { big = false; continue; }
    if (c === ">") { big = true; continue; }
    if (c === "=") { big = !littleEndian; continue; }
    if (c === "!") {
      while (i < fmt.length && /[0-9]/.test(fmt[i])) i++;
      continue;
    }
    if (c === "x") { out += "\u0000"; continue; }
    if (c === "c" || c === "z" || c === "s") {
      const n = Number(checkInteger(values, ++argi, fn, I));
      const text = checkString(values, ++argi, fn, I);
      if (c === "c") {
        if (text.length > n) argError(argi, fn, "string longer than given size");
        out += text + "\u0000".repeat(n - text.length);
      } else {
        if (c === "s" && text.length + 8 > n) argError(argi, fn, "string longer than given size");
        out += text;
        if (c === "s") out += uintToBytes(text.length, big, 8);
        else out += "\u0000";
      }
      continue;
    }
    const size = sizes[c];
    if (size === undefined) throw new LuaError(`invalid format option '${c}'`);
    const v = values[++argi] ?? null;
    if (c === "f") {
      const buf = new DataView(new ArrayBuffer(4));
      buf.setFloat32(0, I.toNum(v), big);
      out += bytesOf(buf);
      continue;
    }
    if (c === "d" || c === "n") {
      const buf = new DataView(new ArrayBuffer(8));
      buf.setFloat64(0, I.toNum(v), big);
      out += bytesOf(buf);
      continue;
    }
    let n = toBigIntChecked(v, I);
    if (c === "b" || c === "h" || c === "l" || c === "j" || c === "i") {
      // Con signo: se trunca al tamaño.
      const bits = BigInt(size * 8);
      n = BigInt.asIntN(Number(bits), n);
    } else if (c === "B" || c === "H" || c === "L" || c === "J" || c === "I") {
      n = BigInt.asUintN(64, n);
    }
    out += uintToBytes(n, big, size);
  }
  return [out, false];
}

function uintToBytes(n        , big         , size        )         {
  const buf = new Uint8Array(size);
  let v = BigInt.asUintN(size * 8, n);
  for (let k = 0; k < size; k++) {
    const byte = Number(v & 0xffn);
    buf[big ? size - 1 - k : k] = byte;
    v >>= 8n;
  }
  return String.fromCharCode(...buf);
}

function bytesOf(buf          )         {
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  return String.fromCharCode(...bytes);
}

function unpackBytes(fmt        , data        , pos        , I         )             {
  const out             = [];
  let at = pos - 1;
  let i = 0;
  const littleEndian = (() => {
    const b = new Uint8Array(new Uint16Array([1]).buffer);
    return b[0] === 1;
  })();
  let big = !littleEndian;
  const sizes                         = { b: 1, B: 1, h: 2, H: 2, l: 8, L: 8, j: 8, J: 8, T: 8, i: 4, I: 4, f: 4, d: 8, n: 8 };
  while (i < fmt.length) {
    const c = fmt[i++];
    if (c === " ") continue;
    if (c === "<") { big = false; continue; }
    if (c === ">") { big = true; continue; }
    if (c === "=") { big = !littleEndian; continue; }
    if (c === "!") {
      while (i < fmt.length && /[0-9]/.test(fmt[i])) i++;
      continue;
    }
    if (c === "x") { at++; continue; }
    if (c === "z") {
      let end = at;
      while (end < data.length && data[end] !== "\u0000") end++;
      out.push(data.slice(at, end));
      at = end + 1;
      continue;
    }
    if (c === "s") {
      const len = Number(readUint(data, at, big, 8));
      at += 8;
      out.push(data.slice(at, at + len));
      at += len;
      continue;
    }
    const size = sizes[c];
    if (size === undefined) throw new LuaError(`invalid format option '${c}'`);
    if (at + size > data.length) throw new LuaError("data string too short");
    if (c === "f") {
      out.push(readFloat(data, at, big, 4));
      at += 4;
      continue;
    }
    if (c === "d" || c === "n") {
      out.push(readFloat(data, at, big, 8));
      at += 8;
      continue;
    }
    const signed = "bhlji".includes(c);
    out.push(intVal(readUint(data, at, big, size, signed)));
    at += size;
  }
  out.push(BigInt(at + 1));
  return out;
}

function readUint(data        , at        , big         , size        , signed = false)         {
  let v = 0n;
  for (let k = 0; k < size; k++) {
    const byte = data.charCodeAt(big ? at + k : at + size - 1 - k) & 0xff;
    v = (v << 8n) | BigInt(byte);
  }
  if (signed) return BigInt.asIntN(size * 8, v);
  return v;
}

function readFloat(data        , at        , big         , size        )         {
  const bytes = new Uint8Array(size);
  for (let k = 0; k < size; k++) bytes[k] = data.charCodeAt(at + k) & 0xff;
  const buf = new DataView(bytes.buffer);
  return size === 4 ? buf.getFloat32(0, big) : buf.getFloat64(0, big);
}

return {
  installString,
  formatString,
  packBytes,
  strToNum,
};
})();

/* ---------- rt/luaTable.js ---------- */
const mod_rt_luaTable = (function () {
/**
 * Biblioteca `table` de Lua 5.4.
 */

const { LuaError } = mod_rt_lexer;

const { isTable, intVal } = mod_rt_luaValues;
const { strToNum } = mod_rt_luaNum;
const { argError, checkInteger, checkTable, optInteger } = mod_rt_luaAux;

function installTable(I         )           {
  const t = I.newTable();
  const put = (name        , fn                                  ) => I.setNative(t, name, fn);

  put("insert", (args) => {
    const tbl = checkTable(args, 1, "insert", I);
    const n = tbl.len();
    if (args.length === 2) {
      tbl.rawset(n + 1, args[1] ?? null);
      return [];
    }
    const pos = Number(checkInteger(args, 2, "insert", I));
    if (pos < 1 || pos > n + 1) argError(2, "insert", "position out of bounds");
    for (let i = n + 1; i > pos; i--) {
      tbl.rawset(i, tbl.rawget(i - 1));
    }
    tbl.rawset(pos, args[2] ?? null);
    return [];
  });

  put("remove", (args) => {
    const tbl = checkTable(args, 1, "remove", I);
    const n = tbl.len();
    const pos = Number(optInteger(args, 2, "remove", I, n));
    if (n === 0 && (args.length < 2 || args[1] === null)) return [null];
    if (n + 1 === pos) {
      const v = tbl.rawget(n);
      tbl.rawset(n, null);
      return [v];
    }
    if (n > 0 && (pos < 1 || pos > n + 1)) argError(2, "remove", "position out of bounds");
    const removed = tbl.rawget(pos);
    for (let i = pos; i < n; i++) {
      tbl.rawset(i, tbl.rawget(i + 1));
    }
    tbl.rawset(n, null);
    return [removed];
  });

  put("concat", (args) => {
    const tbl = checkTable(args, 1, "concat", I);
    const sep = args.length >= 2 && args[1] !== null ? I.toStr(args[1]) : "";
    const i = Number(optInteger(args, 3, "concat", I, 1));
    const j = Number(optInteger(args, 4, "concat", I, tbl.len()));
    const parts           = [];
    for (let k = i; k <= j; k++) {
      const v = tbl.rawget(k);
      if (typeof v === "string") parts.push(v);
      else if (typeof v === "number" || typeof v === "bigint") parts.push(I.toStr(v));
      else throw new LuaError(`invalid value (at index ${k}) in table for 'concat'`);
    }
    return [parts.join(sep)];
  });

  put("unpack", (args) => {
    const tbl = checkTable(args, 1, "unpack", I);
    const i = Number(optInteger(args, 2, "unpack", I, 1));
    const j = Number(optInteger(args, 3, "unpack", I, tbl.len()));
    const out             = [];
    if (j - i >= 1_000_000) throw new LuaError("too many results to unpack");
    for (let k = i; k <= j; k++) out.push(tbl.rawget(k));
    return out;
  });

  put("pack", (args) => {
    const t = I.newTable();
    for (let i = 0; i < args.length; i++) t.rawset(i + 1, args[i]);
    t.rawset("n", intVal(BigInt(args.length)));
    return [t];
  });

  put("sort", (args) => {
    const tbl = checkTable(args, 1, "sort", I);
    const comp = args.length >= 2 ? args[1] ?? null : null;
    if (comp !== null && typeof comp !== "object") argError(2, "sort", "function expected");
    const n = tbl.len();
    const items = new Array          (n);
    for (let i = 0; i < n; i++) items[i] = tbl.rawget(i + 1);

    const less = (a          , b          )          => {
      if (comp !== null) return I.truthy(I.callValue(comp, [a, b])[0] ?? null);
      return I.lt(a, b);
    };
    items.sort((a, b) => (less(a, b) ? -1 : less(b, a) ? 1 : 0));
    for (let i = 0; i < n; i++) tbl.rawset(i + 1, items[i]);
    return [];
  });

  put("move", (args) => {
    const a1 = checkTable(args, 1, "move", I);
    const f = Number(checkInteger(args, 2, "move", I));
    const e = Number(checkInteger(args, 3, "move", I));
    const tpos = Number(checkInteger(args, 4, "move", I));
    const a2 = args.length >= 5 && args[4] !== null ? checkTable(args, 5, "move", I) : a1;
    if (e >= f) {
      if (tpos > f && tpos <= e && a1 === a2) {
        for (let i = e - f; i >= 0; i--) a2.rawset(tpos + i, a1.rawget(f + i));
      } else {
        for (let i = 0; i <= e - f; i++) a2.rawset(tpos + i, a1.rawget(f + i));
      }
    }
    return [a2];
  });

  return t;
}

/** Convierte un entero de Lua a `number` sin sorpresas. */
function asIndex(v          , I         )         {
  const n = I.toInteger(v);
  return Number(n);
}

return {
  installTable,
  asIndex,
  strToNum,
};
})();

/* ---------- rt/luaExit.js ---------- */
const mod_rt_luaExit = (function () {
/** Señal de `os.exit`: no es un error de Lua y `pcall` no la atrapa. */
class LuaExit extends Error {
  code        ;
  close         ;
  constructor(code = 0, close = false) {
    super(`exit(${code})`);
    this.code = code;
    this.close = close;
  }
}

return {
  LuaExit,
};
})();

/* ---------- rt/luaLibs.js ---------- */
const mod_rt_luaLibs = (function () {
/**
 * Bibliotecas `math`, `os`, `io`, `utf8`, `coroutine` y `debug`.
 */

const { LuaError, toBytes, fromBytes, luaCCallError } = mod_rt_lexer;

const { LuaThread, MAX_INT, MIN_INT, intVal, isFunction, isInteger, isTable, isThread, toBig } = mod_rt_luaValues;
const { numToStr, strToNum, fmtG } = mod_rt_luaNum;
const { LuaExit } = mod_rt_luaExit;
const { argError, checkAny, checkFunction, checkInteger, checkNumber, checkString, checkTable, optInteger, typeArgError } = mod_rt_luaAux;

// ------------------------------------------------------------------ math

function installMath(I         )           {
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

function installOS(I         )           {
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

function installIO(I         )           {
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

function installUtf8(I         )           {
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

function installCoroutine(I         )           {
  const co = I.newTable();
  const put = (name        , fn                                                                                  ) => {
    I.setNative(co, name, fn);
  };

  put("create", (args) => {
    const fn = checkFunction(args, 1, "coroutine.create", I);
    const thread = new LuaThread(++I.tableSeq, fn, I.current);
    return [thread];
  });

  put("resume", function* (args) {
    const thread = args[0];
    if (!isThread(thread)) typeArgError(1, "coroutine.resume", "thread", thread, I);
    return yield* resumeThread(I, thread, args.slice(1));
  });

  put("yield", function* (args) {
    if (I.current === I.mainThread) {
      // El binario lanza este sin posicion (lo raisea la propia C de
      // `coroutine.yield`), asi que se marca como ya compuesto para que ni
      // `atError` ni `guarded` le anadan la linea del llamador.
      throw luaCCallError("attempt to yield from outside a coroutine");
    }
    const incoming = yield args;
    return incoming;
  });

  put("status", (args) => {
    const thread = args[0];
    if (!isThread(thread)) typeArgError(1, "coroutine.status", "thread", thread, I);
    if (thread === I.current) return ["running"];
    if (thread.status === "dead") return ["dead"];
    if (thread.status === "suspended") return ["suspended"];
    return ["normal"];
  });

  put("running", () => [I.current, I.current === I.mainThread]);

  // `coroutine.isyieldable([co])`: sin argumento, el hilo en curso; con él, si
  // ESE hilo podría ceder. Comprobado contra el binario: un hilo muerto, uno
  // suspendido y uno recién creado son todos cedentes; el principal no.
  put("isyieldable", (args) => {
    if (args.length === 0) return [I.current !== I.mainThread];
    const thread = args[0];
    if (!isThread(thread)) typeArgError(1, "coroutine.isyieldable", "thread", thread, I);
    return [thread !== I.mainThread];
  });

  put("wrap", (args) => {
    const fn = checkFunction(args, 1, "coroutine.wrap", I);
    const thread = new LuaThread(++I.tableSeq, fn, I.current);
    const wrapped           = {
      kind: "native",
      name: "coroutine.wrap",
      native: function* (inner            ) {
        const res = yield* resumeThread(I, thread, inner);
        if (res[0] === false) {
          // `luaB_auxwrap` propaga el error CON el valor original (una tabla si
          // el cuerpo hizo `error({t=1})`) y sin tocar la posición que ya
          // traía: la que añade es la del llamador, y eso lo hace `atError`.
          const valor = res[1] ?? null;
          const err = new LuaError(I.toStr(valor));
          err.value = valor;
          err.atPosition = true;
          throw err;
        }
        return res.slice(1);
      },
    };
    return [wrapped];
  });

  // `coroutine.close` de 5.4: se puede cerrar un hilo muerto o suspendido; con
  // uno en curso o normal da `cannot close a %s coroutine`. Cerrar un hilo
  // suspendido corre sus `__close` pendientes (con nil como error en vuelo) y
  // devuelve `false + mensaje` si alguno falla. Con un cuerpo traducido eso es
  // `gen.return()`, que entra en los `finally` que dejó abiertos.
  put("close", (args) => {
    const thread = args[0];
    if (!isThread(thread)) typeArgError(1, "coroutine.close", "thread", thread, I);
    if (thread === I.current) throw new LuaError("cannot close a running coroutine");
    if (thread.status === "running") throw new LuaError("cannot close a normal coroutine");
    const gen = thread.gen;
    thread.gen = null;
    thread.status = "dead";
    if (gen === null) return [true];
    const linea = I.currentLine;
    try {
      const r = gen.return(null);
      if (!r.done) {
        // Un `__close` que cede mientras se cierra: `luaD_callnoyield` lo
        // prohíbe, y ese es el error que da el binario.
        return [false, "attempt to yield across a C-call boundary"];
      }
      return [true];
    } catch (err) {
      return [false, I.errorValue(err)];
    } finally {
      I.currentLine = linea;
    }
  });

  return co;
}

function* resumeThread(I         , thread           , args            )                                                {
  if (thread.status === "dead") return [false, "cannot resume dead coroutine"];
  if (thread.status === "running" || thread.status === "normal") {
    return [false, "cannot resume non-suspended coroutine"];
  }
  const previous = I.current;
  // La línea y el presupuesto de reloj son del hilo que reanuda: el cuerpo de
  // la corutina mueve `currentLine` a su antojo y al volver hay que
  // recuperarla, si no los errores del llamador salen con otra línea.
  const linea = I.currentLine;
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
    I.currentLine = linea;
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

function installDebug(I         )           {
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

return {
  installMath,
  installOS,
  installIO,
  installUtf8,
  installCoroutine,
  installDebug,
  civilFromDays,
  fmtG,
};
})();

/* ---------- rt/stdlib.js ---------- */
const mod_rt_stdlib = (function () {
/**
 * Funciones base de Lua 5.4 y el instalador de toda la librería estándar.
 */

const { LuaError, fromBytes, toBytes } = mod_rt_lexer;

const { Scope, LuaThread, isFunction, isInteger, isTable, intVal } = mod_rt_luaValues;
const { numToStr, strToNum } = mod_rt_luaNum;
const { numEq } = mod_rt_luaOps;
const { argError, checkAny, checkFunction, checkInteger, checkNumber, checkString, checkTable, optInteger, optTable, typeArgError } = mod_rt_luaAux;
const { installString } = mod_rt_luaString;
const { installTable } = mod_rt_luaTable;
const { installMath, installOS, installIO, installUtf8, installCoroutine, installDebug } = mod_rt_luaLibs;
const { LuaExit } = mod_rt_luaExit;

function installStdlib(I         ) {
  installBase(I);
  const string = installString(I);
  const table = installTable(I);
  const math = installMath(I);
  const os = installOS(I);
  const io = installIO(I);
  const utf8 = installUtf8(I);
  const coroutine = installCoroutine(I);
  const debug = installDebug(I);
  const pkg = installPackage(I, { string, table, math, os, io, utf8, coroutine, debug });

  I.globals.rawset("string", string);
  I.globals.rawset("table", table);
  I.globals.rawset("math", math);
  I.globals.rawset("os", os);
  I.globals.rawset("io", io);
  I.globals.rawset("utf8", utf8);
  I.globals.rawset("coroutine", coroutine);
  I.globals.rawset("debug", debug);
  I.globals.rawset("package", pkg);
}

function installBase(I         ) {
  const g = I.globals;
  const put = (name        , fn                                                                                  ) => {
    I.setNative(g, name, fn);
  };

  g.rawset("_G", g);
  g.rawset("_VERSION", "Lua 5.4");

  put("print", (args) => {
    const parts = args.map((a) => I.toStr(a));
    I.out.push(parts.join("\t") + "\n");
    return [];
  });

  put("type", (args) => [I.typeName(checkAny(args, 1, "type"))]);

  put("tostring", (args) => {
    const v = checkAny(args, 1, "tostring");
    return [I.toStr(v)];
  });

  put("tonumber", (args) => {
    const v = args[0] ?? null;
    if (args.length >= 2 && args[1] !== null) {
      const base = Number(checkInteger(args, 2, "tonumber", I));
      if (base < 2 || base > 36) argError(2, "tonumber", "base out of range");
      // Con base, el primer argumento tiene que ser cadena (Lua lo exige) y
      // admite signo y huecos alrededor: `tonumber("  -1010 ", 2)` es -10.
      if (typeof v !== "string") typeArgError(1, "tonumber", "string", v, I);
      const text = v.trim().toLowerCase();
      const m = /^([-+]?)([0-9a-z]+)$/.exec(text);
      if (m === null) return [null];
      let n = 0n;
      const b = BigInt(base);
      for (const ch of m[2]) {
        const d = parseInt(ch, 36);
        if (d >= base) return [null];
        n = n * b + BigInt(d);
      }
      if (m[1] === "-") n = -n;
      return [intVal(BigInt.asIntN(64, n))];
    }
    if (typeof v === "number" || typeof v === "bigint") return [v];
    // Sin base, `tonumber` no falla nunca: lo que no es número da nil, igual
    // que en Lua, incluidos nil, booleanos, tablas y funciones.
    if (typeof v === "string") return [strToNum(v)];
    return [null];
  });

  put("error", (args) => {
    const v = args[0] ?? null;
    const level = args.length >= 2 && args[1] !== null ? Number(checkInteger(args, 2, "error", I)) : 1;
    if (typeof v === "string") {
      // Como `luaG_errormsg`: la cadena misma lleva la posición delante.
      const text = level > 0 ? I.errorPrefix() + v : v;
      const err = new LuaError(text);
      err.value = text;
      err.atPosition = true;
      throw err;
    }
    const err = new LuaError(I.toStr(v));
    err.value = v;
    err.atPosition = true;
    throw err;
  });

  put("assert", (args) => {
    const v = args[0] ?? null;
    if (I.truthy(v)) return args;
    const raw = args.length >= 2 ? args[1] : "assertion failed!";
    const text = typeof raw === "string" ? I.errorPrefix() + raw : I.toStr(raw);
    const err = new LuaError(text);
    err.value = typeof raw === "string" ? text : raw;
    err.atPosition = true;
    throw err;
  });

  put("pcall", function* (args) {
    const fn = args[0] ?? null;
    try {
      const values = yield* I.apply(fn, args.slice(1));
      return [true, ...values];
    } catch (err) {
      if (err instanceof LuaExit) throw err;
      return [false, I.errorValue(err)];
    }
  });

  put("xpcall", function* (args) {
    const fn = args[0] ?? null;
    const handler = args[1] ?? null;
    try {
      const values = yield* I.apply(fn, args.slice(2));
      return [true, ...values];
    } catch (err) {
      if (err instanceof LuaExit) throw err;
      let original            ;
      try {
        original = yield* I.apply(handler, [I.errorValue(err)]);
      } catch {
        return [false, "error in error handling"];
      }
      return [false, original[0] ?? null];
    }
  });

  put("select", (args) => {
    const n = args[0] ?? null;
    if (n === "#") return [intVal(BigInt(args.length - 1))];
    const idx = Number(checkInteger(args, 1, "select", I));
    if (idx === 0 || idx < -args.length) argError(1, "select", "index out of range");
    const from = idx > 0 ? idx : args.length + idx;
    return args.slice(from);
  });

  put("next", (args) => {
    const t = checkTable(args, 1, "next", I);
    const key = args[1] ?? null;
    const entry = t.next(key);
    if (entry === null) return [null];
    return [entry[0], entry[1]];
  });

  put("pairs", (args) => {
    const t = checkTable(args, 1, "pairs", I);
    const mm = I.metaOf(t, "__pairs");
    if (mm !== null) {
      const r = I.callValue(mm, [t]);
      return [r[0] ?? null, r[1] ?? null, r[2] ?? null];
    }
    return [g.rawget("next"), t, null];
  });

  put("ipairs", (args) => {
    const t = checkAny(args, 1, "ipairs");
    const iterator           = {
      kind: "native",
      name: "ipairsaux",
      native: function* (a            ) {
        const tbl = a[0] ?? null;
        const i = (a[1] === null || a[1] === undefined ? 0n : I.toInteger(a[1])) + 1n;
        const v = I.index(tbl, i);
        return v === null ? [null] : [i, v];
      },
    };
    return [iterator, t, 0];
  });

  put("rawget", (args) => {
    const t = checkTable(args, 1, "rawget", I);
    return [t.rawget(args[1] ?? null)];
  });

  put("rawset", (args) => {
    const t = checkTable(args, 1, "rawset", I);
    t.rawset(args[1] ?? null, args[2] ?? null);
    return [t];
  });

  put("rawlen", (args) => {
    const v = args[0] ?? null;
    if (typeof v === "string") return [intVal(BigInt(v.length))];
    if (isTable(v)) return [intVal(BigInt(v.len()))];
    return typeArgError(1, "rawlen", "table or string", v, I);
  });

  put("rawequal", (args) => {
    const a = args[0] ?? null;
    const b = args[1] ?? null;
    if (a === b) return [true];
    if ((typeof a === "number" || typeof a === "bigint") &&
        (typeof b === "number" || typeof b === "bigint")) {
      return [numEq(a, b)];
    }
    return [false];
  });

  put("setmetatable", (args) => {
    const t = checkTable(args, 1, "setmetatable", I);
    const meta = args[1] ?? null;
    if (meta !== null && !isTable(meta)) typeArgError(2, "setmetatable", "nil or table", meta, I);
    if (t.meta !== null && t.meta.rawget("__metatable") !== null) {
      throw new LuaError("cannot change a protected metatable");
    }
    t.meta = meta                   ;
    return [t];
  });

  put("getmetatable", (args) => {
    const meta = I.getMetatable(args[0] ?? null);
    if (meta === null) return [null];
    const protectedMeta = meta.rawget("__metatable");
    return [protectedMeta !== null ? protectedMeta : meta];
  });

  put("collectgarbage", (args) => {
    const what = args.length >= 1 && args[0] !== null ? checkString(args, 1, "collectgarbage", I) : "collect";
    switch (what) {
      case "collect": return [0];
      case "stop": return [0];
      case "restart": return [0];
      case "count": return [0];
      case "step": return [true];
      case "isrunning": return [true];
      case "incremental": return ["generational"];
      case "generational": return ["generational"];
      default: argError(1, "collectgarbage", "invalid option");
    }
  });

  put("warn", (args) => {
    const parts           = [];
    for (let i = 0; i < args.length; i++) parts.push(checkString(args, i + 1, "warn", I));
    I.warnings.push(parts.join(""));
    return [];
  });

  // ------------------------------------------------------------ load/dofile

  const loadString = (source        , chunkName        )                                                   => {
    try {
      return { fn: I.compile(source, chunkName), error: null };
    } catch (err) {
      return { fn: null, error: err instanceof Error ? err.message : String(err) };
    }
  };

  put("load", function* (args) {
    const chunk = args[0] ?? null;
    const nameArg = args.length >= 2 && args[1] !== null ? checkString(args, 2, "load", I) : null;
    const mode = args.length >= 3 && args[2] !== null ? checkString(args, 3, "load", I) : "bt";
    if (mode !== "t" && mode !== "bt" && mode !== "b") {
      argError(3, "load", "invalid mode");
    }
    if (mode.startsWith("b") && mode === "b") {
      return [null, "binary chunks are not supported"];
    }
    let source                = null;
    let chunkName = nameArg ?? "=(load)";
    if (typeof chunk === "string") {
      source = chunk;
    } else if (typeof chunk === "function") {
      const parts           = [];
      for (;;) {
        const piece = yield* I.apply(chunk, []);
        const v = piece[0] ?? null;
        if (v === null) break;
        if (typeof v !== "string") return [null, "reader function must return a string"];
        parts.push(v);
      }
      source = parts.join("");
      chunkName = nameArg ?? "=(load)";
    } else {
      typeArgError(1, "load", "function or string", chunk, I);
    }
    const { fn, error } = loadString(source, chunkName);
    if (fn === null) return [null, error ?? "syntax error"];
    return [fn];
  });

  put("loadfile", (args) => {
    const file = args.length >= 1 && args[0] !== null ? checkString(args, 1, "loadfile", I) : null;
    if (file === null) return [null, "cannot read stdin"];
    const source = I.loader ? I.loader(file) : null;
    if (source === null) return [null, `cannot open ${file}`];
    const { fn, error } = loadString(source, "@" + file);
    if (fn === null) return [null, error ?? "syntax error"];
    return [fn];
  });

  put("dofile", function* (args) {
    const file = args.length >= 1 && args[0] !== null ? checkString(args, 1, "dofile", I) : null;
    if (file === null) return [null, "cannot read stdin"];
    const source = I.loader ? I.loader(file) : null;
    if (source === null) {
      throw new LuaError(`cannot open ${file}`);
    }
    const fn = I.compile(source, "@" + file);
    return yield* I.apply(fn, []);
  });

  put("require", function* (args) {
    const name = checkString(args, 1, "require", I);
    if (I.packageLoaded === null) I.packageLoaded = I.newTable();
    const cached = I.packageLoaded.rawget(name);
    if (cached !== null && cached !== undefined) return [cached];

    const pkg = I.globals.rawget("package")                   ;
    const searchers = pkg ? pkg.rawget("searchers")                    : null;
    const errors           = [];
    if (searchers !== null) {
      const n = searchers.len();
      for (let i = 1; i <= n; i++) {
        const searcher = searchers.rawget(i);
        const res = yield* I.apply(searcher, [name]);
        const loaderFn = res[0] ?? null;
        if (isFunction(loaderFn)) {
          const extra = res[1] ?? null;
          const value = (yield* I.apply(loaderFn, [name, extra]))[0] ?? true;
          const stored = value === null ? true : value;
          I.packageLoaded.rawset(name, stored);
          return [stored, extra];
        }
        if (typeof loaderFn === "string") errors.push(loaderFn);
      }
    }
    throw new LuaError(`module '${name}' not found:` + errors.map((e) => "\n\t" + e).join(""));
  });

  if (I.loader === null) {
    // Sin cargador de archivos, `dofile` da un error legible.
  }
}

function installPackage(I         , libs                          )           {
  const pkg = I.newTable();
  pkg.rawset("config", "/\n;\n?\n!\n-\n");
  pkg.rawset("path", "./?.lua;./?/init.lua");
  pkg.rawset("cpath", "");
  pkg.rawset("loaded", I.newTable());

  const preload           = I.newTable();
  pkg.rawset("preload", preload);

  const searchers = I.newTable();
  // 1: preload
  I.setNative(searchers, "1", (args) => {
    const name = args[0] ?? null;
    const loader = preload.rawget(name            );
    if (loader === null) return [`\n\tno field package.preload['${I.toStr(name)}']`];
    return [loader, null];
  });
  // 2: archivos Lua del paquete cargador
  I.setNative(searchers, "2", (args) => {
    const name = args[0] ?? null;
    if (typeof name !== "string") return [`\n\tinvalid module name`];
    const file = name.replace(/\./g, "/") + ".lua";
    if (I.loader === null) return [`\n\tno file '${file}'`];
    const source = I.loader(file);
    if (source === null) return [`\n\tno file '${file}'`];
    let fn                     = null;
    try {
      fn = I.compile(source, "@" + file);
    } catch (err) {
      throw err;
    }
    return [fn, file];
  });
  // 3 y 4: bibliotecas en C, no disponibles.
  I.setNative(searchers, "3", (args) => [`\n\tno C module '${I.toStr(args[0] ?? null)}'`]);
  I.setNative(searchers, "4", (args) => [`\n\tno C root module '${I.toStr(args[0] ?? null)}'`]);
  pkg.rawset("searchers", searchers);

  // `libs` ya están en los globales; `package.loaded` las refleja.
  const loaded = pkg.rawget("loaded")            ;
  for (const [name, value] of Object.entries(libs)) {
    loaded.rawset(name, value);
    if (I.packageLoaded !== null) I.packageLoaded.rawset(name, value);
  }
  I.packageLoaded = loaded;

  return pkg;
}

/** Convierte un `Buffer`/`Uint8Array` del host a cadena de bytes de Lua. */
function bytesToString(bytes            )         {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

return {
  installStdlib,
  bytesToString,
  fromBytes,
  toBytes,
  intVal,
};
})();

/* ---------- rt/luaHost.js ---------- */
const mod_rt_luaHost = (function () {
/**
 * Mundo de valores de Lua 5.4: tablas, metatablas, operadores, llamadas y la
 * librería estándar. Es todo lo que necesita un programa Lua *ya traducido* a
 * JavaScript: las sentencias y los bucles los escribe el traductor
 * (`emit.ts`) como JS de verdad, y aquí vive sólo la semántica de los valores.
 *
 * `Interpreter` (interp.ts) extiende esta clase con el walk-AST, que es lo que
 * se usa en el servidor para ejecutar la página sin traducirla. El navegador
 * carga esta clase y no el walk-AST ni el analizador.
 *
 * Los enteros son `bigint`, los flotantes `number`, las cadenas son cadenas de
 * bytes (ver lexer.ts) y `nil` es `null`.
 */

const { LuaError, toBytes, luaCCallError } = mod_rt_lexer;
const { Scope, LuaTable, LuaThread, intVal, isFunction, isInteger, isTable, isThread, MAX_INT, MIN_INT } = mod_rt_luaValues;
const { ARITH_META, floatArith, intArith, isNum, numCompare, numEq, concatStr } = mod_rt_luaOps;
const { numToStr, strToNum, strToNumLoose } = mod_rt_luaNum;
const { installStdlib } = mod_rt_stdlib;

class LuaHost {
  globals          ;
  out           = [];
  warnings           = [];
  env                                     = {};
  /** Presupuesto de pasos (sentencias, llamadas y bucles). */
  maxSteps = 400_000_000;
  /**
   * Presupuesto de tiempo real POR EJECUCIÓN: un chunk en el servidor, o un
   * manejador de evento en la página. Un bucle sin fin debe dar un error
   * legible de Lua, no un corte de la plataforma ni una pestaña colgada.
   *
   * No puede medirse desde que se creó el host: en el navegador el host vive
   * lo que vive la página, y un límite acumulado cortaría los programas al
   * cabo de N segundos de estar abierta. Por eso `beginRun`.
   */
  maxMillis = 25_000;
  /** Pasos entre comprobaciones de reloj: `Date.now()` no es gratis. */
  timeStride = 8192;
          nextTimeCheck = 0;
  /** Momento en que se acaba el presupuesto de la ejecución en curso. */
  deadline = Infinity;
  steps = 0;
  tableSeq = 0;
  stringMeta                  = null;
  /** La tabla `string`, consultada al indexar una cadena. */
  stringMethods                  = null;
  mainThread           ;
  current           ;
  frames          = [];
  depth = 0;
  /**
   * Fondos de pila Lua. El techo no lo pone Lua sino la pila de JavaScript:
   * cada llamada cuesta varias pilas JS (el walk con generadores delega y
   * `callValue` de los metamétodos es llamada directa), y en Node se agota
   * sobre ~340. Con 300 queda margen y el desbordamiento se convierte en el
   * error `stack overflow` de Lua (ver `errorValue`). El código compilado a JS
   * no gasta pilas por nivel, así que recursa hondo sin tocar este techo.
   */
  maxDepth = 300;
  /** Cuántas pilas JS gasta una llamada Lua: sólo informativo. */
  jsStackProbe = 0;
  loader                                           = null;
  packageLoaded                  = null;
  /** Registro de la librería estándar (metatablas de tipos). */
  registry          ;
  clockStart = Date.now();
  /** Línea de la sentencia en curso, para los mensajes de error. */
  currentLine = 0;
  /** Nombre legible del chunk en curso. */
  currentSource = "?";
  /** Ámbito raíz: las globales viven en `globals`, no en el mapa del ámbito. */
  rootScope       ;

  constructor() {
    this.globals = this.newTable();
    this.mainThread = new LuaThread(++this.tableSeq, null);
    this.mainThread.status = "running";
    this.current = this.mainThread;
    this.registry = this.newTable();
    this.stringMeta = this.newTable();
    this.stringMeta.rawset("__index", this.newTable());
    this.rootScope = new Scope(null);
    this.rootScope.fallback = this.globals;
    installStdlib(this);
  }

  // -------------------------------------------------------------- básicos

  /**
   * Guarda de ejecución: pasos y tiempo real. Lo llama el walk-AST en cada
   * sentencia y llamada, y lo llama también el código generado (`H.tick()`).
   */
  tick() {
    if (++this.steps > this.maxSteps) {
      throw new LuaError("script ran too long (over the step budget)");
    }
    if (this.steps >= this.nextTimeCheck) {
      this.nextTimeCheck = this.steps + this.timeStride;
      if (Date.now() > this.deadline) {
        throw new LuaError("script ran too long (over the time budget)");
      }
    }
  }

  /**
   * Empieza una ejecución: un chunk en el servidor, un manejador de evento o
   * un temporizador en la página. Vuelve a armar la comprobación de reloj, que
   * va por bloques de `timeStride` pasos para no llamar a `Date.now()` en cada
   * sentencia.
   */
  beginRun(millis = this.maxMillis)       {
    this.deadline = Date.now() + millis;
    this.nextTimeCheck = this.steps;
  }

  newTable(arr             = [])           {
    const t = new LuaTable(++this.tableSeq);
    t.arr = arr;
    return t;
  }

  tableFrom(entries                          )           {
    const t = this.newTable();
    for (const [k, v] of Object.entries(entries)) t.rawset(k, v);
    return t;
  }

  truthy(v          )          {
    return !(v === null || v === false);
  }

  typeName(v          )         {
    if (v === null) return "nil";
    if (typeof v === "boolean") return "boolean";
    if (typeof v === "number" || typeof v === "bigint") return "number";
    if (typeof v === "string") return "string";
    if (isTable(v)) return "table";
    if (isThread(v)) return "thread";
    if (isFunction(v)) return "function";
    return "userdata";
  }

  toStr(v          )         {
    if (typeof v === "string") return v;
    if (isTable(v)) {
      const mm = this.metaOf(v, "__tostring");
      if (mm !== null) {
        const s = this.callValue(mm, [v])[0] ?? null;
        if (typeof s === "string") return s;
        if (typeof s === "number" || typeof s === "bigint") return numToStr(s);
        throw new LuaError("'__tostring' must return a string");
      }
      const name = this.metaOf(v, "__name");
      return `${typeof name === "string" ? name : "table"}: 0x${hexId(v.id)}`;
    }
    if (isThread(v)) return `thread: 0x${hexId(v.id)}`;
    if (isFunction(v)) return `function: 0x${hexId(v.id ?? 0)}`;
    if (v === null) return "nil";
    if (typeof v === "boolean") return v ? "true" : "false";
    return numToStr(v);
  }

  toNum(v          )         {
    if (typeof v === "number") return v;
    if (typeof v === "bigint") return Number(v);
    if (typeof v === "string") {
      const n = strToNumLoose(v);
      if (n !== null) return Number(n);
    }
    throw new LuaError(`attempt to perform arithmetic on a ${this.typeName(v)} value`);
  }

  toInteger(v          )         {
    if (typeof v === "bigint") return v;
    if (typeof v === "number" && Number.isInteger(v)) {
      if (Math.abs(v) < 9223372036854775808) return BigInt(v);
    }
    if (typeof v === "string") {
      const n = strToNumLoose(v);
      if (n !== null && typeof n === "bigint") return n;
      if (typeof n === "number" && Number.isInteger(n) && Math.abs(n) < 9223372036854775808) {
        return BigInt(n);
      }
    }
    throw new LuaError("number has no integer representation");
  }

  optNumber(v          )                {
    if (typeof v === "number") return v;
    if (typeof v === "bigint") return Number(v);
    if (typeof v === "string") {
      const n = strToNum(v);
      return n === null ? null : Number(n);
    }
    return null;
  }

  // ----------------------------------------------------------- metatablas

  metaOf(v          , event        )           {
    let meta                  = null;
    if (isTable(v)) meta = v.meta;
    else if (typeof v === "string") meta = this.stringMeta;
    return meta ? meta.rawget(event) : null;
  }

  getMetatable(v          )                  {
    if (isTable(v)) return v.meta;
    if (typeof v === "string") return this.stringMeta;
    return null;
  }

  // -------------------------------------------------------------- índices

  index(obj          , key          , depth = 0, hint = "")           {
    if (isTable(obj)) {
      const v = obj.rawget(key);
      if (v !== null) return v;
      const mm = this.metaOf(obj, "__index");
      if (mm === null) return null;
      if (isFunction(mm)) return this.callValue(mm, [obj, key])[0] ?? null;
      if (depth > 100) throw new LuaError("'__index' chain too long; possible loop");
      return this.index(mm, key, depth + 1);
    }
    if (typeof obj === "string") {
      const v = this.stringMethods ? this.stringMethods.rawget(key) : null;
      if (v !== null) return v;
      throw new LuaError("attempt to index a string value");
    }
    const mm = this.metaOf(obj, "__index");
    if (mm !== null) {
      if (isFunction(mm)) return this.callValue(mm, [obj, key])[0] ?? null;
      if (depth > 100) throw new LuaError("'__index' chain too long; possible loop");
      return this.index(mm, key, depth + 1);
    }
    throw new LuaError(`attempt to index a ${this.typeName(obj)} value${hint}`);
  }

  setIndex(obj          , key          , value          , depth = 0)       {
    if (isTable(obj)) {
      const existing = obj.rawget(key);
      const mm = existing === null ? this.metaOf(obj, "__newindex") : null;
      if (mm === null) {
        obj.rawset(key, value);
        return;
      }
      if (isFunction(mm)) {
        this.callValue(mm, [obj, key, value]);
        return;
      }
      if (depth > 100) throw new LuaError("'__newindex' chain too long; possible loop");
      this.setIndex(mm, key, value, depth + 1);
      return;
    }
    const mm = this.metaOf(obj, "__newindex");
    if (mm !== null) {
      if (isFunction(mm)) {
        this.callValue(mm, [obj, key, value]);
        return;
      }
      if (depth > 100) throw new LuaError("'__newindex' chain too long; possible loop");
      this.setIndex(mm, key, value, depth + 1);
      return;
    }
    throw new LuaError(`attempt to index a ${this.typeName(obj)} value`);
  }

  length(v          )         {
    if (typeof v === "string") return BigInt(v.length);
    if (isTable(v)) {
      const mm = this.metaOf(v, "__len");
      if (mm !== null) return this.toInteger(this.callValue(mm, [v])[0] ?? null);
      return BigInt(v.len());
    }
    throw new LuaError(`attempt to get length of a ${this.typeName(v)} value`);
  }

  // ------------------------------------------------------------ operadores

  eq(a          , b          )          {
    if (a === b) return true;
    if (isNum(a) && isNum(b)) return numEq(a, b);
    if (isTable(a) && isTable(b)) {
      const mm = this.metaOf(a, "__eq") ?? this.metaOf(b, "__eq");
      if (mm !== null) return this.truthy(this.callValue(mm, [a, b])[0] ?? null);
    }
    return false;
  }

  lt(a          , b          )          {
    const ord = rawCompare(a, b);
    if (ord !== null) return ord < 0;
    const mm = this.metaOf(a, "__lt") ?? this.metaOf(b, "__lt");
    if (mm !== null) return this.truthy(this.callValue(mm, [a, b])[0] ?? null);
    throw new LuaError(`attempt to compare ${this.typeName(a)} with ${this.typeName(b)}`);
  }

  le(a          , b          )          {
    const ord = rawCompare(a, b);
    if (ord !== null) return ord <= 0;
    const mm = this.metaOf(a, "__le") ?? this.metaOf(b, "__le");
    if (mm !== null) return this.truthy(this.callValue(mm, [a, b])[0] ?? null);
    const ltmm = this.metaOf(a, "__lt") ?? this.metaOf(b, "__lt");
    if (ltmm !== null) return !this.truthy(this.callValue(ltmm, [b, a])[0] ?? null);
    throw new LuaError(`attempt to compare ${this.typeName(a)} with ${this.typeName(b)}`);
  }

  concat(a          , b          )           {
    const sa = concatStr(a);
    const sb = concatStr(b);
    if (sa !== null && sb !== null) return sa + sb;
    const mm = this.metaOf(a, "__concat") ?? this.metaOf(b, "__concat");
    if (mm !== null) return this.callValue(mm, [a, b])[0] ?? null;
    const bad = sa === null ? a : b;
    throw new LuaError(`attempt to concatenate a ${this.typeName(bad)} value`);
  }

  errorPrefix()         {
    return `${this.currentSource}:${this.currentLine || 1}: `;
  }

  /** Añade `nombre:línea:` a un error de runtime, como `luaG_runerror`. */
  atError(err         )          {
    if (!(err instanceof LuaError)) return err;
    if (err.atPosition || err.line !== 0) return err;
    const where = this.currentSource;
    // `luaL_typeerror` saca el nombre de la función del marco de pila: con
    // código Lua llamando sale sin el prefijo de la biblioteca (y con
    // posición), con otra C llamando sale con él (y sin posición).
    if (err.nombreCorto) err.message = err.message.replace(/to '[^']*'/, `to '${err.nombreCorto}'`);
    err.message = `${where}:${this.currentLine || 1}: ${err.message}`;
    err.line = this.currentLine || 1;
    err.atPosition = true;
    return err;
  }

  arith(op        , a          , b          )           {
    let x = a;
    let y = b;
    if (typeof x === "string") {
      const n = strToNum(x);
      if (n === null) return this.arithMeta(op, a, b);
      x = n;
    }
    if (typeof y === "string") {
      const n = strToNum(y);
      if (n === null) return this.arithMeta(op, a, b);
      y = n;
    }
    if (typeof x === "bigint" || typeof y === "bigint") {
      if (typeof x === "bigint" && typeof y === "bigint" && op !== "/" && op !== "^") {
        try {
          return intArith(op, toBigInt(x), toBigInt(y));
        } catch (err) {
          if (err instanceof RangeError) throw new LuaError(err.message);
          throw err;
        }
      }
      if (isBitOp(op)) {
        const xi = this.toInteger(x);
        const yi = this.toInteger(y);
        try {
          return intArith(op, toBigInt(xi), toBigInt(yi));
        } catch (err) {
          if (err instanceof RangeError) throw new LuaError(err.message);
          throw err;
        }
      }
    }
    if (isBitOp(op)) {
      const xi = this.toInteger(x);
      const yi = this.toInteger(y);
      try {
        return intArith(op, toBigInt(xi), toBigInt(yi));
      } catch (err) {
        if (err instanceof RangeError) throw new LuaError(err.message);
        throw err;
      }
    }
    const nx = this.optNumber(x);
    const ny = this.optNumber(y);
    if (nx === null || ny === null) return this.arithMeta(op, a, b);
    return floatArith(op, nx, ny);
  }

          arithMeta(op        , a          , b          )           {
    const event = ARITH_META[op];
    const mm = event ? (this.metaOf(a, event) ?? this.metaOf(b, event)) : null;
    if (mm !== null) return this.callValue(mm, [a, b])[0] ?? null;
    const bad = this.optNumber(a) === null && typeof a !== "string" ? a : b;
    throw new LuaError(`attempt to perform arithmetic on a ${this.typeName(bad)} value`);
  }

  unary(op        , v          )           {
    switch (op) {
      case "not":
        return !this.truthy(v);
      case "#":
        return this.length(v);
      case "-": {
        let x = v;
        if (typeof x === "string") {
          const n = strToNum(x);
          if (n === null) {
            const mm = this.metaOf(x, "__unm");
            if (mm !== null) return this.callValue(mm, [x])[0] ?? null;
            throw new LuaError("attempt to perform arithmetic on a string value");
          }
          x = n;
        }
        if (typeof x === "bigint") return intVal(-x);
        if (typeof x === "number") return -x;
        const mm = this.metaOf(x, "__unm");
        if (mm !== null) return this.callValue(mm, [x])[0] ?? null;
        throw new LuaError(`attempt to perform arithmetic on a ${this.typeName(x)} value`);
      }
      case "~": {
        if (typeof v === "string") {
          const n = strToNum(v);
          if (n !== null) v = n;
        }
        if (typeof v === "bigint") return intVal(~v);
        const mm = this.metaOf(v, "__bnot");
        if (mm !== null) return this.callValue(mm, [v])[0] ?? null;
        throw new LuaError("number has no integer representation");
      }
    }
    throw new LuaError(`unsupported unary operator '${op}'`);
  }

  // -------------------------------------------------------------- llamadas

  callValue(fn          , args            )             {
    const g = this.apply(fn, args);
    const r = g.next();
    if (!r.done) throw luaCCallError("attempt to yield across a C-call boundary");
    return r.value;
  }

  *apply(fn          , args            , hint = "")                  {
    try {
      return yield* this.applyInner(fn, args, hint);
    } catch (err) {
      if (isFunction(fn) && fn.kind === "native") throw err;
      throw this.atError(err);
    }
  }

  *applyInner(fn          , args            , hint = "")                  {
    this.tick();
    if (!isFunction(fn)) {
      const mm = this.metaOf(fn, "__call");
      if (mm !== null) return yield* this.apply(mm, [fn, ...args]);
      throw new LuaError(`attempt to call a ${this.typeName(fn)} value${hint}`);
    }
    if (++this.depth > this.maxDepth) {
      this.depth--;
      throw new LuaError("stack overflow");
    }
    this.frames.push({ name: fn.name ?? "?", source: fn.source });
    try {
      if (fn.kind === "native") return yield* fn.native (args);
      return yield* this.runLua(fn, args);
    } finally {
      this.depth--;
      this.frames.pop();
    }
  }

  // ----------------------------------------------------- locales <close>
  //
  // Lo que hace `luaF_close` de `lfunc.c` junto al bucle de
  // `luaD_closeprotected` de `ldo.c`, comprobado contra el binario 5.4.7:
  //
  //   · se cierra en ORDEN INVERSO de declaración;
  //   · `__close` recibe (valor, error-en-vuelo), y el error en vuelo es `nil`
  //     cuando la salida del bloque fue normal;
  //   · un `__close` que falla NO tapa nada: pasa a ser el error en vuelo, los
  //     cierres siguientes lo reciben como segundo argumento, y al salir del
  //     bloque se propaga el ÚLTIMO error.
  //
  // `closeList` (código traducido síncrono), `closeListG` (código traducido en
  // generador, donde un `__close` puede ceder) y `closeScopeOf` (walk-AST) son
  // tres caminos sobre la misma regla; la regla vive aquí, no tres veces.

  /** El check de `checkclosemth` al declarar `local x <close> = v`. */
  closable(v          , name        )           {
    if (v === null || v === false) return v;
    if (this.metaOf(v, "__close") === null) {
      throw this.atError(new LuaError(`variable '${name}' got a non-closable value`));
    }
    return v;
  }

  /**
   * Cierra la lista de `<close>` de un bloque traducido, en orden inverso.
   * `err` es el valor del error en vuelo (`null` si la salida fue normal).
   * Devuelve la excepción con la que hay que seguir propagando, o `null` para
   * que siga la que hubiera. Vacía la lista, así que es idempotente: por eso
   * `coroutine.close` puede llamar a los cierres pendientes de un hilo
   * suspendido sin cerrar dos veces al terminar el `finally`.
   */
  closeList(list            , err                 )          {
    if (!list.length) return null;
    const cola = list.splice(0, list.length);
    let actual = err;
    let propagar          = null;
    for (let i = cola.length - 1; i >= 0; i--) {
      const r = this.cierra(cola[i], actual, false);
      if (r === null) continue;
      propagar = r.fallo;
      actual = r.valor;
    }
    return propagar;
  }

  /** La versión cedente: bloques `<close>` dentro de una corutina traducida. */
  *closeListG(list            , err                 )               {
    if (!list.length) return null;
    const cola = list.splice(0, list.length);
    let actual = err;
    let propagar          = null;
    for (let i = cola.length - 1; i >= 0; i--) {
      const r = yield* this.cierraG(cola[i], actual);
      if (r === null) continue;
      propagar = r.fallo;
      actual = r.valor;
    }
    return propagar;
  }

  /** Un cierre, o `null` si no hay nada que cerrar / fue bien. */
          cierra(v          , err                 )                                             {
    if (v === null || v === false) return null;
    const mm = this.metaOf(v, "__close");
    if (mm === null) return null;
    try {
      this.call(mm, [v, err]);
      return null;
    } catch (closeErr) {
      return { fallo: closeErr, valor: this.errorValue(closeErr) };
    }
  }

  ;       *cierraG(v          , err                 )                                                  {
    if (v === null || v === false) return null;
    const mm = this.metaOf(v, "__close");
    if (mm === null) return null;
    try {
      yield* this.apply(mm, [v, err]);
      return null;
    } catch (closeErr) {
      return { fallo: closeErr, valor: this.errorValue(closeErr) };
    }
  }

  /**
   * Llama a `__close` de las locales `<close>` del ámbito, en orden inverso.
   * `err` es el error en curso (o null si la salida es normal), como en Lua.
   * Devuelve el error que hay que propagar en lugar del original, o `null`.
   */
  *closeScope(sc       , err          )               {
    const list = sc.toClose;
    if (!list.length) return null;
    sc.toClose = [];
    return yield* this.closeScopeOf(sc, list, err);
  }

  /** Cierra una lista concreta de locales `<close>`. */
  *closeScopeOf(_sc       , list                                     , err          )               {
    let actual = err;
    let propagar          = null;
    for (let i = list.length - 1; i >= 0; i--) {
      const v = list[i].value;
      if (v === null || v === false) continue;
      const mm = this.metaOf(v, "__close");
      if (mm === null) continue;
      try {
        yield* this.apply(mm, [v, actual]);
      } catch (closeErr) {
        propagar = closeErr;
        actual = this.errorValue(closeErr);
      }
    }
    return propagar;
  }

  setGlobal(name        , value          ) {
    this.globals.rawset(name, value);
  }

  getGlobal(name        )           {
    return this.globals.rawget(name);
  }

  expose(name        , fn                                                                                  ) {
    this.setNative(this.globals, name, fn);
  }

  /** Instala una función nativa como campo de una tabla. */
  setNative(target          , name        , fn                                                                                  ) {
    const native = function* (args            ) {
      const r = fn(args);
      // Ojo con las dos trampas: una tabla Lua tiene un método `next` y un
      // arreglo de valores es iterable. Sólo es un generador si tiene las dos
      // cosas, que es lo que devuelve una función nativa con `function*`.
      const g = r             ;
      if (r && typeof g.next === "function" && typeof g[Symbol.iterator] === "function") {
        return yield* (r                                                 );
      }
      return r              ;
    };
    const parts = name.split(".");
    target.rawset(parts[parts.length - 1], {
      kind: "native",
      native,
      name,
      id: ++this.tableSeq,
    }               );
  }

  exposeSync(name        , fn                                  ) {
    this.expose(name, fn);
  }

  stringify(v          )         {
    return typeof v === "string" ? v : this.toStr(v);
  }

  toLua(value         )           {
    if (value === null || value === undefined) return null;
    if (typeof value === "string") return toBytes(value);
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (typeof value === "bigint") return intVal(value);
    const t = this.newTable();
    if (Array.isArray(value)) {
      for (const v of value) t.rawset(t.len() + 1, this.toLua(v));
      return t;
    }
    for (const [k, v] of Object.entries(value                           )) {
      t.rawset(k, this.toLua(v));
    }
    return t;
  }

  protectedCall(fn          , args            )                                      {
    try {
      return { ok: true, values: this.callValue(fn, args) };
    } catch (err) {
      return { ok: false, values: [this.errorValue(err)] };
    }
  }

  errorValue(err         )           {
    if (err instanceof LuaError) {
      if (err.value !== undefined && err.value !== null) return err.value            ;
      return err.message;
    }
    if (err instanceof RangeError) return "stack overflow";
    if (err instanceof Error) return err.message;
    return String(err);
  }

  traceback(message        )         {
    const lines = [message, "stack traceback:"];
    for (let i = this.frames.length - 1, n = 0; i >= 0 && n < 12; i--, n++) {
      lines.push(`\t${this.frames[i].name}`);
    }
    return lines.join("\n");
  }

  /**
   * Ejecuta el cuerpo de una función Lua. Aquí no hay AST que recorrer: lo
   * hace `Interpreter` (servidor) o el código generado (página). Una página
   * traducida a JS nunca llega a esto, porque sus funciones ya son JS.
   */
  *runLua(fn             , args            )                  {
    throw new LuaError(
      `this page's Lua was compiled to JavaScript, which cannot run the ` +
      `interpreted function '${fn.name ?? "?"}'`,
    );
  }

  // ------------------------------------------------------------ API de host

  /**
   * Crea un valor-función Lua a partir de una función JS generada por el
   * traductor. Es `kind: "native"` para el intérprete, pero con `jscall`
   * además: las llamadas desde código compilado no montan un generador.
   */
  fn(name        , body                                  , source         )              {
    const host = this;
    // Un error dentro de código compilado lleva la posición igual que en una
    // función Lua interpretada: `apply` no lo ve (no pasa por él), así que se
    // añade aquí.
    const guarded = (args            )             => {
      try {
        return body(args);
      } catch (err) {
        // La pila de JS es el techo real de la recursión: se traduce al error
        // de Lua, con su posición, en vez de dejar un RangeError suelto.
        if (err instanceof RangeError) {
          throw new LuaError(`${host.currentSource}:${host.currentLine || 1}: stack overflow`);
        }
        throw host.atError(err);
      }
    };
    const native = function* (args            ) {
      return guarded(args);
    };
    const f = {
      kind: "native",
      native,
      jscall: guarded,
      compiled: true,
      name,
      id: ++this.tableSeq,
      source,
    }               ;
    return f;
  }

  /**
   * Como `fn`, pero el cuerpo es un generador de JS: la función puede ceder.
   * Lo decide `emit.ts` con su análisis de alcanzabilidad de `coroutine.yield`;
   * lo que no llega a ninguna corutina sigue saliendo con `fn`, que es más
   * rápido (bucle de 3M de vueltas: ~240 ms sin generador).
   *
   * No lleva `jscall` a propósito: si algo puramente síncrono la llama y la
   * función cede, `runSync` da el error de Lua en vez de tragar la suspensión.
   */
  gfn(
    name        ,
    body                                                                     ,
    source         ,
  )              {
    const host = this;
    const guarded = function* (args            )                  {
      try {
        return yield* body(args);
      } catch (err) {
        // La pila de JS es el techo: el desbordamiento se traduce al error de
        // Lua con su posición, igual que en `fn`.
        if (err instanceof RangeError) {
          throw new LuaError(`${host.currentSource}:${host.currentLine || 1}: stack overflow`);
        }
        throw host.atError(err);
      }
    };
    return {
      kind: "native",
      native: guarded,
      compiled: true,
      cesora: true,
      name,
      id: ++this.tableSeq,
      source,
    }               ;
  }

  /** `obj:nombre(args)`: busca el método y pasa `obj` como primer argumento. */
  method(obj          , name        , args            )             {
    const fn = this.index(obj, toBytes(name), 0, ` (method '${name}')`);
    return this.callAll(fn, [obj, ...args]);
  }

  /**
   * La forma cedente de `method`, para cuerpos traducidos a generador: el
   * método puede ceder y hay que dejarlo subir hasta su scheduler.
   */
  *methodG(obj          , name        , args            )                  {
    const fn = this.index(obj, toBytes(name), 0, ` (method '${name}')`);
    return yield* this.apply(fn, [obj, ...args]);
  }

  /** Escribir en un `<const>` es el error de Lua, no un TypeError de JS. */
  constAssign(name        )        {
    throw new LuaError(`attempt to modify a const variable '${name}'`);
  }

  /** Marca la sentencia en curso, para los mensajes de error. */
  at(line        )       {
    if (line) this.currentLine = line;
  }

  /** Llamada rápida: función compilada sin generador, si no, `callValue`. */
  call(fn          , args            , hint = "")             {
    if (typeof fn === "object" && fn !== null && (fn               ).jscall) {
      return (fn               ).jscall (args);
    }
    return this.runSync(fn, args, hint);
  }

  /** Como `callValue`, pero devolviendo la lista entera (contexto multi-valor). */
  callAll(fn          , args            , hint = "")             {
    if (typeof fn === "object" && fn !== null && (fn               ).jscall) {
      return (fn               ).jscall (args);
    }
    return this.runSync(fn, args, hint);
  }

          runSync(fn          , args            , hint        )             {
    const g = this.apply(fn, args, hint);
    const r = g.next();
    // Sólo se llega aquí cuando algo que NO es generador controla a uno que sí
    // cede: para Lua eso es una frontera C, y así se llama el error.
    if (!r.done) throw luaCCallError("attempt to yield across a C-call boundary");
    return r.value;
  }

  /** Primer valor de una llamada (contexto de un solo valor). */
  one(a            )           {
    return a.length ? a[0] : null;
  }

  /** `...` a partir del enésimo parámetro. */
  rest(a            , n        )             {
    return n <= a.length ? a.slice(n) : [];
  }

  /** Lista de valores de Lua: los últimos pueden ser los de una llamada. */
  list(items            , extra                   )             {
    return extra === null ? items : items.concat(extra);
  }

  /**
   * Construye una tabla como hace `eval` de la parte `"table"`: los campos
   * posicionales llenan la parte array (el último se expande si es una
   * llamada) y luego se asignan los campos con clave, con `__newindex`.
   */
  mkTable(pos            , extra                   , kv                        )           {
    const t = this.newTable();
    let index = 1;
    for (const v of pos) t.rawset(BigInt(index++), v);
    if (extra !== null) {
      for (const v of extra) t.rawset(BigInt(index++), v);
    }
    for (const [k, v] of kv) this.setIndex(t, k, v);
    return t;
  }

  /**
   * Estado de un `for` numérico, con las reglas de `forprep`/`forlimit` de
   * `lvm.c`: entero si el inicio y el paso lo son, límite ajustado al entero
   * más próximo en la dirección del paso, y fin del bucle al desbordar.
   */
  forNew(fromV          , toV          , stepV          )                  {
    let s          ;
    if (typeof fromV === "bigint" && typeof stepV === "bigint") {
      const step = stepV;
      if (step === 0n) throw new LuaError("'for' step is zero");
      s = { int: true, i: fromV, limit: forLimit(toV, step), step };
    } else {
      const from = this.optNumber(fromV);
      const to = this.optNumber(toV);
      const step = this.optNumber(stepV);
      if (from === null || to === null || step === null) {
        throw new LuaError("'for' limit must be a number");
      }
      if (step === 0) throw new LuaError("'for' step is zero");
      s = { int: false, i: from, limit: to, step };
    }
    return this.inRange(s) ? s : null;
  }

  /** ¿Debe ejecutarse el cuerpo con el valor actual? */
          inRange(s          )          {
    if (s.int) {
      const i = s.i          ;
      const step = s.step          ;
      return step > 0n ? i <= (s.limit          ) : i >= (s.limit          );
    }
    const i = s.i          ;
    const step = s.step          ;
    return step > 0 ? i <= (s.limit          ) : i >= (s.limit          );
  }

  /** Siguiente vuelta del `for` numérico, o `null` para terminarlo. */
  forStep(s          )                  {
    if (s.int) {
      const next = (s.i          ) + (s.step          );
      // Desbordamiento de 64 bits: el bucle termina, como en el oficial.
      if (next > 9223372036854775807n || next < -9223372036854775808n) return null;
      s.i = intVal(next);
    } else {
      s.i = (s.i          ) + (s.step          );
    }
    return this.inRange(s) ? s : null;
  }
}

/** Convierte el límite de un `for` entero, como `forlimit` de `lvm.c`. */
function forLimit(v          , step        )         {
  if (typeof v === "bigint") return v;
  if (typeof v === "string") {
    const n = strToNum(v);
    if (n === null) throw new LuaError("'for' limit must be a number");
    v = n;
  }
  if (typeof v === "number") {
    if (v >= 9223372036854775808) return step > 0n ? MAX_INT : -9223372036854775807n;
    if (v < -9223372036854775808) return step > 0n ? MAX_INT : MIN_INT;
    const rounded = step < 0n ? Math.ceil(v) : Math.floor(v);
    return BigInt(rounded);
  }
  throw new LuaError("'for' limit must be a number");
}

// ------------------------------------------------------------------ ayudas

function hexId(n        )         {
  return n.toString(16).padStart(8, "0");
}

function isBitOp(op        )          {
  return op === "&" || op === "|" || op === "~" || op === "<<" || op === ">>";
}

function toBigInt(v                 )         {
  return typeof v === "bigint" ? v : BigInt(v);
}

function rawCompare(a          , b          )                {
  if (isNum(a) && isNum(b)) return numCompare(a, b);
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  return null;
}

return {
  LuaError: mod_rt_lexer.LuaError,
  LuaTable: mod_rt_luaValues.LuaTable,
  LuaThread: mod_rt_luaValues.LuaThread,
  Scope: mod_rt_luaValues.Scope,
  LuaExit: mod_rt_luaExit.LuaExit,
  LuaHost,
  hexId,
  toBigInt,
  rawCompare,
};
})();

/* ---------- rt/domLib.js ---------- */
const mod_rt_domLib = (function () {
/**
 * Puente de DOM para Lua en el navegador.
 *
 * Instala en un `LuaHost` las tablas `dom`, `timer`, `sound`, `store` y `win`.
 * Está pensado para los programas Lua **traducidos a JavaScript** (emit.ts):
 * cada elemento es una tabla Lua cuya metatabla lee y escribe propiedades del
 * elemento real, y los eventos llegan como tablas Lua.
 *
 * Las cadenas de Lua son cadenas de bytes (lexer.ts): lo que entra al DOM pasa
 * por `fromBytes` y lo que sale por `toBytes`, así que el programa Lua no tiene
 * que saber en qué idioma está el navegador.
 */

const { LuaError, fromBytes, toBytes } = mod_rt_lexer;

const { LuaTable: Table } = mod_rt_luaValues;

/** Tabla Lua que envuelve un elemento: lleva el nodo en `_el`. */

/** Propiedades legibles/escribibles del elemento por nombre. */
const READ                                            = {
  tag: (el) => toBytes(el.tagName.toLowerCase()),
  id: (el) => toBytes(el.id),
  className: (el) => toBytes(el.className),
  text: (el) => toBytes(el.textContent ?? ""),
  textContent: (el) => toBytes(el.textContent ?? ""),
  html: (el) => toBytes((el               ).innerHTML ?? ""),
  value: (el) => toBytes((el                    ).value ?? ""),
  visible: (el) => !(el               ).hidden && el.clientWidth > 0,
  width: (el) => BigInt(Math.round(el.getBoundingClientRect().width)),
  height: (el) => BigInt(Math.round(el.getBoundingClientRect().height)),
  top: (el) => BigInt(Math.round(el.getBoundingClientRect().top)),
  left: (el) => BigInt(Math.round(el.getBoundingClientRect().left)),
};

const WRITE                                                     = {
  id: (el, v) => (el.id = asString(v)),
  className: (el, v) => (el.className = asString(v)),
  class: (el, v) => (el.className = asString(v)),
  text: (el, v) => (el.textContent = asString(v)),
  textContent: (el, v) => (el.textContent = asString(v)),
  html: (el, v) => ((el               ).innerHTML = asString(v)),
  value: (el, v) => ((el                    ).value = asString(v)),
  hidden: (el, v) => ((el               ).hidden = v !== null && v !== false),
};

function asString(v          )         {
  if (v === null || v === false) return "";
  if (typeof v === "string") return fromBytes(v);
  return String(v);
}

const EVENT_READ                                          = {
  type: (ev) => toBytes(ev.type),
  key: (ev) => toBytes((ev                 ).key ?? ""),
  code: (ev) => toBytes((ev                 ).code ?? ""),
  button: (ev) => BigInt((ev              ).button ?? 0),
  x: (ev) => BigInt(Math.round((ev              ).clientX ?? 0)),
  y: (ev) => BigInt(Math.round((ev              ).clientY ?? 0)),
  deltaY: (ev) => BigInt(Math.round((ev              ).deltaY ?? 0)),
  pointerId: (ev) => BigInt((ev                ).pointerId ?? -1),
  isPrimary: (ev) => (ev                ).isPrimary ?? true,
  defaultPrevented: (ev) => ev.defaultPrevented,
};

function installDom(H         , options             = {}) {
  const doc = options.doc ?? (globalThis                                      ).document;
  const win = options.win ?? (globalThis                                         );
  if (!doc) throw new LuaError("no hay documento donde instalar el puente de DOM");

  const evCache = new WeakMap                 ();
  const elCache = new WeakMap                       ();

  function wrap(el         )               {
    const found = elCache.get(el);
    if (found) return found;
    const t = H.newTable()                ;
    t._el = el;
    elCache.set(el, t);
    const meta = H.newTable();
    H.setNative(meta, "__index", (args) => [readProp(el, args[1])]);
    H.setNative(meta, "__newindex", (args) => (writeProp(el, args[1], args[2]), []));
    meta.rawset("__name", toBytes("elemento"));
    t.meta = meta;
    return t;
  }

  function wrapEvent(ev       )           {
    const found = evCache.get(ev);
    if (found) return found;
    const t = H.newTable();
    evCache.set(ev, t);
    const meta = H.newTable();
    H.setNative(meta, "__index", (args) => {
      const key = args[1];
      if (typeof key !== "string") return [null];
      if (key === "target") return [ev.target instanceof Element ? wrap(ev.target) : null];
      if (key === "currentTarget") return [ev.currentTarget instanceof Element ? wrap(ev.currentTarget) : null];
      const read = EVENT_READ[key];
      if (read) return [read(ev)];
      if (key === "prevent") return [H.fn("preventDefault", () => (ev.preventDefault(), []))];
      if (key === "stop") return [H.fn("stopPropagation", () => (ev.stopPropagation(), []))];
      if (key === "stopAll") {
        return [H.fn("stopAll", () => (ev.preventDefault(), ev.stopPropagation(), []))];
      }
      return [null];
    });
    meta.rawset("__name", toBytes("evento"));
    t.meta = meta;
    return t;
  }

  /** Métodos que cada elemento envuelto responde con `el:nombre(...)`. */
  function methods(el         )                          {
    return {
      get: (a) => [readProp(el, a[0])],
      set: (a) => (writeProp(el, a[0], a[1]), []),
      attr: (a) => {
        const name = asString(a[0]);
        if (a.length < 2) {
          const v = el.getAttribute(name);
          return [v === null ? null : toBytes(v)];
        }
        if (a[1] === null || a[1] === false) el.removeAttribute(name);
        else el.setAttribute(name, asString(a[1]));
        return [];
      },
      dataset: (a) => {
        const d = (el               ).dataset                ;
        const key = asString(a[0]);
        if (a.length < 2) {
          const v = d[key];
          return [v === undefined ? null : toBytes(v)];
        }
        d[key] = asString(a[1]);
        return [];
      },
      hasClass: (a) => [el.classList.contains(asString(a[0]))],
      addClass: (a) => (el.classList.add(asString(a[0])), []),
      removeClass: (a) => (el.classList.remove(asString(a[0])), []),
      toggleClass: (a) => (el.classList.toggle(asString(a[0])), []),
      class: (a) =>
        a.length < 2 ? [toBytes(el.className)] : (el.classList.toggle(asString(a[0]), H.truthy(a[1])), []),
      style: (a) => {
        const s = (el               ).style;
        const prop = asString(a[0]);
        if (a.length < 2) return [toBytes(s.getPropertyValue(prop) || s[prop         ] || "")];
        if (a[1] === null || a[1] === false) s.removeProperty(prop);
        else s.setProperty(prop, asString(a[1]));
        return [];
      },
      query: (a) => {
        const found = el.querySelector(asString(a[0]));
        return [found ? wrap(found) : null];
      },
      all: (a) => [listOf(el.querySelectorAll(asString(a[0])))],
      children: () => [listOf(el.children)],
      parent: () => [el.parentElement ? wrap(el.parentElement) : null],
      append: (a) => {
        const child = nodeOf(a[0]);
        if (child) el.appendChild(child);
        return [];
      },
      before: (a) => {
        const child = nodeOf(a[0]);
        if (child) el.parentNode?.insertBefore(child, el);
        return [];
      },
      remove: () => (el.parentNode?.removeChild(el), []),
      clear: () => ((el               ).innerHTML = "", []),
      focus: () => ((el               ).focus?.(), []),
      blur: () => ((el               ).blur?.(), []),
      click: () => ((el               ).click?.(), []),
      scroll: () => (el.scrollIntoView({ block: "nearest", inline: "nearest" }), []),
      matches: (a) => [el.matches(asString(a[0]))],
      closest: (a) => {
        const found = el.closest(asString(a[0]));
        return [found ? wrap(found) : null];
      },
      box: () => {
        const r = el.getBoundingClientRect();
        return [
          H.tableFrom({
            x: BigInt(Math.round(r.x)),
            y: BigInt(Math.round(r.y)),
            w: BigInt(Math.round(r.width)),
            h: BigInt(Math.round(r.height)),
          }),
        ];
      },
      on: (a) => [addListener(el, asString(a[0]), a[1], H.truthy(a[2]))],
      off: (a) => (removeListener(a[0]), []),
    };
  }

  function listOf(nodes                                      )           {
    const t = H.newTable();
    let i = 1;
    for (const node of Array.from(nodes)) {
      if (node instanceof Element) t.rawset(BigInt(i++), wrap(node));
    }
    return t;
  }

  function nodeOf(v          )                 {
    return v instanceof Table ? ((v                )._el ?? null) : null;
  }

  function readProp(el         , key          )           {
    if (typeof key !== "string") return null;
    const name = fromBytes(key);
    const m = methods(el);
    if (Object.prototype.hasOwnProperty.call(m, name)) {
      const fn = m[name]           ;
      // Se documentan con dos puntos (`el:attr("href")`), así que el primer
      // argumento que llega es `self` y se descarta antes del uso.
      return H.fn(`elemento:${name}`, (args) => fn(args.slice(1)))                          ;
    }
    const read = READ[name];
    if (read) return read(el);
    const attr = el.getAttribute(name);
    return attr === null ? null : toBytes(attr);
  }

  function writeProp(el         , key          , value          )       {
    if (typeof key !== "string") throw new LuaError("el nombre de la propiedad debe ser una cadena");
    const name = fromBytes(key);
    const write = WRITE[name];
    if (write) return write(el, value);
    if (value === null || value === false) el.removeAttribute(name);
    else el.setAttribute(name, asString(value));
  }

  // ------------------------------------------------------------ eventos

  let handlerSeq = 0;
  const listeners = new Map                                                                  ();

  function addListener(target             , type        , fn          , capture         )           {
    if (fn === null) throw new LuaError("dom.on necesita una función");
    const id = BigInt(++handlerSeq);
    const listener                = (ev) => {
      try {
        // Cada manejador es una ejecución nueva: presupuesto propio, corto.
        H.beginRun(4000);
        H.callAll(fn, [wrapEvent(ev)]);
      } catch (err) {
        console.error(`[lua] error en el manejador de ${type}:`, (err         )?.message ?? err);
      }
    };
    target.addEventListener(type, listener, capture);
    listeners.set(id, { target, type, fn: listener });
    return id;
  }

  function removeListener(id          )       {
    if (typeof id !== "bigint") return;
    const rec = listeners.get(id);
    if (!rec) return;
    rec.target.removeEventListener(rec.type, rec.fn);
    listeners.delete(id);
  }

  // -------------------------------------------------------------- tabla

  const dom = H.newTable();
  const targetOf = (v          )                             => {
    if (v instanceof Table) return nodeOf(v);
    if (typeof v === "string") {
      const found = doc.querySelector(fromBytes(v));
      return found ?? null;
    }
    return undefined;
  };
  const domFns                          = {
    body: () => [wrap(doc.body)],
    head: () => [wrap(doc.head)],
    doc: () => [wrap(doc.documentElement)],
    query: (a) => {
      const found = doc.querySelector(asString(a[0]));
      return [found ? wrap(found) : null];
    },
    all: (a) => [listOf(doc.querySelectorAll(asString(a[0])))],
    create: (a) => [wrap(doc.createElement(asString(a[0])))],
    on: (a) => {
      const target = targetOf(a[0]);
      if (target === undefined || target === null) throw new LuaError("dom.on: no se encuentra el objetivo");
      return [addListener(target, asString(a[1]), a[2], H.truthy(a[3]))];
    },
    off: (a) => (removeListener(a[0]), []),
    ready: (a) => {
      const correr = () => {
        H.beginRun(4000);
        H.callAll(a[0], []);
      };
      if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", correr);
      else correr();
      return [];
    },
    active: () => {
      const el = doc.activeElement;
      return [el instanceof Element ? wrap(el) : null];
    },
    /** El elemento que hay en unas coordenadas de ventana: hace de `elementFromPoint`. */
    point: (a) => {
      const x = Number(H.toNum(a[0] ?? null));
      const y = Number(H.toNum(a[1] ?? null));
      const found = doc.elementFromPoint(x, y);
      return [found instanceof Element ? wrap(found) : null];
    },
    /** Si la pestaña está oculta: `client/partitura.lua` para de sonar con esto. */
    hidden: () => [doc.hidden === true],
    selection: () => {
      const text = win.getSelection?.()?.toString() ?? "";
      return [text ? toBytes(text) : null];
    },
    log: (a) => (console.log(...a.map((v) => fromBytes(H.stringify(v)))), []),
  };
  for (const [name, fn] of Object.entries(domFns)) {
    H.setNative(dom, name, (args) => fn(args));
  }
  H.setGlobal("dom", dom);

  // -------------------------------------------------------------- tiempo

  const timer = H.newTable();
  H.setNative(timer, "after", (a) => {
    const ms = Math.max(0, H.toNum(a[0] ?? null));
    const id = win.setTimeout(() => {
      try {
        H.beginRun(4000);
        H.callAll(a[1], []);
      } catch (err) {
        console.error("[lua] error en timer.after:", (err         )?.message ?? err);
      }
    }, ms);
    return [BigInt(id)];
  });
  H.setNative(timer, "every", (a) => {
    const ms = Math.max(0, H.toNum(a[0] ?? null));
    const id = win.setInterval(() => {
      try {
        H.beginRun(4000);
        H.callAll(a[1], []);
      } catch (err) {
        win.clearInterval(id);
        console.error("[lua] error en timer.every:", (err         )?.message ?? err);
      }
    }, ms);
    return [BigInt(id)];
  });
  H.setNative(timer, "clear", (a) => {
    const id = Number(H.toNum(a[0] ?? null));
    win.clearTimeout(id);
    win.clearInterval(id);
    return [];
  });
  H.setGlobal("timer", timer);

  // --------------------------------------------------------------- audio

  const pool                     = [];
  let soundVolume = 0.9;
  const sound = H.newTable();
  const takePlayer = ()                   => {
    const free = pool.find((p) => p.ended || p.paused);
    if (free) return free;
    if (pool.length < 12) {
      const fresh = new Audio();
      pool.push(fresh);
      return fresh;
    }
    const oldest = pool[0];
    oldest.pause();
    return oldest;
  };
  H.setNative(sound, "play", (a) => {
    const url = asString(a[0]);
    const player = takePlayer();
    player.src = url;
    player.volume = soundVolume;
    player.currentTime = 0;
    void player.play().catch(() => undefined);
    return [];
  });
  H.setNative(sound, "stop", (a) => {
    const url = a.length && a[0] !== null ? asString(a[0]) : null;
    for (const p of pool) {
      if (!url || p.src.endsWith(url)) {
        p.pause();
        p.currentTime = 0;
      }
    }
    return [];
  });
  H.setNative(sound, "playing", () => {
    const t = H.newTable();
    let i = 1;
    for (const p of pool) {
      if (!p.paused && !p.ended) t.rawset(BigInt(i++), toBytes(p.src.split("/").pop() ?? ""));
    }
    return [t];
  });
  H.setNative(sound, "volume", (a) => {
    const v = H.toNum(a[0] ?? null);
    for (const p of pool) p.volume = Math.min(1, Math.max(0, v));
    soundVolume = Math.min(1, Math.max(0, v));
    return [];
  });
  H.setGlobal("sound", sound);

  // ------------------------------------------------------------ memoria

  /*
   * `store`: el localStorage de la pestaña, con la misma tolerancia en los
   * cuatro métodos. Ninguno lanza nunca: si el navegador bloquea el
   * almacenamiento (cookies de terceros, modo privado, cuota llena) `get` da
   * `nil` y `set`, `remove` y `clear` no hacen nada. Un programa de la página
   * puede depender de `store` para una preferencia menor y tiene que seguir
   * funcionando sin ella.
   *
   *   store.get(clave)         → la cadena guardada, o nil
   *   store.set(clave, valor)  → guarda; nada si está bloqueado
   *   store.remove(clave)      → borra una clave; nada si está bloqueado
   *   store.clear()            → vacía el almacenamiento; nada si está bloqueado
   */
  const store = H.newTable();
  H.setNative(store, "get", (a) => {
    try {
      const v = win.localStorage.getItem(asString(a[0]));
      return [v === null ? null : toBytes(v)];
    } catch {
      return [null];
    }
  });
  H.setNative(store, "set", (a) => {
    try {
      win.localStorage.setItem(asString(a[0]), asString(a[1]));
    } catch {
      /* sin almacenamiento: se ignora en silencio */
    }
    return [];
  });
  H.setNative(store, "remove", (a) => {
    try {
      win.localStorage.removeItem(asString(a[0]));
    } catch {
      /* sin almacenamiento: se ignora en silencio */
    }
    return [];
  });
  H.setNative(store, "clear", () => {
    try {
      win.localStorage.clear();
    } catch {
      /* sin almacenamiento: se ignora en silencio */
    }
    return [];
  });
  H.setGlobal("store", store);

  // ---------------------------------------------------------- ventana

  const winTable = H.newTable();
  H.setNative(winTable, "width", () => [BigInt(win.innerWidth)]);
  H.setNative(winTable, "height", () => [BigInt(win.innerHeight)]);
  H.setNative(winTable, "scrollY", () => [BigInt(Math.round(win.scrollY))]);
  H.setNative(winTable, "scrollTo", (a) => {
    win.scrollTo({ top: Number(H.toNum(a[0] ?? null)), behavior: "smooth" });
    return [];
  });
  H.setNative(winTable, "on", (a) => [
    addListener(win                          , asString(a[0]), a[1], H.truthy(a[2])),
  ]);
  H.setNative(winTable, "url", () => [toBytes(win.location.href)]);
  H.setGlobal("ventana", winTable);
  H.setGlobal("win", winTable);

  return { dom, timer, sound, store, win: winTable, wrap, wrapEvent };
}

return {
  installDom,
};
})();

/* ---------- rt/boot.js ---------- */
const mod_rt_boot = (function () {
/**
 * Arranque de la página en el navegador.
 *
 * Crea el mundo de valores (`LuaHost`), instala el puente de DOM y ejecuta los
 * programas de `client/*.lua` ya traducidos a JavaScript por
 * `scripts/build-client.mjs`. Un programa que falla no arrastra a los demás:
 * el error se anota en `window.__lua` y se escribe en la consola, y la página
 * sigue valiendo lo que valía sin JavaScript.
 */

const { LuaHost } = mod_rt_luaHost;
const { installDom } = mod_rt_domLib;
const { fromBytes } = mod_rt_lexer;

function boot(programs           )           {
  const t0 = performance.now();
  const H = new LuaHost();
  H.currentSource = "página";
  try {
    installDom(H);
  } catch (err) {
    console.error("[lua] no se pudo instalar el puente de DOM:", err);
  }

  const errors                                      = [];
  for (const program of programs) {
    try {
      H.beginRun(4000);
      program.main(H, []);
    } catch (err) {
      const message = (err         )?.message ?? String(err);
      errors.push({ name: program.name, message });
      console.error(`[lua] el programa «${program.name}» falló: ${message}`);
    }
    // En la página no hay terminal: lo que Lua imprime va a la consola.
    if (H.out.length) {
      console.log(fromBytes(H.out.join("")));
      H.out = [];
    }
  }

  const info           = {
    ok: errors.length === 0,
    programs: programs.map((p) => p.name),
    millis: Math.round(performance.now() - t0),
    errors,
    host: H,
  };
  (globalThis                                  ).__lua = info;
  console.info(
    `[lua] ${programs.length} programa(s) de Lua traducido(s) a JS en ${info.millis} ms` +
      (errors.length ? `, ${errors.length} con error` : ""),
  );
  return info;
}

return {
  boot,
};
})();

/* ---------- app/barrido.js ---------- */
const mod_app_barrido = (function () {
/* Traducido de Lua por scripts/build-client.mjs — no editar a mano. */
/* Chunk: barrido.lua */
function main(H, _$a) {
const _$t = [];
H.at(15); H.tick();
_$t[0] = H.list([false], null);
let tocando = _$t[0][0] ?? null;
H.at(16); H.tick();
_$t[1] = H.list([null], null);
let ultima = _$t[1][0] ?? null;
H.at(18); H.tick();
let cuerda_en = H.fn("?", (_$a) => {
  const _$t = [];
  const x = _$a[0] ?? null;
  const y = _$a[1] ?? null;
  H.at(19); H.tick();
  _$t[0] = H.list([], H.call(H.index(H.getGlobal("dom"), "point", 0, " (global 'dom')"), H.list([x, y], null), " (field 'point')"));
  let punto = _$t[0][0] ?? null;
  H.tick();
  if (H.truthy(H.eq(punto, null))) {
    {
      H.at(20); H.tick();
      return H.list([null], null);
    }
  }
  H.at(21); H.tick();
  return H.list([], H.method(punto, "closest", H.list([".qin-hit"], null)));
    return [];});
H.at(24); H.tick();
let sonar = H.fn("?", (_$a) => {
  const _$t = [];
  const el = _$a[0] ?? null;
  H.at(25); H.tick();
  _$t[0] = H.list([], H.method(el, "attr", H.list(["href"], null)));
  let pista = _$t[0][0] ?? null;
  H.tick();
  if (H.truthy(!H.eq(H.one(H.call(H.getGlobal("type"), H.list([pista], null), " (global 'type')")), "string"))) {
    {
      H.at(26); H.tick();
      return [];
    }
  }
  H.at(27); H.tick();
  H.call(H.index(H.getGlobal("sound"), "play", 0, " (global 'sound')"), H.list([pista], null), " (field 'play')");
  H.at(29); H.tick();
  H.method(el, "addClass", H.list(["sonando"], null));
  H.at(30); H.tick();
  H.call(H.index(H.getGlobal("timer"), "after", 0, " (global 'timer')"), H.list([320n, H.fn("?", (_$a) => {
  const _$t = [];
  H.at(30); H.tick();
  H.method(el, "removeClass", H.list(["sonando"], null));
    return [];})], null), " (field 'after')");
    return [];});
H.at(33); H.tick();
H.call(H.index(H.getGlobal("dom"), "on", 0, " (global 'dom')"), H.list([H.one(H.call(H.index(H.getGlobal("dom"), "body", 0, " (global 'dom')"), [], " (field 'body')")), "pointerdown", H.fn("?", (_$a) => {
  const _$t = [];
  const ev = _$a[0] ?? null;
  H.at(34); H.tick();
  _$t[0] = H.list([], H.call(cuerda_en, H.list([H.index(ev, "x", 0, " (local 'ev')"), H.index(ev, "y", 0, " (local 'ev')")], null), " (local 'cuerda_en')"));
  let el$ = _$t[0][0] ?? null;
  H.tick();
  if (H.truthy(H.eq(el$, null))) {
    {
      H.at(35); H.tick();
      return [];
    }
  }
  H.at(36); H.tick();
  _$t[1] = H.list([true], null);
  tocando = _$t[1][0] ?? null;
  H.at(37); H.tick();
  _$t[2] = H.list([el$], null);
  ultima = _$t[2][0] ?? null;
  H.at(38); H.tick();
  H.call(sonar, H.list([el$], null), " (local 'sonar')");
  H.at(40); H.tick();
  H.method(ev, "prevent", []);
    return [];})], null), " (field 'on')");
H.at(43); H.tick();
H.call(H.index(H.getGlobal("dom"), "on", 0, " (global 'dom')"), H.list([H.one(H.call(H.index(H.getGlobal("dom"), "body", 0, " (global 'dom')"), [], " (field 'body')")), "pointermove", H.fn("?", (_$a) => {
  const _$t = [];
  const ev$ = _$a[0] ?? null;
  H.tick();
  if (H.truthy(H.unary("not", tocando))) {
    {
      H.at(44); H.tick();
      return [];
    }
  }
  H.at(45); H.tick();
  _$t[0] = H.list([], H.call(cuerda_en, H.list([H.index(ev$, "x", 0, " (local 'ev')"), H.index(ev$, "y", 0, " (local 'ev')")], null), " (local 'cuerda_en')"));
  let el$$ = _$t[0][0] ?? null;
  H.tick();
  if (H.truthy((_$t[1] = H.eq(el$$, null), H.truthy(_$t[1]) ? _$t[1] : H.eq(el$$, ultima)))) {
    {
      H.at(46); H.tick();
      return [];
    }
  }
  H.at(47); H.tick();
  _$t[2] = H.list([el$$], null);
  ultima = _$t[2][0] ?? null;
  H.at(48); H.tick();
  H.call(sonar, H.list([el$$], null), " (local 'sonar')");
    return [];})], null), " (field 'on')");
H.at(51); H.tick();
let soltar = H.fn("?", (_$a) => {
  const _$t = [];
  H.at(52); H.tick();
  _$t[0] = H.list([false], null);
  tocando = _$t[0][0] ?? null;
  H.at(53); H.tick();
  _$t[1] = H.list([null], null);
  ultima = _$t[1][0] ?? null;
    return [];});
H.at(56); H.tick();
H.call(H.index(H.getGlobal("dom"), "on", 0, " (global 'dom')"), H.list([H.one(H.call(H.index(H.getGlobal("dom"), "body", 0, " (global 'dom')"), [], " (field 'body')")), "pointerup", soltar], null), " (field 'on')");
H.at(57); H.tick();
H.call(H.index(H.getGlobal("dom"), "on", 0, " (global 'dom')"), H.list([H.one(H.call(H.index(H.getGlobal("dom"), "body", 0, " (global 'dom')"), [], " (field 'body')")), "pointercancel", soltar], null), " (field 'on')");
H.at(62); H.tick();
H.call(H.index(H.getGlobal("win"), "on", 0, " (global 'win')"), H.list(["blur", soltar], null), " (field 'on')");
H.at(65); H.tick();
H.call(H.index(H.getGlobal("dom"), "on", 0, " (global 'dom')"), H.list([H.one(H.call(H.index(H.getGlobal("dom"), "body", 0, " (global 'dom')"), [], " (field 'body')")), "click", H.fn("?", (_$a) => {
  const _$t = [];
  const ev$$ = _$a[0] ?? null;
  H.tick();
  if (H.truthy(H.unary("not", tocando))) {
    {
      H.at(66); H.tick();
      return [];
    }
  }
  H.at(67); H.tick();
  _$t[0] = H.list([H.index(ev$$, "target", 0, " (local 'ev')")], null);
  let destino = _$t[0][0] ?? null;
  H.tick();
  if (H.truthy((_$t[1] = destino, H.truthy(_$t[1]) ? H.one(H.method(destino, "closest", H.list([".qin-hit"], null))) : _$t[1]))) {
    {
      H.at(68); H.tick();
      H.method(ev$$, "prevent", []);
    }
  }
    return [];})], null), " (field 'on')");
  return [];
}

return {
  main,
};
})();

/* ---------- app/partitura.js ---------- */
const mod_app_partitura = (function () {
/* Traducido de Lua por scripts/build-client.mjs — no editar a mano. */
/* Chunk: partitura.lua */
function main(H, _$a) {
const _$t = [];
H.at(16); H.tick();
_$t[0] = H.list([700n], null);
let DUR = _$t[0][0] ?? null;
H.at(17); H.tick();
_$t[1] = H.list([120n], null);
let aires = _$t[1][0] ?? null;
H.at(19); H.tick();
_$t[2] = H.list([null], null);
let activo = _$t[2][0] ?? null;
H.at(21); H.tick();
let Botones = H.fn("?", (_$a) => {
  const _$t = [];
  H.at(22); H.tick();
  return H.list([], H.call(H.index(H.getGlobal("dom"), "all", 0, " (global 'dom')"), H.list([".pplay"], null), " (field 'all')"));
    return [];});
H.at(25); H.tick();
let parar = H.fn("?", (_$a) => {
  const _$t = [];
  H.tick();
  if (H.truthy(!H.eq(activo, null))) {
    {
      H.at(27); H.tick();
      H.call(H.index(H.getGlobal("timer"), "clear", 0, " (global 'timer')"), H.list([H.index(activo, "tiempo", 0, " (local 'activo')")], null), " (field 'clear')");
      H.at(28); H.tick();
      _$t[0] = H.list([null], null);
      activo = _$t[0][0] ?? null;
    }
  }
  H.at(30); H.tick();
  {
    _$t[1] = H.list([], H.call(H.getGlobal("ipairs"), H.list([], H.call(Botones, [], " (local 'Botones')")), " (global 'ipairs')"));
    _$t[2] = _$t[1][0] ?? null, _$t[3] = _$t[1][1] ?? null, _$t[4] = _$t[1][2] ?? null;
    for (;;) {
      H.tick();
      _$t[5] = H.call(_$t[2], [_$t[3], _$t[4]]);
      _$t[6] = _$t[5][0] ?? null;
      if (_$t[6] === null) break;
      _$t[4] = _$t[6];
      const _ = _$t[6];
      const boton = _$t[5][1] ?? null;
      H.at(31); H.tick();
      _$t[7] = boton;
      _$t[8] = "text";
      _$t[9] = H.list(["Sonar"], null);
      H.setIndex(_$t[7], _$t[8], _$t[9][0] ?? null);
      H.at(32); H.tick();
      H.method(boton, "removeClass", H.list(["playing"], null));
    }
  }
    return [];});
H.at(36); H.tick();
let reproducir = H.fn("?", (_$a) => {
  const _$t = [];
  const bloque = _$a[0] ?? null;
  const boton$ = _$a[1] ?? null;
  H.at(37); H.tick();
  _$t[0] = H.list([], H.method(bloque, "all", H.list([".sn"], null)));
  let notas = _$t[0][0] ?? null;
  H.at(38); H.tick();
  _$t[1] = H.list([H.unary("#", notas)], null);
  let total = _$t[1][0] ?? null;
  H.tick();
  if (H.truthy(H.eq(total, 0n))) {
    {
      H.at(39); H.tick();
      return [];
    }
  }
  H.at(40); H.tick();
  _$t[2] = H.list([1n], null);
  let i = _$t[2][0] ?? null;
  H.at(42); H.tick();
  let paso = H.fn("?", (_$a) => {
  const _$t = [];
  H.tick();
  if (H.truthy(H.eq(activo, null))) {
    {
      H.at(43); H.tick();
      return [];
    }
  }
  H.tick();
  if (H.truthy(H.lt(total, i))) {
    {
      H.at(46); H.tick();
      H.call(parar, [], " (local 'parar')");
      H.at(47); H.tick();
      return [];
    }
  }
  H.at(49); H.tick();
  _$t[0] = H.list([H.index(notas, i, 0, " (local 'notas')")], null);
  let nota = _$t[0][0] ?? null;
  H.at(50); H.tick();
  _$t[1] = H.list([H.arith("+", i, 1n)], null);
  i = _$t[1][0] ?? null;
  H.at(51); H.tick();
  H.method(nota, "focus", []);
  H.at(52); H.tick();
  H.method(nota, "scroll", []);
  H.at(53); H.tick();
  _$t[2] = H.list([], H.method(nota, "attr", H.list(["href"], null)));
  let pista = _$t[2][0] ?? null;
  H.tick();
  if (H.truthy(H.eq(H.one(H.call(H.getGlobal("type"), H.list([pista], null), " (global 'type')")), "string"))) {
    {
      H.at(54); H.tick();
      H.call(H.index(H.getGlobal("sound"), "play", 0, " (global 'sound')"), H.list([pista], null), " (field 'play')");
    }
  }
  H.at(55); H.tick();
  _$t[3] = activo;
  _$t[4] = "tiempo";
  _$t[5] = H.list([], H.call(H.index(H.getGlobal("timer"), "after", 0, " (global 'timer')"), H.list([DUR, paso], null), " (field 'after')"));
  H.setIndex(_$t[3], _$t[4], _$t[5][0] ?? null);
    return [];});
  H.at(58); H.tick();
  H.call(parar, [], " (local 'parar')");
  H.at(59); H.tick();
  _$t[3] = H.list([H.mkTable([], null, [["bloque", bloque], ["tiempo", 0n]])], null);
  activo = _$t[3][0] ?? null;
  H.at(60); H.tick();
  _$t[4] = boton$;
  _$t[5] = "text";
  _$t[6] = H.list(["Parar"], null);
  H.setIndex(_$t[4], _$t[5], _$t[6][0] ?? null);
  H.at(61); H.tick();
  H.method(boton$, "addClass", H.list(["playing"], null));
  H.at(63); H.tick();
  _$t[7] = activo;
  _$t[8] = "tiempo";
  _$t[9] = H.list([], H.call(H.index(H.getGlobal("timer"), "after", 0, " (global 'timer')"), H.list([aires, paso], null), " (field 'after')"));
  H.setIndex(_$t[7], _$t[8], _$t[9][0] ?? null);
    return [];});
H.at(66); H.tick();
H.call(H.index(H.getGlobal("dom"), "ready", 0, " (global 'dom')"), H.list([H.fn("?", (_$a) => {
  const _$t = [];
  H.at(67); H.tick();
  {
    _$t[0] = H.list([], H.call(H.getGlobal("ipairs"), H.list([], H.call(Botones, [], " (local 'Botones')")), " (global 'ipairs')"));
    _$t[1] = _$t[0][0] ?? null, _$t[2] = _$t[0][1] ?? null, _$t[3] = _$t[0][2] ?? null;
    for (;;) {
      H.tick();
      _$t[4] = H.call(_$t[1], [_$t[2], _$t[3]]);
      _$t[5] = _$t[4][0] ?? null;
      if (_$t[5] === null) break;
      _$t[3] = _$t[5];
      const _$ = _$t[5];
      const boton$$ = _$t[4][1] ?? null;
      H.at(68); H.tick();
      _$t[6] = H.list([], H.method(boton$$, "attr", H.list(["data-pieza"], null)));
      let id = _$t[6][0] ?? null;
      H.tick();
      if (H.truthy(!H.eq(H.one(H.call(H.getGlobal("type"), H.list([id], null), " (global 'type')")), "string"))) {
        {
          H.at(70); H.tick();
          _$t[7] = boton$$;
          _$t[8] = "disabled";
          _$t[9] = H.list([true], null);
          H.setIndex(_$t[7], _$t[8], _$t[9][0] ?? null);
        }
      } else {
        {
          H.at(72); H.tick();
          _$t[10] = H.list([], H.call(H.index(H.getGlobal("dom"), "query", 0, " (global 'dom')"), H.list([H.concat(".piece-", id)], null), " (field 'query')"));
          let bloque$ = _$t[10][0] ?? null;
          H.tick();
          if (H.truthy(H.eq(bloque$, null))) {
            {
              H.at(74); H.tick();
              _$t[11] = boton$$;
              _$t[12] = "disabled";
              _$t[13] = H.list([true], null);
              H.setIndex(_$t[11], _$t[12], _$t[13][0] ?? null);
            }
          } else {
            {
              H.at(76); H.tick();
              H.method(boton$$, "on", H.list(["click", H.fn("?", (_$a) => {
  const _$t = [];
  const ev = _$a[0] ?? null;
  H.at(77); H.tick();
  H.method(ev, "prevent", []);
  H.tick();
  if (H.truthy((_$t[0] = !H.eq(activo, null), H.truthy(_$t[0]) ? H.eq(H.index(activo, "bloque", 0, " (local 'activo')"), bloque$) : _$t[0]))) {
    {
      H.at(79); H.tick();
      H.call(parar, [], " (local 'parar')");
    }
  } else {
    {
      H.at(81); H.tick();
      H.call(reproducir, H.list([bloque$, boton$$], null), " (local 'reproducir')");
    }
  }
    return [];})], null));
            }
          }
        }
      }
    }
  }
    return [];})], null), " (field 'ready')");
H.at(90); H.tick();
H.call(H.index(H.getGlobal("win"), "on", 0, " (global 'win')"), H.list(["keydown", H.fn("?", (_$a) => {
  const _$t = [];
  const ev$ = _$a[0] ?? null;
  H.tick();
  if (H.truthy((_$t[0] = H.eq(H.index(ev$, "key", 0, " (local 'ev')"), "Escape"), H.truthy(_$t[0]) ? !H.eq(activo, null) : _$t[0]))) {
    {
      H.at(91); H.tick();
      H.call(parar, [], " (local 'parar')");
    }
  }
    return [];})], null), " (field 'on')");
H.at(99); H.tick();
H.call(H.index(H.getGlobal("win"), "on", 0, " (global 'win')"), H.list(["visibilitychange", H.fn("?", (_$a) => {
  const _$t = [];
  H.tick();
  if (H.truthy((_$t[0] = H.one(H.call(H.index(H.getGlobal("dom"), "hidden", 0, " (global 'dom')"), [], " (field 'hidden')")), H.truthy(_$t[0]) ? !H.eq(activo, null) : _$t[0]))) {
    {
      H.at(100); H.tick();
      H.call(parar, [], " (local 'parar')");
    }
  }
    return [];})], null), " (field 'on')");
  return [];
}

return {
  main,
};
})();

/* ---------- app/teclas.js ---------- */
const mod_app_teclas = (function () {
/* Traducido de Lua por scripts/build-client.mjs — no editar a mano. */
/* Chunk: teclas.lua */
function main(H, _$a) {
const _$t = [];
H.at(13); H.tick();
_$t[0] = H.list([1n], null);
let cuerda = _$t[0][0] ?? null;
H.at(14); H.tick();
_$t[1] = H.list([4n], null);
let punto = _$t[1][0] ?? null;
H.at(21); H.tick();
let guardar = H.fn("?", (_$a) => {
  const _$t = [];
  H.at(22); H.tick();
  H.call(H.index(H.getGlobal("store"), "set", 0, " (global 'store')"), H.list(["qin.cuerda"], H.call(H.getGlobal("tostring"), H.list([cuerda], null), " (global 'tostring')")), " (field 'set')");
  H.at(23); H.tick();
  H.call(H.index(H.getGlobal("store"), "set", 0, " (global 'store')"), H.list(["qin.punto"], H.call(H.getGlobal("tostring"), H.list([punto], null), " (global 'tostring')")), " (field 'set')");
    return [];});
H.at(26); H.tick();
let recuperar = H.fn("?", (_$a) => {
  const _$t = [];
  H.at(27); H.tick();
  _$t[0] = H.list([], H.call(H.getGlobal("tonumber"), H.list([], H.call(H.index(H.getGlobal("store"), "get", 0, " (global 'store')"), H.list(["qin.cuerda"], null), " (field 'get')")), " (global 'tonumber')"));
  let s = _$t[0][0] ?? null;
  H.tick();
  if (H.truthy((_$t[1] = (_$t[2] = !H.eq(s, null), H.truthy(_$t[2]) ? H.le(1n, s) : _$t[2]), H.truthy(_$t[1]) ? H.le(s, 7n) : _$t[1]))) {
    {
      H.at(28); H.tick();
      _$t[3] = H.list([], H.call(H.index(H.getGlobal("math"), "floor", 0, " (global 'math')"), H.list([s], null), " (field 'floor')"));
      cuerda = _$t[3][0] ?? null;
    }
  }
  H.at(29); H.tick();
  _$t[4] = H.list([], H.call(H.getGlobal("tonumber"), H.list([], H.call(H.index(H.getGlobal("store"), "get", 0, " (global 'store')"), H.list(["qin.punto"], null), " (field 'get')")), " (global 'tonumber')"));
  let p = _$t[4][0] ?? null;
  H.tick();
  if (H.truthy((_$t[5] = (_$t[6] = !H.eq(p, null), H.truthy(_$t[6]) ? H.le(1n, p) : _$t[6]), H.truthy(_$t[5]) ? H.le(p, 7n) : _$t[5]))) {
    {
      H.at(30); H.tick();
      _$t[7] = H.list([], H.call(H.index(H.getGlobal("math"), "floor", 0, " (global 'math')"), H.list([p], null), " (field 'floor')"));
      punto = _$t[7][0] ?? null;
    }
  }
  H.at(31); H.tick();
  _$t[8] = H.list([], H.call(H.index(H.getGlobal("dom"), "query", 0, " (global 'dom')"), H.list([".qin-estado"], null), " (field 'query')"));
  let letrero = _$t[8][0] ?? null;
  H.tick();
  if (H.truthy(!H.eq(letrero, null))) {
    {
      H.at(32); H.tick();
      _$t[9] = letrero;
      _$t[10] = "text";
      _$t[11] = H.list([H.concat(H.one(H.call(H.getGlobal("tostring"), H.list([cuerda], null), " (global 'tostring')")), H.concat(" \xc2\xb7 ", H.one(H.call(H.getGlobal("tostring"), H.list([punto], null), " (global 'tostring')"))))], null);
      H.setIndex(_$t[9], _$t[10], _$t[11][0] ?? null);
    }
  }
    return [];});
H.at(35); H.tick();
let pista = H.fn("?", (_$a) => {
  const _$t = [];
  const s$ = _$a[0] ?? null;
  const p$ = _$a[1] ?? null;
  H.at(36); H.tick();
  return H.list([H.concat("audio/qin-", H.concat(H.one(H.call(H.getGlobal("tostring"), H.list([s$], null), " (global 'tostring')")), H.concat("-", H.concat(H.one(H.call(H.getGlobal("tostring"), H.list([p$], null), " (global 'tostring')")), ".wav"))))], null);
    return [];});
H.at(39); H.tick();
let tocar = H.fn("?", (_$a) => {
  const _$t = [];
  const s$$ = _$a[0] ?? null;
  const p$$ = _$a[1] ?? null;
  H.at(40); H.tick();
  H.call(guardar, [], " (local 'guardar')");
  H.at(41); H.tick();
  H.call(H.index(H.getGlobal("sound"), "play", 0, " (global 'sound')"), H.list([], H.call(pista, H.list([s$$, p$$], null), " (local 'pista')")), " (field 'play')");
  H.at(43); H.tick();
  _$t[0] = H.list([], H.call(H.index(H.getGlobal("dom"), "query", 0, " (global 'dom')"), H.list([H.concat(".qin-hit.qs", H.concat(H.one(H.call(H.getGlobal("tostring"), H.list([s$$], null), " (global 'tostring')")), H.concat(".qp", H.one(H.call(H.getGlobal("tostring"), H.list([p$$], null), " (global 'tostring')")))))], null), " (field 'query')"));
  let hit = _$t[0][0] ?? null;
  H.tick();
  if (H.truthy(!H.eq(hit, null))) {
    {
      H.at(45); H.tick();
      H.method(hit, "addClass", H.list(["sonando"], null));
      H.at(46); H.tick();
      H.call(H.index(H.getGlobal("timer"), "after", 0, " (global 'timer')"), H.list([320n, H.fn("?", (_$a) => {
  const _$t = [];
  H.at(46); H.tick();
  H.method(hit, "removeClass", H.list(["sonando"], null));
    return [];})], null), " (field 'after')");
    }
  }
  H.at(48); H.tick();
  _$t[1] = H.list([], H.call(H.index(H.getGlobal("dom"), "query", 0, " (global 'dom')"), H.list([".qin-estado"], null), " (field 'query')"));
  let letrero$ = _$t[1][0] ?? null;
  H.tick();
  if (H.truthy(!H.eq(letrero$, null))) {
    {
      H.at(50); H.tick();
      _$t[2] = letrero$;
      _$t[3] = "text";
      _$t[4] = H.list([H.concat(H.one(H.call(H.getGlobal("tostring"), H.list([s$$], null), " (global 'tostring')")), H.concat(" \xc2\xb7 ", H.one(H.call(H.getGlobal("tostring"), H.list([p$$], null), " (global 'tostring')"))))], null);
      H.setIndex(_$t[2], _$t[3], _$t[4][0] ?? null);
    }
  }
    return [];});
H.at(54); H.tick();
H.call(H.index(H.getGlobal("dom"), "ready", 0, " (global 'dom')"), H.list([H.fn("?", (_$a) => {
  const _$t = [];
  H.at(55); H.tick();
  H.call(recuperar, [], " (local 'recuperar')");
  H.at(56); H.tick();
  H.call(H.index(H.getGlobal("win"), "on", 0, " (global 'win')"), H.list(["keydown", H.fn("?", (_$a) => {
  const _$t = [];
  const ev = _$a[0] ?? null;
  H.at(57); H.tick();
  _$t[0] = H.list([H.index(ev, "key", 0, " (local 'ev')")], null);
  let k = _$t[0][0] ?? null;
  H.tick();
  if (H.truthy((_$t[1] = H.eq(k, null), H.truthy(_$t[1]) ? _$t[1] : H.eq(k, "")))) {
    {
      H.at(58); H.tick();
      return [];
    }
  }
  H.at(60); H.tick();
  _$t[2] = H.list([H.index(ev, "target", 0, " (local 'ev')")], null);
  let destino = _$t[2][0] ?? null;
  H.tick();
  if (H.truthy((_$t[3] = destino, H.truthy(_$t[3]) ? H.eq(H.index(destino, "tag", 0, " (local 'destino')"), "input") : _$t[3]))) {
    {
      H.at(61); H.tick();
      return [];
    }
  }
  H.tick();
  if (H.truthy((_$t[4] = destino, H.truthy(_$t[4]) ? H.eq(H.index(destino, "tag", 0, " (local 'destino')"), "textarea") : _$t[4]))) {
    {
      H.at(62); H.tick();
      return [];
    }
  }
  H.at(64); H.tick();
  _$t[5] = H.list([], H.call(H.getGlobal("tonumber"), H.list([k], null), " (global 'tonumber')"));
  let n = _$t[5][0] ?? null;
  H.tick();
  if (H.truthy((_$t[6] = (_$t[7] = !H.eq(n, null), H.truthy(_$t[7]) ? H.le(1n, n) : _$t[7]), H.truthy(_$t[6]) ? H.le(n, 7n) : _$t[6]))) {
    {
      H.at(66); H.tick();
      _$t[8] = H.list([], H.call(H.index(H.getGlobal("math"), "floor", 0, " (global 'math')"), H.list([n], null), " (field 'floor')"));
      cuerda = _$t[8][0] ?? null;
      H.at(67); H.tick();
      H.call(tocar, H.list([cuerda, punto], null), " (local 'tocar')");
      H.at(68); H.tick();
      H.method(ev, "prevent", []);
      H.at(69); H.tick();
      return [];
    }
  }
  H.tick();
  if (H.truthy((_$t[9] = H.eq(k, "q"), H.truthy(_$t[9]) ? _$t[9] : H.eq(k, "Q")))) {
    {
      H.tick();
      if (H.truthy(H.lt(1n, punto))) {
        {
          H.at(72); H.tick();
          _$t[10] = H.list([H.arith("-", punto, 1n)], null);
          punto = _$t[10][0] ?? null;
        }
      }
      H.at(73); H.tick();
      H.call(tocar, H.list([cuerda, punto], null), " (local 'tocar')");
      H.at(74); H.tick();
      H.method(ev, "prevent", []);
    }
  } else if (H.truthy((_$t[11] = H.eq(k, "w"), H.truthy(_$t[11]) ? _$t[11] : H.eq(k, "W")))) {
    {
      H.tick();
      if (H.truthy(H.lt(punto, 7n))) {
        {
          H.at(76); H.tick();
          _$t[12] = H.list([H.arith("+", punto, 1n)], null);
          punto = _$t[12][0] ?? null;
        }
      }
      H.at(77); H.tick();
      H.call(tocar, H.list([cuerda, punto], null), " (local 'tocar')");
      H.at(78); H.tick();
      H.method(ev, "prevent", []);
    }
  } else if (H.truthy((_$t[13] = (_$t[14] = H.eq(k, " "), H.truthy(_$t[14]) ? !H.eq(destino, null) : _$t[14]), H.truthy(_$t[13]) ? H.eq(H.one(H.method(destino, "closest", H.list([".qin"], null))), null) : _$t[13]))) {
    {
      H.at(81); H.tick();
      H.call(tocar, H.list([cuerda, punto], null), " (local 'tocar')");
      H.at(82); H.tick();
      H.method(ev, "prevent", []);
    }
  }
    return [];})], null), " (field 'on')");
    return [];})], null), " (field 'ready')");
  return [];
}

return {
  main,
};
})();

/* ---------- page.js ---------- */
/* la entrada: no exporta nada, arranca los programas */
(function () {
/* Generado por scripts/build-client.mjs — no editar a mano. */
const { boot } = mod_rt_boot;
const { main: p0 } = mod_app_barrido;
const { main: p1 } = mod_app_partitura;
const { main: p2 } = mod_app_teclas;
boot([
  { name: "barrido", main: p0 },
  { name: "partitura", main: p1 },
  { name: "teclas", main: p2 },
]);
})();

})();
