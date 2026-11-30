import { parse } from "./parser.ts";
import type { Expr, Stat } from "./parser.ts";
import { LuaError } from "./lexer.ts";

/**
 * A tree-walking interpreter for the Lua subset used by the page.
 *
 * Values: nil -> null, booleans, numbers, strings, tables -> arrays (string
 * keys live on the array object), functions -> objects.
 * A function call returns an array of values so multiple returns work.
 */

export type LuaValue = null | boolean | number | string | LuaTable | LuaFunction;
export type LuaTable = any[] & { [key: string]: any };

export interface LuaFunction {
  kind: "lua" | "native";
  params?: string[];
  vararg?: boolean;
  body?: Stat[];
  closure?: Scope;
  native?: (args: LuaValue[]) => LuaValue[];
  name?: string;
}

class Scope {
  vars = new Map<string, LuaValue>();
  parent: Scope | null;
  constructor(parent: Scope | null = null) {
    this.parent = parent;
  }

  has(name: string): boolean {
    let s: Scope | null = this;
    while (s) {
      if (s.vars.has(name)) return true;
      s = s.parent;
    }
    return false;
  }

  get(name: string): LuaValue {
    let s: Scope | null = this;
    while (s) {
      if (s.vars.has(name)) return s.vars.get(name)!;
      s = s.parent;
    }
    return null;
  }

  set(name: string, value: LuaValue) {
    let s: Scope | null = this;
    while (s) {
      if (s.vars.has(name)) {
        s.vars.set(name, value);
        return;
      }
      s = s.parent;
    }
    this.root().vars.set(name, value);
  }

  declare(name: string, value: LuaValue) {
    this.vars.set(name, value);
  }

  root(): Scope {
    let s: Scope = this;
    while (s.parent) s = s.parent;
    return s;
  }
}

type Signal = null | { k: "break" } | { k: "return"; v: LuaValue[] };

const BREAK: Signal = { k: "break" };

function makeTable(): LuaTable {
  return [] as LuaTable;
}

function isTable(v: LuaValue): v is LuaTable {
  return Array.isArray(v);
}

export class Interpreter {
  globals = new Scope();
  out: string[] = [];
  maxSteps = 5_000_000;
  steps = 0;

  constructor() {
    this.installStdlib();
  }

  run(src: string): LuaValue[] {
    return this.loadChunk(src);
  }

  // ---------- helpers ----------

  private tick() {
    if (++this.steps > this.maxSteps) throw new LuaError("script ran too long", 0);
  }

  private truthy(v: LuaValue): boolean {
    return !(v === null || v === false);
  }

  private type(v: LuaValue): string {
    if (v === null) return "nil";
    if (typeof v === "boolean") return "boolean";
    if (typeof v === "number") return "number";
    if (typeof v === "string") return "string";
    if (isTable(v)) return "table";
    if (v && (v as any).kind === "native") return "function";
    if (v && (v as any).kind === "lua") return "function";
    return "userdata";
  }

  private toStr(v: LuaValue): string {
    if (v === null) return "nil";
    if (typeof v === "string") return v;
    if (typeof v === "number") {
      if (Number.isInteger(v)) return String(v);
      return String(Number(v.toPrecision(14)));
    }
    if (typeof v === "boolean") return v ? "true" : "false";
    return `table: 0x${(this.tableIds.get(v as object) ?? 0).toString(16)}`;
  }

  private tableIds = new WeakMap<object, number>();
  private nextId = 1;

  private toNum(v: LuaValue): number {
    if (typeof v === "number") return v;
    if (typeof v === "string") {
      const n = Number(v.trim());
      if (!Number.isNaN(n) && v.trim() !== "") return n;
    }
    throw new Error(`attempt to perform arithmetic on a ${this.type(v)} value`);
  }

  private call(fn: LuaValue, args: LuaValue[]): LuaValue[] {
    this.tick();
    const f = fn as unknown as LuaFunction | null;
    if (!f || (f.kind !== "lua" && f.kind !== "native")) {
      throw new Error(`attempt to call a ${this.type(fn)} value`);
    }
    if (f.kind === "native") return f.native!(args);
    const scope = new Scope(f.closure!);
    f.params!.forEach((p, i) => scope.declare(p, args[i] ?? null));
    const extra = args.slice(f.params!.length);
    scope.declare("...", extra as unknown as LuaValue);
    const signal = this.execBlock(f.body!, scope);
    if (signal && signal.k === "return") return signal.v;
    return [];
  }

  private index(obj: LuaValue, key: LuaValue): LuaValue {
    if (obj === null) throw new Error("attempt to index a nil value");
    if (typeof obj === "string") {
      if (key === "n") return [...obj].length;
      const fn = (this.stringLib as any)[key as string];
      return fn === undefined ? null : fn;
    }
    if (isTable(obj)) {
      if (typeof key === "number") {
        const v = obj[key - 1];
        return v === undefined ? null : v;
      }
      const v = (obj as any)[key as string];
      return v === undefined ? null : v;
    }
    if (typeof obj === "object") {
      const v = (obj as any)[key as string];
      return v === undefined ? null : v;
    }
    throw new Error(`attempt to index a ${this.type(obj)} value`);
  }

  private setIndex(obj: LuaValue, key: LuaValue, value: LuaValue) {
    if (obj === null) throw new Error("attempt to index a nil value");
    if (isTable(obj)) {
      if (!this.tableIds.has(obj)) this.tableIds.set(obj, this.nextId++);
      if (typeof key === "number") obj[key - 1] = value;
      else (obj as any)[key as string] = value;
      return;
    }
    throw new Error(`attempt to index a ${this.type(obj)} value`);
  }

  private length(v: LuaValue): number {
    if (typeof v === "string") return [...v].length;
    if (isTable(v)) {
      let n = 0;
      while (v[n] !== undefined && v[n] !== null) n++;
      return n;
    }
    throw new Error(`attempt to get length of a ${this.type(v)} value`);
  }

  private compare(op: string, a: LuaValue, b: LuaValue): boolean {
    if (typeof a === "number" && typeof b === "number") {
      if (op === "<") return a < b;
      if (op === "<=") return a <= b;
      if (op === ">") return a > b;
      return a >= b;
    }
    if (typeof a === "string" && typeof b === "string") {
      if (op === "<") return a < b;
      if (op === "<=") return a <= b;
      if (op === ">") return a > b;
      return a >= b;
    }
    throw new Error(`attempt to compare ${this.type(a)} with ${this.type(b)}`);
  }

  // ---------- expressions ----------

  evalExpr(e: Expr, sc: Scope): LuaValue {
    switch (e.k) {
      case "number": return e.v;
      case "string": return e.v;
      case "bool": return e.v;
      case "nil": return null;
      case "vararg": {
        const rest = sc.get("...");
        const list = Array.isArray(rest) ? rest : [];
        return (list[0] ?? null) as LuaValue;
      }
      case "var": return sc.get(e.name);
      case "index": return this.index(this.evalExpr(e.obj, sc), this.evalExpr(e.key, sc));
      case "call":
      case "method":
        return this.evalMulti(e, sc)[0] ?? null;
      case "and": {
        const l = this.evalExpr(e.l, sc);
        return this.truthy(l) ? this.evalExpr(e.r, sc) : l;
      }
      case "or": {
        const l = this.evalExpr(e.l, sc);
        return this.truthy(l) ? l : this.evalExpr(e.r, sc);
      }
      case "un": {
        if (e.op === "not") return !this.truthy(this.evalExpr(e.e, sc));
        if (e.op === "-") return -this.toNum(this.evalExpr(e.e, sc));
        return this.length(this.evalExpr(e.e, sc));
      }
      case "bin": {
        const a = this.evalExpr(e.l, sc);
        if (e.op === "==") return a === this.evalExpr(e.r, sc);
        if (e.op === "~=") return a !== this.evalExpr(e.r, sc);
        if (e.op === "..") return this.toStr(a) + this.toStr(this.evalExpr(e.r, sc));
        if (["<", "<=", ">", ">="].includes(e.op)) {
          return this.compare(e.op, a, this.evalExpr(e.r, sc));
        }
        const b = this.evalExpr(e.r, sc);
        const x = this.toNum(a);
        const y = this.toNum(b);
        switch (e.op) {
          case "+": return x + y;
          case "-": return x - y;
          case "*": return x * y;
          case "/": return x / y;
          case "%": return x - Math.floor(x / y) * y;
          case "//": return Math.floor(x / y);
          case "^": return Math.pow(x, y);
        }
        throw new Error(`unsupported operator ${e.op}`);
      }
      case "table": {
        const t = makeTable();
        this.tableIds.set(t, this.nextId++);
        const positional = e.items.filter((i) => i.key === null);
        positional.forEach((item, idx) => {
          const isLast = idx === positional.length - 1;
          if (isLast && (item.value.k === "call" || item.value.k === "method" || item.value.k === "vararg")) {
            t.push(...this.evalMulti(item.value, sc));
          } else {
            t.push(this.evalExpr(item.value, sc));
          }
        });
        for (const item of e.items) {
          if (item.key) {
            this.setIndex(t, this.evalExpr(item.key, sc), this.evalExpr(item.value, sc));
          }
        }
        return t;
      }
      case "func": {
        return {
          kind: "lua",
          params: e.params,
          vararg: e.vararg,
          body: e.body,
          closure: sc,
        } as unknown as LuaValue;
      }
    }
  }

  evalMulti(e: Expr, sc: Scope): LuaValue[] {
    switch (e.k) {
      case "call": {
        const fn = this.evalExpr(e.fn, sc);
        return this.call(fn, this.evalArgs(e.args, sc));
      }
      case "method": {
        const obj = this.evalExpr(e.obj, sc);
        const fn = this.index(obj, e.name);
        const args = this.evalArgs(e.args, sc);
        if (typeof obj === "string") return this.call(fn, [obj, ...args]);
        if (isTable(obj)) return this.call(fn, [obj, ...args]);
        return this.call(fn, args);
      }
      case "vararg": {
        const rest = sc.get("...");
        return Array.isArray(rest) ? rest : [];
      }
      default:
        return [this.evalExpr(e, sc)];
    }
  }

  private evalArgs(args: Expr[], sc: Scope): LuaValue[] {
    const out: LuaValue[] = [];
    args.forEach((arg, i) => {
      const isLast = i === args.length - 1;
      if (isLast && (arg.k === "call" || arg.k === "method" || arg.k === "vararg")) {
        out.push(...this.evalMulti(arg, sc));
      } else {
        out.push(this.evalExpr(arg, sc));
      }
    });
    return out;
  }

  // ---------- statements ----------

  execBlock(stats: Stat[], sc: Scope): Signal {
    const inner = new Scope(sc);
    for (const stat of stats) {
      const sig = this.exec(stat, inner);
      if (sig) return sig;
    }
    return null;
  }

  private exec(s: Stat, sc: Scope): Signal {
    this.tick();
    switch (s.k) {
      case "local": {
        const values = s.exprs.length ? this.evalMultiList(s.exprs, sc) : [];
        s.names.forEach((name, i) => sc.declare(name, values[i] ?? null));
        return null;
      }
      case "assign": {
        const values = this.evalMultiList(s.exprs, sc);
        const targets = s.targets;
        targets.forEach((target, i) => {
          const value = values[i] ?? null;
          if (target.k === "var") sc.set(target.name, value);
          else if (target.k === "index") {
            this.setIndex(
              this.evalExpr(target.obj, sc),
              this.evalExpr(target.key, sc),
              value,
            );
          }
        });
        return null;
      }
      case "callstat":
        this.evalMulti(s.e, sc);
        return null;      case "do":
        return this.execBlock(s.body, sc);
      case "if": {
        for (const clause of s.clauses) {
          if (this.truthy(this.evalExpr(clause.cond, sc))) {
            return this.execBlock(clause.body, sc);
          }
        }
        if (s.orelse) return this.execBlock(s.orelse, sc);
        return null;
      }
      case "while": {
        let guard = 0;
        while (this.truthy(this.evalExpr(s.cond, sc))) {
          if (++guard > 1_000_000) throw new Error("loop ran too long");
          const sig = this.execBlock(s.body, sc);
          if (sig) {
            if (sig.k === "break") break;
            return sig;
          }
        }
        return null;
      }
      case "repeat": {
        let guard = 0;
        while (true) {
          if (++guard > 1_000_000) throw new Error("loop ran too long");
          const loopScope = new Scope(sc);
          const sig = this.execBlock(s.body, loopScope);
          if (sig) {
            if (sig.k === "break") break;
            return sig;
          }
          if (this.truthy(this.evalExpr(s.cond, loopScope))) break;
        }
        return null;
      }
      case "numfor": {
        const from = this.toNum(this.evalExpr(s.from, sc));
        const to = this.toNum(this.evalExpr(s.to, sc));
        const step = s.step ? this.toNum(this.evalExpr(s.step, sc)) : 1;
        if (step === 0) throw new Error("for step is zero");
        const loopScope = new Scope(sc);
        loopScope.declare(s.name, from);
        for (let i = from; step > 0 ? i <= to : i >= to; i += step) {
          loopScope.vars.set(s.name, i);
          const sig = this.execBlock(s.body, loopScope);
          if (sig) {
            if (sig.k === "break") break;
            return sig;
          }
        }
        return null;
      }
      case "genfor": {
        const values = this.evalMultiList(s.exprs, sc);
        const iter = values[0];
        const isCallable =
          typeof iter === "function" ||
          (iter !== null && typeof iter === "object" && !Array.isArray(iter) && ((iter as any).kind === "native" || (iter as any).kind === "lua"));
        if (isCallable) {
          let control: LuaValue = values[2] ?? null;
          let guard = 0;
          while (true) {
            if (++guard > 1_000_000) throw new Error("loop ran too long");
            const result = this.call(iter, [values[1] ?? null, control]);
            if (result.length === 0 || result[0] === null) break;
            control = result[0];
            const loopScope = new Scope(sc);
            s.names.forEach((name, i) => loopScope.declare(name, result[i] ?? null));
            const sig = this.execBlock(s.body, loopScope);
            if (sig) {
              if (sig.k === "break") break;
              return sig;
            }
          }
          return null;
        }
        if (isTable(iter)) {
          const keys = this.orderedKeys(iter);
          for (const key of keys) {
            const loopScope = new Scope(sc);
            s.names.forEach((name, i) => loopScope.declare(name, i === 0 ? key : this.index(iter, key)));
            const sig = this.execBlock(s.body, loopScope);
            if (sig) {
              if (sig.k === "break") break;
              return sig;
            }
          }
          return null;
        }
        throw new Error(`attempt to iterate over a ${this.type(iter)} value`);
      }
      case "funcstat": {
        const fn = this.evalExpr(s.fn, sc);
        if (s.target.k === "var") sc.set(s.target.name, fn);
        else if (s.target.k === "index") {
          this.setIndex(this.evalExpr(s.target.obj, sc), this.evalExpr(s.target.key, sc), fn);
        }
        return null;
      }
      case "return":
        return { k: "return", v: s.exprs.length ? this.evalMultiList(s.exprs, sc) : [] };
      case "break":
        return BREAK;
    }
  }

  private evalMultiList(exprs: Expr[], sc: Scope): LuaValue[] {
    const out: LuaValue[] = [];
    exprs.forEach((e, i) => {
      const isLast = i === exprs.length - 1;
      if (isLast && (e.k === "call" || e.k === "method" || e.k === "vararg")) {
        out.push(...this.evalMulti(e, sc));
      } else {
        out.push(this.evalExpr(e, sc));
      }
    });
    return out;
  }

  // ---------- library ----------

  private stringLib: Record<string, LuaFunction | undefined> = {};

  /** Convert plain host data into a Lua table (arrays stay ordered). */
  toLua(value: unknown): LuaValue {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
    const t = makeTable();
    this.tableIds.set(t, this.nextId++);
    if (Array.isArray(value)) {
      value.forEach((v) => t.push(this.toLua(v)));
      return t;
    }
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      (t as any)[k] = this.toLua(v);
    }
    return t;
  }

  /** Call a global function by name and read its first result as a string. */
  callGlobal(name: string, args: LuaValue[] = []): string {
    const fn = this.globals.get(name);
    if (fn === null) throw new Error(`the Lua page never defined ${name}`);
    const result = this.call(fn, args);
    return result.length ? this.toStr(result[0]) : "";
  }

  hasGlobal(name: string): boolean {
    return this.globals.get(name) !== null;
  }

  /** Register a host function the Lua page can call. */
  expose(name: string, fn: (args: LuaValue[]) => LuaValue[]) {
    this.globals.set(name, this.native(name, fn) as unknown as LuaValue);
  }

  stringify(v: LuaValue): string {
    return this.toStr(v);
  }

  loader: ((name: string) => string | null) | null = null;

  loadChunk(source: string): LuaValue[] {
    const ast = parse(source);
    const scope = new Scope(this.globals);
    const signal = this.execBlock(ast, scope);
    if (signal && signal.k === "return") return signal.v;
    return [];
  }

  orderedKeys(t: LuaTable): LuaValue[] {
    const numeric: string[] = [];
    const other: string[] = [];
    for (const key in t) {
      if (/^\d+$/.test(key)) numeric.push(key);
      else other.push(key);
    }
    numeric.sort((a, b) => Number(a) - Number(b));
    other.sort();
    return [...numeric.map(Number), ...other];
  }

  private native(name: string, fn: (args: LuaValue[]) => LuaValue[]): LuaFunction {
    return { kind: "native", native: fn, name };
  }

  private installStdlib() {
    const g = this.globals.vars;
    const reg = (name: string, fn: (args: LuaValue[]) => LuaValue[]) => {
      g.set(name, this.native(name, fn) as unknown as LuaValue);
    };

    reg("print", (args) => {
      this.out.push(args.map((a) => this.toStr(a)).join("\t"));
      return [];
    });
    reg("type", (args) => [this.type(args[0] ?? null)]);
    reg("tostring", (args) => [this.toStr(args[0] ?? null)]);
    reg("tonumber", (args) => {
      const v = args[0] ?? null;
      if (typeof v === "number") return [v];
      if (typeof v !== "string") return [null];
      const base = args[1] === undefined || args[1] === null ? 10 : this.toNum(args[1]);
      const s = v.trim();
      if (base === 16) {
        const n = parseInt(s.replace(/^[-+]?0x/i, ""), 16);
        return [Number.isNaN(n) ? null : n];
      }
      if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return [null];
      return [Number(s)];
    });
    reg("error", (args) => {
      throw new Error(this.toStr(args[0] ?? null));
    });
    reg("assert", (args) => {
      if (!this.truthy(args[0] ?? null)) {
        throw new Error(this.toStr(args[1] ?? "assertion failed!"));
      }
      return args;
    });
    reg("select", (args) => {
      if (args[0] === "#") return [args.length - 1];
      const n = this.toNum(args[0]);
      return args.slice(n);
    });
    reg("next", (args) => {
      const t = args[0] as LuaTable;
      const keys = this.orderedKeys(t);
      if (args[1] === undefined || args[1] === null) {
        if (!keys.length) return [null];
        return [keys[0], this.index(t, keys[0])];
      }
      const at = keys.findIndex((k) => k === args[1]);
      if (at < 0 || at === keys.length - 1) return [null];
      return [keys[at + 1], this.index(t, keys[at + 1])];
    });
    reg("pairs", (args) => {
      const t = args[0] as LuaTable;
      const keys = this.orderedKeys(t);
      let at = 0;
      const fn = this.native("next", () => {
        if (at >= keys.length) return [null];
        const key = keys[at++];
        return [key, this.index(t, key)];
      });
      return [fn as unknown as LuaValue, t, null];
    });
    reg("ipairs", (args) => {
      const t = args[0] as LuaTable;
      let i = 1;
      const fn = this.native("ipairs_iter", () => {
        const v = this.index(t, i);
        if (v === null) return [null];
        return [i++, v];
      });
      return [fn as unknown as LuaValue, t, 0];
    });
    reg("rawget", (args) => [this.index(args[0] as LuaValue, args[1] as LuaValue)]);
    reg("rawset", (args) => {
      this.setIndex(args[0] as LuaValue, args[1] as LuaValue, args[2] as LuaValue);
      return [args[0] as LuaValue];
    });
    reg("rawlen", (args) => [this.length(args[0] as LuaValue)]);
    reg("setmetatable", (args) => [args[0] as LuaValue]);
    reg("getmetatable", () => [null]);

    const table = makeTable();
    const set = (obj: LuaTable, key: string, fn: (args: LuaValue[]) => LuaValue[]) => {
      (obj as any)[key] = this.native(key, fn);
    };
    set(table, "insert", (args) => {
      const t = args[0] as LuaTable;
      if (args.length === 2) t.push(args[1]);
      else t.splice(this.toNum(args[1]) - 1, 0, args[2]);
      return [];
    });
    set(table, "remove", (args) => {
      const t = args[0] as LuaTable;
      const at = args[1] === undefined || args[1] === null ? t.length : this.toNum(args[1]);
      return t.splice(at - 1, 1);
    });
    set(table, "concat", (args) => {
      const t = args[0] as LuaTable;
      const sep = args[1] === undefined || args[1] === null ? "" : this.toStr(args[1]);
      const from = args[2] === undefined ? 1 : this.toNum(args[2]);
      const to = args[3] === undefined || args[3] === null ? this.length(t) : this.toNum(args[3]);
      const parts: string[] = [];
      for (let i = from; i <= to; i++) parts.push(this.toStr(this.index(t, i)));
      return [parts.join(sep)];
    });
    set(table, "sort", (args) => {
      const t = args[0] as LuaTable;
      const cmp = args[1];
      const len = this.length(t);
      const list = t.slice(0, len);
      list.sort((a, b) => {
        if (cmp) return this.truthy(this.call(cmp, [a, b])[0]) ? -1 : 1;
        return this.compare("<", a, b) ? -1 : 1;
      });
      for (let i = 0; i < len; i++) t[i] = list[i];
      return [];
    });
    set(table, "unpack", (args) => {
      const t = args[0] as LuaTable;
      const from = args[1] === undefined ? 1 : this.toNum(args[1]);
      const to = args[2] === undefined ? this.length(t) : this.toNum(args[2]);
      const out: LuaValue[] = [];
      for (let i = from; i <= to; i++) out.push(this.index(t, i));
      return out;
    });
    set(table, "pack", (args) => {
      const t = makeTable();
      args.forEach((v) => t.push(v));
      (t as any).n = args.length;
      return [t];
    });
    g.set("table", table as unknown as LuaValue);

    const str = this.stringLib;
    str.upper = this.native("upper", (args) => [this.toStr(args[0]).toUpperCase()]);
    str.lower = this.native("lower", (args) => [this.toStr(args[0]).toLowerCase()]);
    str.len = this.native("len", (args) => [this.length(args[0] as LuaValue)]);
    str.reverse = this.native("reverse", (args) => [[...this.toStr(args[0])].reverse().join("")]);
    str.rep = this.native("rep", (args) => [this.toStr(args[0]).repeat(Math.max(0, Math.floor(this.toNum(args[1]))))]);
    str.sub = this.native("sub", (args) => {
      const chars = [...this.toStr(args[0])];
      const len = chars.length;
      let from = Math.floor(this.toNum(args[1] ?? 1));
      let to = args[2] === undefined || args[2] === null ? len : Math.floor(this.toNum(args[2]));
      if (from < 0) from = Math.max(1, len + from + 1);
      if (to < 0) to = len + to + 1;
      if (from < 1) from = 1;
      if (to > len) to = len;
      if (from > to) return [""];
      return [chars.slice(from - 1, to).join("")];
    });
    str.byte = this.native("byte", (args) => {
      const chars = [...this.toStr(args[0])];
      const at = args[1] === undefined ? 1 : Math.floor(this.toNum(args[1]));
      const ch = chars[at - 1];
      return ch === undefined ? [null] : [ch.codePointAt(0)!];
    });
    str.char = this.native("char", (args) => [String.fromCodePoint(...args.map((a) => Math.floor(this.toNum(a))))]);
    str.format = this.native("format", (args) => [this.format(this.toStr(args[0]), args.slice(1))]);
    str.find = this.native("find", (args) => {
      const s = this.toStr(args[0]);
      const needle = this.toStr(args[1]);
      const from = args[2] === undefined ? 0 : Math.floor(this.toNum(args[2])) - 1;
      const at = s.indexOf(needle, from);
      return at < 0 ? [null] : [at + 1, at + needle.length];
    });
    str.gsub = this.native("gsub", (args) => {
      const s = this.toStr(args[0]);
      const pattern = this.toStr(args[1]);
      const repl = args[2];
      let count = 0;
      const out = s.replace(pattern === "%s" || pattern === "%s+" ? /\s+/g : new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), (m) => {
        count++;
        if (typeof repl === "string") return this.toStr(repl).replace(/%0/g, m);
        const r = this.call(repl, [m])[0] ?? null;
        return r === null ? m : this.toStr(r);
      });
      return [out, count];
    });
    str.split = this.native("split", (args) => {
      const s = this.toStr(args[0]);
      const sep = args[1] === undefined ? " " : this.toStr(args[1]);
      const t = makeTable();
      if (sep === "") {
        for (const ch of s) t.push(ch);
        return [t];
      }
      s.split(sep).forEach((part) => t.push(part));
      return [t];
    });
    g.set("string", { ...str } as unknown as LuaValue);

    const mathT = makeTable();
    const mathReg = (name: string, fn: (n: number) => number) => {
      (mathT as any)[name] = this.native(name, (args) => [fn(this.toNum(args[0] ?? 0))]);
    };
    mathReg("abs", Math.abs);
    mathReg("floor", Math.floor);
    mathReg("ceil", Math.ceil);
    mathReg("sqrt", Math.sqrt);
    mathReg("sin", Math.sin);
    mathReg("cos", Math.cos);
    mathReg("tan", Math.tan);
    (mathT as any).max = this.native("max", (args) => [Math.max(...args.map((a) => this.toNum(a)))]);
    (mathT as any).min = this.native("min", (args) => [Math.min(...args.map((a) => this.toNum(a)))]);
    (mathT as any).pow = this.native("pow", (args) => [Math.pow(this.toNum(args[0]), this.toNum(args[1]))]);
    (mathT as any).random = this.native("random", (args) => {
      if (args.length === 0) return [Math.random()];
      const lo = Math.floor(this.toNum(args[0]));
      const hi = args.length > 1 ? Math.floor(this.toNum(args[1])) : lo;
      return [lo + Math.floor(Math.random() * (hi - lo + 1))];
    });
    (mathT as any).huge = Infinity;
    (mathT as any).pi = Math.PI;
    g.set("math", mathT as unknown as LuaValue);

    const os = makeTable();
    (os as any).time = this.native("time", () => [Math.floor(Date.now() / 1000)]);
    (os as any).clock = this.native("clock", () => [Date.now() / 1000]);
    (os as any).date = this.native("date", (args) => {
      const fmt = args[0] === undefined ? "%Y-%m-%d" : this.toStr(args[0]);
      const d = args[1] === undefined ? new Date() : new Date(this.toNum(args[1]) * 1000);
      const pad = (n: number) => String(n).padStart(2, "0");
      const parts: Record<string, string> = {
        Y: String(d.getUTCFullYear()), m: pad(d.getUTCMonth() + 1), d: pad(d.getUTCDate()),
        H: pad(d.getUTCHours()), M: pad(d.getUTCMinutes()), S: pad(d.getUTCSeconds()),
      };
      return [fmt.replace(/%([YmdHMS])/g, (_m, c: string) => parts[c])];
    });
    g.set("os", os as unknown as LuaValue);

    g.set("utf8", { len: this.native("len", (a) => [this.length(a[0] as LuaValue)]) } as unknown as LuaValue);

    g.set("dofile", this.native("dofile", (args) => {
      const name = this.toStr(args[0]);
      const source = this.loader ? this.loader(name) : null;
      if (source === null) throw new Error(`cannot open ${name}`);
      return this.loadChunk(source);
    }) as unknown as LuaValue);
  }

  private format(fmt: string, args: LuaValue[]): string {
    let index = 0;
    return fmt.replace(/%([-+ 0]*)(\d*)(?:\.(\d+))?([diouxXeEfgGqsc%])/g, (_m, flags, width, prec, conv) => {
      if (conv === "%") return "%";
      const value = args[index++];
      const w = width ? parseInt(width, 10) : 0;
      let out: string;
      if (conv === "s") out = this.toStr(value ?? null);
      else if (conv === "q") out = JSON.stringify(this.toStr(value ?? null));
      else if (conv === "d" || conv === "i") out = String(Math.trunc(this.toNum(value ?? 0)));
      else if (conv === "u") out = String(Math.abs(Math.trunc(this.toNum(value ?? 0))));
      else if (conv === "x") out = Math.trunc(this.toNum(value ?? 0)).toString(16);
      else if (conv === "X") out = Math.trunc(this.toNum(value ?? 0)).toString(16).toUpperCase();
      else if (conv === "o") out = Math.trunc(this.toNum(value ?? 0)).toString(8);
      else if (conv === "f") out = this.toNum(value ?? 0).toFixed(prec === undefined ? 6 : parseInt(prec, 10));
      else if (conv === "e" || conv === "E") {
        out = this.toNum(value ?? 0).toExponential(prec === undefined ? 6 : parseInt(prec, 10));
        if (conv === "E") out = out.toUpperCase();
      } else out = String(this.toNum(value ?? 0));
      if (flags.includes("+") && !out.startsWith("-") && /[dieEf]/.test(conv)) out = "+" + out;
      if (w > out.length) {
        const zero = flags.includes("0") && /[dixXofe]/.test(conv);
        out = flags.includes("-") ? out.padEnd(w, " ") : out.padStart(w, zero ? "0" : " ");
      }
      return out;
    });
  }
}

export function runLua(src: string): { values: LuaValue[]; output: string[] } {
  const interp = new Interpreter();
  const values = interp.run(src);
  return { values, output: interp.out };
}
