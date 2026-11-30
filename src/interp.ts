/**
 * Intérprete de Lua 5.4.
 *
 * Sentencias y expresiones son generadores (`yield*`), de modo que
 * `coroutine.yield` puede suspender la pila entera y `resume` continuarla.
 * Así corrutinas, `pcall` y metamétodos se comportan como en el intérprete
 * oficial.
 *
 * Los errores de Lua viajan como `LuaError`, con el valor del error (que puede
 * ser cualquier valor Lua) en `.value`.
 */

import { LuaError, toBytes } from "./lexer.ts";
import { parse } from "./parser.ts";
import type { Expr, Stat } from "./parser.ts";
import {
  type LuaFunction,
  type LuaTable,
  type LuaValue,
  Scope,
  LuaTable,
  LuaThread,
  intVal,
  isFunction,
  isInteger,
  isTable,
  isThread,
  MAX_INT,
  MIN_INT,
} from "./luaValues.ts";
import {
  ARITH_META,
  floatArith,
  intArith,
  isNum,
  numCompare,
  numEq,
  concatStr,
} from "./luaOps.ts";
import { numToStr, strToNum, strToNumLoose } from "./luaNum.ts";
import { installStdlib } from "./stdlib.ts";

export { LuaError } from "./lexer.ts";
export { LuaTable, LuaThread, Scope } from "./luaValues.ts";
export type { LuaValue, LuaFunction, ThreadStatus } from "./luaValues.ts";

export type Gen<T> = Generator<LuaValue[], LuaValue[], T>;

type Signal =
  | null
  | { k: "break" }
  | { k: "goto"; label: string; line: number }
  | { k: "return"; v: LuaValue[] };

const BREAK: Signal = { k: "break" };

export class LuaExit extends Error {
  code: number;
  constructor(code = 0) {
    super(`exit(${code})`);
    this.code = code;
  }
}

interface Frame {
  name: string;
  source?: string;
  line?: number;
}

export class Interpreter {
  globals: LuaTable;
  out: string[] = [];
  warnings: string[] = [];
  env: Record<string, string | undefined> = {};
  maxSteps = 60_000_000;
  steps = 0;
  tableSeq = 0;
  stringMeta: LuaTable | null = null;
  /** La tabla `string`, consultada al indexar una cadena. */
  stringMethods: LuaTable | null = null;
  mainThread: LuaThread;
  current: LuaThread;
  frames: Frame[] = [];
  depth = 0;
  maxDepth = 220;
  loader: ((name: string) => string | null) | null = null;
  packageLoaded: LuaTable | null = null;
  /** Registro de la librería estándar (metatablas de tipos). */
  registry: LuaTable;
  clockStart = Date.now();
  /** Línea de la sentencia en curso, para los mensajes de error. */
  currentLine = 0;
  /** Nombre legible del chunk en curso. */
  currentSource = "?";
  /** Ámbito raíz: las globales viven en `globals`, no en el mapa del ámbito. */
  rootScope: Scope;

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

  private tick() {
    if (++this.steps > this.maxSteps) throw new LuaError("script ran too long");
  }

  newTable(arr: LuaValue[] = []): LuaTable {
    const t = new LuaTable(++this.tableSeq);
    t.arr = arr;
    return t;
  }

  tableFrom(entries: Record<string, LuaValue>): LuaTable {
    const t = this.newTable();
    for (const [k, v] of Object.entries(entries)) t.rawset(k, v);
    return t;
  }

  truthy(v: LuaValue): boolean {
    return !(v === null || v === false);
  }

  typeName(v: LuaValue): string {
    if (v === null) return "nil";
    if (typeof v === "boolean") return "boolean";
    if (typeof v === "number" || typeof v === "bigint") return "number";
    if (typeof v === "string") return "string";
    if (isTable(v)) return "table";
    if (isThread(v)) return "thread";
    if (isFunction(v)) return "function";
    return "userdata";
  }

  toStr(v: LuaValue): string {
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

  toNum(v: LuaValue): number {
    if (typeof v === "number") return v;
    if (typeof v === "bigint") return Number(v);
    if (typeof v === "string") {
      const n = strToNumLoose(v);
      if (n !== null) return Number(n);
    }
    throw new LuaError(`attempt to perform arithmetic on a ${this.typeName(v)} value`);
  }

  toInteger(v: LuaValue): bigint {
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

  optNumber(v: LuaValue): number | null {
    if (typeof v === "number") return v;
    if (typeof v === "bigint") return Number(v);
    if (typeof v === "string") {
      const n = strToNum(v);
      return n === null ? null : Number(n);
    }
    return null;
  }

  // ----------------------------------------------------------- metatablas

  metaOf(v: LuaValue, event: string): LuaValue {
    let meta: LuaTable | null = null;
    if (isTable(v)) meta = v.meta;
    else if (typeof v === "string") meta = this.stringMeta;
    return meta ? meta.rawget(event) : null;
  }

  getMetatable(v: LuaValue): LuaTable | null {
    if (isTable(v)) return v.meta;
    if (typeof v === "string") return this.stringMeta;
    return null;
  }

  // -------------------------------------------------------------- índices

  /** Descripción del origen de un valor, como el `(local 'x')` de Lua. */
  private originHint(node: Expr | null, sc: Scope | null): string {
    if (!node || !sc) return "";
    if (node.k === "var") {
      return sc.isLocal(node.name)
        ? ` (local '${node.name}')`
        : ` (global '${node.name}')`;
    }
    if (node.k === "index") {
      if (node.key.k === "string") return ` (field '${node.key.v}')`;
      const obj = node.obj;
      if (obj.k === "var") return ` (field '${obj.name}')`;
    }
    return "";
  }

  index(obj: LuaValue, key: LuaValue, depth = 0, hint = ""): LuaValue {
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

  setIndex(obj: LuaValue, key: LuaValue, value: LuaValue, depth = 0): void {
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

  length(v: LuaValue): bigint {
    if (typeof v === "string") return BigInt(v.length);
    if (isTable(v)) {
      const mm = this.metaOf(v, "__len");
      if (mm !== null) return this.toInteger(this.callValue(mm, [v])[0] ?? null);
      return BigInt(v.len());
    }
    throw new LuaError(`attempt to get length of a ${this.typeName(v)} value`);
  }

  // ------------------------------------------------------------ operadores

  eq(a: LuaValue, b: LuaValue): boolean {
    if (a === b) return true;
    if (isNum(a) && isNum(b)) return numEq(a, b);
    if (isTable(a) && isTable(b)) {
      const mm = this.metaOf(a, "__eq") ?? this.metaOf(b, "__eq");
      if (mm !== null) return this.truthy(this.callValue(mm, [a, b])[0] ?? null);
    }
    return false;
  }

  lt(a: LuaValue, b: LuaValue): boolean {
    const ord = rawCompare(a, b);
    if (ord !== null) return ord < 0;
    const mm = this.metaOf(a, "__lt") ?? this.metaOf(b, "__lt");
    if (mm !== null) return this.truthy(this.callValue(mm, [a, b])[0] ?? null);
    throw new LuaError(`attempt to compare ${this.typeName(a)} with ${this.typeName(b)}`);
  }

  le(a: LuaValue, b: LuaValue): boolean {
    const ord = rawCompare(a, b);
    if (ord !== null) return ord <= 0;
    const mm = this.metaOf(a, "__le") ?? this.metaOf(b, "__le");
    if (mm !== null) return this.truthy(this.callValue(mm, [a, b])[0] ?? null);
    const ltmm = this.metaOf(a, "__lt") ?? this.metaOf(b, "__lt");
    if (ltmm !== null) return !this.truthy(this.callValue(ltmm, [b, a])[0] ?? null);
    throw new LuaError(`attempt to compare ${this.typeName(a)} with ${this.typeName(b)}`);
  }

  concat(a: LuaValue, b: LuaValue): LuaValue {
    const sa = concatStr(a);
    const sb = concatStr(b);
    if (sa !== null && sb !== null) return sa + sb;
    const mm = this.metaOf(a, "__concat") ?? this.metaOf(b, "__concat");
    if (mm !== null) return this.callValue(mm, [a, b])[0] ?? null;
    const bad = sa === null ? a : b;
    throw new LuaError(`attempt to concatenate a ${this.typeName(bad)} value`);
  }

  /** Prefijo `chunk:línea: ` del punto actual, para `error` y `assert`. */
  errorPrefix(): string {
    return `${this.currentSource}:${this.currentLine || 1}: `;
  }

  /** Añade `nombre:línea:` a un error de runtime, como `luaG_runerror`. */
  atError(err: unknown): unknown {
    if (!(err instanceof LuaError)) return err;
    if (err.atPosition || err.line !== 0) return err;
    const where = this.currentSource;
    err.message = `${where}:${this.currentLine || 1}: ${err.message}`;
    err.line = this.currentLine || 1;
    err.atPosition = true;
    return err;
  }

  arith(op: string, a: LuaValue, b: LuaValue): LuaValue {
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

  private arithMeta(op: string, a: LuaValue, b: LuaValue): LuaValue {
    const event = ARITH_META[op];
    const mm = event ? (this.metaOf(a, event) ?? this.metaOf(b, event)) : null;
    if (mm !== null) return this.callValue(mm, [a, b])[0] ?? null;
    const bad = this.optNumber(a) === null && typeof a !== "string" ? a : b;
    throw new LuaError(`attempt to perform arithmetic on a ${this.typeName(bad)} value`);
  }

  unary(op: string, v: LuaValue): LuaValue {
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

  callValue(fn: LuaValue, args: LuaValue[]): LuaValue[] {
    const g = this.apply(fn, args);
    const r = g.next();
    if (!r.done) throw new LuaError("attempt to yield across a C-call boundary");
    return r.value;
  }

  *apply(fn: LuaValue, args: LuaValue[], hint = ""): Gen<LuaValue[]> {
    try {
      return yield* this.applyInner(fn, args, hint);
    } catch (err) {
      if (isFunction(fn) && fn.kind === "native") throw err;
      throw this.atError(err);
    }
  }

  *applyInner(fn: LuaValue, args: LuaValue[], hint = ""): Gen<LuaValue[]> {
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
      if (fn.kind === "native") return yield* fn.native!(args);
      const scope = new Scope(fn.closure ?? this.rootScope);
      const params = fn.params ?? [];
      for (let i = 0; i < params.length; i++) scope.declare(params[i], args[i] ?? null);
      if (fn.vararg) scope.varargs = args.slice(params.length);
      const sig = yield* this.execBlock(fn.body ?? [], scope);
      if (sig && sig.k === "return") return sig.v;
      if (sig && sig.k === "goto") {
        throw new LuaError(`no visible label '${sig.label}' for <goto>`);
      }
      return [];
    } finally {
      this.depth--;
      this.frames.pop();
    }
  }

  // ------------------------------------------------------------ sentencias

  /**
   * Llama a `__close` de las locales `<close>` del ámbito, en orden inverso.
   * `err` es el error en curso (o null si la salida es normal), como en Lua.
   */
  *closeScope(sc: Scope, err: LuaValue): Gen<void> {
    const list = sc.toClose;
    if (!list.length) return;
    sc.toClose = [];
    yield* this.closeScopeOf(sc, list, err);
  }

  /** Cierra una lista concreta de locales `<close>`. */
  *closeScopeOf(sc: Scope, list: { name: string; value: LuaValue }[], err: LuaValue): Gen<void> {
    for (let i = list.length - 1; i >= 0; i--) {
      const v = list[i].value;
      if (v === null || v === false) continue;
      const mm = this.metaOf(v, "__close");
      if (mm === null) continue;
      try {
        yield* this.apply(mm, [v, err]);
      } catch (closeErr) {
        if (err === null) throw closeErr;
      }
    }
  }

  *execBlock(stats: Stat[], outer: Scope): Gen<Signal> {
    const sc = new Scope(outer);
    let result: Signal = null;
    try {
      result = yield* this.runStats(stats, sc);
    } catch (e) {
      yield* this.closeScope(sc, this.errorValue(e));
      throw e;
    }
    yield* this.closeScope(sc, null);
    return result;
  }

  /** Cuerpo de un bloque sobre un ámbito ya creado. */
  *runStats(stats: Stat[], sc: Scope): Gen<Signal> {
    let pc = 0;
    while (pc < stats.length) {
      const sig = yield* this.exec(stats[pc], sc);
      if (sig) {
        if (sig.k === "goto") {
          const target = findLabel(stats, sig.label);
          if (target >= 0) {
            pc = target;
            continue;
          }
          return sig;
        }
        return sig;
      }
      pc++;
    }
    return null;
  }

  /** Igual que execBlock, pero reutiliza el ámbito recibido. */
  *execBlockIn(stats: Stat[], sc: Scope): Gen<Signal> {
    const mark = sc.toClose.length;
    let result: Signal = null;
    try {
      result = yield* this.runStatsIn(stats, sc);
    } catch (e) {
      const closed = sc.toClose.splice(mark);
      yield* this.closeScopeOf(sc, closed, this.errorValue(e));
      throw e;
    }
    const closed = sc.toClose.splice(mark);
    yield* this.closeScopeOf(sc, closed, null);
    return result;
  }

  *runStatsIn(stats: Stat[], sc: Scope): Gen<Signal> {
    let pc = 0;
    while (pc < stats.length) {
      const sig = yield* this.exec(stats[pc], sc);
      if (sig) {
        if (sig.k === "goto") {
          const target = findLabel(stats, sig.label);
          if (target >= 0) {
            pc = target;
            continue;
          }
          return sig;
        }
        return sig;
      }
      pc++;
    }
    return null;
  }

  *exec(s: Stat, sc: Scope): Gen<Signal> {
    this.tick();
    if ("line" in s && s.line) this.currentLine = s.line;
    switch (s.k) {
      case "local": {
        const values = s.exprs.length ? yield* this.evalList(s.exprs, sc) : [];
        for (let i = 0; i < s.names.length; i++) {
          const value = values[i] ?? null;
          if (s.attribs[i] === "close") {
            // El valor debe ser cerrable: false/nil o con `__close`.
            if (value !== null && value !== false && this.metaOf(value, "__close") === null) {
              throw new LuaError(
                `variable '${s.names[i]}' got a non-closable value`,
              );
            }
            sc.toClose.push({ name: s.names[i], value });
          }
          sc.declare(s.names[i], value);
        }
        return null;
      }
      case "assign": {
        const targets: { kind: "var"; name: string } | { kind: "index"; obj: LuaValue; key: LuaValue }[] = [];
        for (const t of s.targets) {
          if (t.k === "var") targets.push({ kind: "var", name: t.name });
          else if (t.k === "index") {
            const obj = yield* this.eval(t.obj, sc);
            const key = yield* this.eval(t.key, sc);
            targets.push({ kind: "index", obj, key });
          } else throw new LuaError("cannot assign to this expression");
        }
        const values = yield* this.evalList(s.exprs, sc);
        for (let i = 0; i < targets.length; i++) {
          const target = targets[i];
          const value = values[i] ?? null;
          if (target.kind === "var") sc.set(target.name, value);
          else this.setIndex(target.obj, target.key, value);
        }
        return null;
      }
      case "call":
        yield* this.evalMulti(s.e, sc);
        return null;
      case "do":
        return yield* this.execBlock(s.body, sc);
      case "while": {
        for (;;) {
          if (!this.truthy(yield* this.eval(s.cond, sc))) return null;
          const sig = yield* this.execBlock(s.body, sc);
          if (sig) {
            if (sig.k === "break") return null;
            return sig;
          }
        }
      }
      case "repeat": {
        for (;;) {
          const inner = new Scope(sc);
          const sig = yield* this.execBlockIn(s.body, inner);
          if (sig) {
            if (sig.k === "break") return null;
            return sig;
          }
          if (this.truthy(yield* this.eval(s.cond, inner))) return null;
        }
      }
      case "if": {
        for (const branch of s.branches) {
          if (this.truthy(yield* this.eval(branch.cond, sc))) {
            return yield* this.execBlock(branch.body, sc);
          }
        }
        if (s.orelse) return yield* this.execBlock(s.orelse, sc);
        return null;
      }
      case "fornum": {
        const fromV = yield* this.eval(s.from, sc);
        const toV = yield* this.eval(s.to, sc);
        const stepV = s.step ? yield* this.eval(s.step, sc) : 1n;
        if (isInteger(fromV) && isInteger(stepV) && (typeof toV === "bigint" || Number.isFinite(toV as number))) {
          // Como `forprep`: el límite flotante se ajusta al entero más cercano
          // en la dirección del paso.
          let i = toBigInt(fromV);
          const step = toBigInt(stepV);
          if (step === 0n) throw new LuaError("'for' step is zero");
          const limitVal = toIntLimit(toV, step);
          const limit = toBigInt(limitVal);
          for (;;) {
            if (step > 0n ? i > limit : i < limit) return null;
            const sig = yield* this.loopBody(s.body, sc, s.name, intVal(i));
            if (sig) {
              if (sig.k === "break") return null;
              return sig;
            }
            const nextI = i + step;
            // Desbordamiento de 64 bits: el bucle termina.
            if (nextI > 9223372036854775807n || nextI < -9223372036854775808n) return null;
            i = nextI;
          }
        }
        const from = this.optNumber(fromV);
        const to = this.optNumber(toV);
        const step = this.optNumber(stepV);
        if (from === null || to === null || step === null) {
          throw new LuaError("'for' limit must be a number");
        }
        if (step === 0) throw new LuaError("'for' step is zero");
        for (let i = from; step > 0 ? i <= to : i >= to; i += step) {
          const sig = yield* this.loopBody(s.body, sc, s.name, i);
          if (sig) {
            if (sig.k === "break") return null;
            return sig;
          }
        }
        return null;
      }
      case "forin": {
        const vals = yield* this.evalList(s.exprs, sc);
        const iter = vals[0] ?? null;
        const state = vals[1] ?? null;
        let control = vals[2] ?? null;
        for (;;) {
          const rets = yield* this.apply(iter, [state, control]);
          const first = rets[0] ?? null;
          if (first === null) return null;
          control = first;
          const inner = new Scope(sc);
          for (let i = 0; i < s.names.length; i++) inner.declare(s.names[i], rets[i] ?? null);
          const sig = yield* this.execBlockIn(s.body, inner);
          if (sig) {
            if (sig.k === "break") return null;
            return sig;
          }
        }
      }
      case "funcdecl": {
        const fn = this.makeClosure(s.func, sc);
        if (s.target.k === "var") sc.set(s.target.name, fn);
        else if (s.target.k === "index") {
          const obj = yield* this.eval(s.target.obj, sc);
          const key = yield* this.eval(s.target.key, sc);
          this.setIndex(obj, key, fn as LuaValue);
        } else throw new LuaError("cannot assign to this expression");
        return null;
      }
      case "return":
        return { k: "return", v: yield* this.evalList(s.exprs, sc) };
      case "break":
        return BREAK;
      case "goto":
        return { k: "goto", label: s.label, line: s.line };
      case "label":
        return null;
    }
  }

  private *loopBody(body: Stat[], sc: Scope, name: string, value: LuaValue): Gen<Signal> {
    const inner = new Scope(sc);
    inner.declare(name, value);
    return yield* this.execBlockIn(body, inner);
  }

  // ------------------------------------------------------------ expresiones

  *eval(e: Expr, sc: Scope): Gen<LuaValue> {
    switch (e.k) {
      case "nil": return null;
      case "true": return true;
      case "false": return false;
      case "number": return e.v;
      case "string": return e.v;
      case "var": return sc.get(e.name);
      case "vararg": {
        const rest = sc.getVarargs();
        return rest.length ? rest[0] : null;
      }
      case "index": {
        const obj = yield* this.eval(e.obj, sc);
        const key = yield* this.eval(e.key, sc);
        return this.index(obj, key, 0, this.originHint(e.obj, sc));
      }
      case "un":
        return this.unary(e.op, yield* this.eval(e.e, sc));
      case "and": {
        const l = yield* this.eval(e.l, sc);
        return this.truthy(l) ? yield* this.eval(e.r, sc) : l;
      }
      case "or": {
        const l = yield* this.eval(e.l, sc);
        return this.truthy(l) ? l : yield* this.eval(e.r, sc);
      }
      case "bin": {
        if (e.op === "..") {
          const a = yield* this.eval(e.l, sc);
          const b = yield* this.eval(e.r, sc);
          return this.concat(a, b);
        }
        const a = yield* this.eval(e.l, sc);
        const b = yield* this.eval(e.r, sc);
        switch (e.op) {
          case "==": return this.eq(a, b);
          case "~=": return !this.eq(a, b);
          case "<": return this.lt(a, b);
          case "<=": return this.le(a, b);
          case ">": return this.lt(b, a);
          case ">=": return this.le(b, a);
          default: return this.arith(e.op, a, b);
        }
      }
      case "table": {
        const t = this.newTable();
        let index = 1;
        const positional = e.items.filter((i) => i.key === null);
        for (let i = 0; i < positional.length; i++) {
          const item = positional[i];
          if (i === positional.length - 1 && isMulti(item.value)) {
            for (const v of yield* this.evalMulti(item.value, sc)) t.rawset(index++, v);
          } else {
            t.rawset(index++, yield* this.eval(item.value, sc));
          }
        }
        for (const item of e.items) {
          if (item.key !== null) {
            const key = yield* this.eval(item.key, sc);
            const value = yield* this.eval(item.value, sc);
            this.setIndex(t, key, value);
          }
        }
        return t;
      }
      case "paren":
        return yield* this.eval(e.e, sc);
      case "func":
        return this.makeClosure(e, sc);
      default: {
        const vals = yield* this.evalMulti(e, sc);
        return vals[0] ?? null;
      }
    }
  }

  *evalMulti(e: Expr, sc: Scope): Gen<LuaValue[]> {
    switch (e.k) {
      case "call": {
        const fn = yield* this.eval(e.fn, sc);
        const args = yield* this.evalArgs(e.args, sc);
        return yield* this.apply(fn, args, this.originHint(e.fn, sc));
      }
      case "method": {
        const obj = yield* this.eval(e.obj, sc);
        const fn = this.index(obj, e.name, 0, this.originHint(e.obj, sc));
        const args = yield* this.evalArgs(e.args, sc);
        return yield* this.apply(fn, [obj, ...args]);
      }
      case "vararg":
        return sc.getVarargs();
      default:
        return [yield* this.eval(e, sc)];
    }
  }

  private *evalArgs(args: Expr[], sc: Scope): Gen<LuaValue[]> {
    const out: LuaValue[] = [];
    for (let i = 0; i < args.length; i++) {
      if (i === args.length - 1 && isMulti(args[i])) {
        out.push(...(yield* this.evalMulti(args[i], sc)));
      } else {
        out.push(yield* this.eval(args[i], sc));
      }
    }
    return out;
  }

  *evalList(exprs: Expr[], sc: Scope): Gen<LuaValue[]> {
    const out: LuaValue[] = [];
    for (let i = 0; i < exprs.length; i++) {
      if (i === exprs.length - 1 && isMulti(exprs[i])) {
        out.push(...(yield* this.evalMulti(exprs[i], sc)));
      } else {
        out.push(yield* this.eval(exprs[i], sc));
      }
    }
    return out;
  }

  makeClosure(f: Expr & { k: "func" }, sc: Scope): LuaFunction {
    return {
      kind: "lua",
      params: f.params,
      vararg: f.vararg,
      body: f.body,
      closure: sc,
      id: ++this.tableSeq,
      name: "?",
    };
  }

  // ------------------------------------------------------------ API de host

  setGlobal(name: string, value: LuaValue) {
    this.globals.rawset(name, value);
  }

  getGlobal(name: string): LuaValue {
    return this.globals.rawget(name);
  }

  expose(name: string, fn: (args: LuaValue[]) => LuaValue[] | Generator<LuaValue[], LuaValue[], LuaValue[]>) {
    this.setNative(this.globals, name, fn);
  }

  /** Instala una función nativa como campo de una tabla. */
  setNative(target: LuaTable, name: string, fn: (args: LuaValue[]) => LuaValue[] | Generator<LuaValue[], LuaValue[], LuaValue[]>) {
    const native = function* (args: LuaValue[]) {
      const r = fn(args);
      if (r && typeof (r as Generator).next === "function") {
        return yield* (r as Generator<LuaValue[], LuaValue[], LuaValue[]>);
      }
      return r as LuaValue[];
    };
    const parts = name.split(".");
    target.rawset(parts[parts.length - 1], {
      kind: "native",
      native,
      name,
      id: ++this.tableSeq,
    } as LuaFunction);
  }

  exposeSync(name: string, fn: (args: LuaValue[]) => LuaValue[]) {
    this.expose(name, fn);
  }

  stringify(v: LuaValue): string {
    return typeof v === "string" ? v : this.toStr(v);
  }

  toLua(value: unknown): LuaValue {
    if (value === null || value === undefined) return null;
    if (typeof value === "string") return toBytes(value);
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (typeof value === "bigint") return intVal(value);
    const t = this.newTable();
    if (Array.isArray(value)) {
      for (const v of value) t.rawset(t.len() + 1, this.toLua(v));
      return t;
    }
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      t.rawset(k, this.toLua(v));
    }
    return t;
  }

  /** Ejecuta un chunk con nombre y devuelve sus valores de retorno. */
  loadChunk(source: string, chunkName = "stdin"): LuaValue[] {
    const fn = this.compile(source, chunkName);
    const previous = this.currentSource;
    this.currentSource = chunkName;
    try {
      return this.callValue(fn, []);
    } finally {
      this.currentSource = previous;
    }
  }

  *runChunk(source: string, chunkName = "=(chunk)"): Gen<LuaValue[]> {
    const fn = this.compile(source, chunkName);
    return yield* this.apply(fn, []);
  }

  /** Compila sin ejecutar; lanza `LuaError` con el nombre del chunk. */
  compile(source: string, chunkName = "=(load)"): LuaFunction {
    let ast: Stat[];
    try {
      ast = parse(source);
    } catch (err) {
      if (err instanceof LuaError) {
        const line = err.line || 0;
        throw new LuaError(`${chunkName}:${line}: ${err.message}`, line);
      }
      throw err;
    }
    return {
      kind: "lua",
      params: [],
      vararg: true,
      body: ast,
      closure: this.rootScope,
      name: chunkName,
      source: chunkName,
      id: ++this.tableSeq,
    };
  }

  callGlobal(name: string, args: LuaValue[] = []): string {
    const fn = this.globals.rawget(name);
    if (fn === null) throw new LuaError(`the Lua program never defined ${name}`);
    const result = this.callValue(fn, args);
    return result.length ? this.toStr(result[0]) : "";
  }

  hasGlobal(name: string): boolean {
    return this.globals.rawget(name) !== null;
  }

  protectedCall(fn: LuaValue, args: LuaValue[]): { ok: boolean; values: LuaValue[] } {
    try {
      return { ok: true, values: this.callValue(fn, args) };
    } catch (err) {
      return { ok: false, values: [this.errorValue(err)] };
    }
  }

  errorValue(err: unknown): LuaValue {
    if (err instanceof LuaError) {
      if (err.value !== undefined && err.value !== null) return err.value as LuaValue;
      return err.message;
    }
    if (err instanceof RangeError) return "stack overflow";
    if (err instanceof Error) return err.message;
    return String(err);
  }

  traceback(message: string): string {
    const lines = [message, "stack traceback:"];
    for (let i = this.frames.length - 1, n = 0; i >= 0 && n < 12; i--, n++) {
      lines.push(`\t${this.frames[i].name}`);
    }
    return lines.join("\n");
  }
}

// ------------------------------------------------------------------ ayudas

export function hexId(n: number): string {
  return n.toString(16).padStart(8, "0");
}

export function isMulti(e: Expr): boolean {
  return e.k === "call" || e.k === "method" || e.k === "vararg";
}

function isBitOp(op: string): boolean {
  return op === "&" || op === "|" || op === "~" || op === "<<" || op === ">>";
}

export function toBigInt(v: number | bigint): bigint {
  return typeof v === "bigint" ? v : BigInt(v);
}

/** Convierte el límite de un `for` entero, como `forlimit` de `lvm.c`. */
function toIntLimit(v: LuaValue, step: bigint): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "string") {
    const n = strToNum(v);
    if (n === null) throw new LuaError("'for' limit must be a number");
    v = n;
  }
  if (typeof v === "number") {
    if (v >= 9223372036854775808) return step > 0n ? MAX_INT : -9223372036854775807n;
    if (v < -9223372036854775808) return step > 0n ? 9223372036854775807n : MIN_INT;
    const rounded = step < 0n ? Math.ceil(v) : Math.floor(v);
    return BigInt(rounded);
  }
  throw new LuaError("'for' limit must be a number");
}

function findLabel(stats: Stat[], label: string): number {
  for (let i = 0; i < stats.length; i++) {
    const s = stats[i];
    if (s.k === "label" && s.name === label) return i;
  }
  return -1;
}

function rawCompare(a: LuaValue, b: LuaValue): number | null {
  if (isNum(a) && isNum(b)) return numCompare(a, b);
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  return null;
}
