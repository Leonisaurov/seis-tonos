/**
 * Traductor de Lua a JavaScript.
 *
 * Parte del mismo AST que produce `parser.ts`, pero en vez de recorrerlo con
 * generadores como hace `interp.ts`, escribe JavaScript: los `local` son
 * `let`, los bucles son bucles, las closures son closures de JS y la pila es la
 * nativa del motor. El navegador carga ese JS y el mundo de valores
 * (`luaHost.ts`); no carga ni el analizador ni el walk-AST.
 *
 * Qué se traduce y qué no:
 *
 * - Se traduce el lenguaje entero salvo `goto`, `::etiqueta::`,
 *   `repeat ... until` y los atributos `<const>`/`<close>`. El traductor se
 *   niega con un mensaje claro: no emite nada aproximado.
 * - La semántica de los valores es la del servidor, compartida por
 *   `luaHost.ts` (enteros `bigint`, flotantes `number`, cadenas de bytes,
 *   tablas con parte array y hash, metamétodos, `nil` = `null`). No hay dos
 *   implementaciones que puedan separarse.
 * - `coroutine`, `load`, `loadfile`, `dofile`, `require` y `package` no pueden
 *   existir en una página traducida: necesitan el analizador o el walk-AST.
 *   El traductor lo detecta al leer el nombre y falla antes de emitir.
 *
 * El archivo generado define `export function main(H, args)`.
 */

import { parse, type Expr, type Stat, type ExprFunc } from "./parser.ts";
import { LuaError } from "./lexer.ts";

/** Nombres que sólo funcionan en el servidor. */
const NEEDS_SERVER = new Set([
  "coroutine", "load", "loadfile", "dofile", "require", "package",
]);

const RESERVED = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default",
  "delete", "do", "else", "enum", "export", "extends", "false", "finally",
  "for", "function", "if", "import", "in", "instanceof", "new", "null",
  "return", "super", "switch", "this", "throw", "true", "try", "typeof", "var",
  "void", "while", "with", "yield", "let", "static", "await", "arguments",
  "eval", "undefined", "H", "main", "Object", "Array", "Number", "String",
  "Math", "JSON", "Date", "Map", "Set", "Promise", "Symbol", "Boolean",
]);

export class EmitError extends Error {
  line: number;
  constructor(message: string, line = 0) {
    super(message);
    this.line = line;
  }
}

/** ¿La expresión puede dar varios valores? (igual que `isMulti` del walk.) */
function isMulti(e: Expr): boolean {
  return e.k === "call" || e.k === "method" || e.k === "vararg";
}

function jsNumber(v: number | bigint): string {
  if (typeof v === "bigint") return `${v}n`;
  if (Object.is(v, -0)) return "-0";
  if (Number.isNaN(v)) return "NaN";
  if (v === Infinity) return "Infinity";
  if (v === -Infinity) return "-Infinity";
  const s = String(v);
  return s === "-0" ? "-0" : s;
}

/** Cadena de bytes como literal JS de sólo ASCII: el fuente no depende de la codificación. */
function jsString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) out += '\\"';
    else if (c === 0x5c) out += "\\\\";
    else if (c === 0x0a) out += "\\n";
    else if (c === 0x0d) out += "\\r";
    else if (c === 0x09) out += "\\t";
    else if (c < 0x20 || c > 0x7e) out += `\\x${c.toString(16).padStart(2, "0")}`;
    else out += s[i];
  }
  return out + '"';
}

interface FnCtx {
  params: number;
  temps: number;
  /** Contador de identificadores propios de la función (estado de bucles). */
  ident: number;
  name: string;
}

export interface EmitOptions {
  chunkName?: string;
}

class Translator {
  private lines: string[] = [];
  private ind = 0;
  /** Ámbitos léxicos de Lua: nombre → identificador JS asignado. */
  private scopes: Map<string, string>[] = [];
  /** Identificadores ya repartidos: uno por variable, sin sombras. */
  private used = new Set<string>();
  /** Locales `<const>`: asignarles es el error de Lua, no un TypeError de JS. */
  private consts = new Set<string>();

  private fns: FnCtx[] = [];

  // ------------------------------------------------------------- emisión

  private get out(): string[] {
    return this.lines;
  }

  private emit(text: string): void {
    this.lines.push("  ".repeat(this.ind) + text);
  }

  /** Variable temporal del arreglo `_$t` de la función en curso. */
  private temp(): string {
    const f = this.fns[this.fns.length - 1];
    return `_$t[${f.temps++}]`;
  }

  /** Identificador JS nuevo, para lo que necesite una variable de verdad. */
  private ident(prefix = "v"): string {
    const f = this.fns[this.fns.length - 1];
    return `_$${prefix}${f.ident++}`;
  }

  private openScope(): void {
    this.scopes.push(new Map());
  }

  private closeScope(): void {
    this.scopes.pop();
  }

  private lookup(name: string): string | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const id = this.scopes[i].get(name);
      if (id !== undefined) return id;
    }
    return null;
  }

  private bindName(name: string): string {
    let id = RESERVED.has(name) ? `${name}$` : name;
    while (this.used.has(id)) id += "$";
    this.used.add(id);
    this.scopes[this.scopes.length - 1].set(name, id);
    return id;
  }

  private guard(s: { line?: number }): void {
    if (s.line) this.emit(`H.at(${s.line}); H.tick();`);
    else this.emit("H.tick();");
  }

  private block(list: Stat[]): void {
    this.emit("{");
    this.ind++;
    this.openScope();
    for (const s of list) this.stat(s);
    this.closeScope();
    this.ind--;
    this.emit("}");
  }

  /** Cuerpo del chunk (o de una función) como lista de líneas JS. */
  program(stats: Stat[]): string {
    this.openScope();
    this.fns.push({ params: 0, temps: 0, ident: 0, name: "chunk" });
    this.emit("const _$t = [];");
    for (const s of stats) this.stat(s);
    this.fns.pop();
    this.closeScope();
    return this.lines.join("\n");
  }

  // ---------------------------------------------------------- sentencias

  private stat(s: Stat): void {
    switch (s.k) {
      case "local": {
        this.guard(s);
        if (s.attribs.includes("close")) {
          throw new EmitError(
            "<close> no se traduce: el cierre de ámbitos al salir de un bloque vive en el intérprete",
            s.line,
          );
        }
        if (s.names.length === 1 && s.exprs.length === 1 && s.exprs[0].k === "func") {
          // `local function f() ... end`: la función debe verse a sí misma, así
          // que el nombre se declara antes de escribir el cuerpo (el walk-AST
          // lo consigue porque los ámbitos se comparten por referencia).
          const id = this.bindName(s.names[0]);
          this.emit(`let ${id} = ${this.expr(s.exprs[0])};`);
          return;
        }
        const arr = this.temp();
        this.emit(`${arr} = ${this.values(s.exprs)};`);
        for (let i = 0; i < s.names.length; i++) {
          const id = this.bindName(s.names[i]);
          if (s.attribs[i] === "const") {
            this.consts.add(id);
            this.emit(`const ${id} = ${arr}[${i}] ?? null;`);
          } else {
            this.emit(`let ${id} = ${arr}[${i}] ?? null;`);
          }
        }
        return;
      }
      case "assign": {
        this.guard(s);
        // Orden del intérprete: primero los objetivos, luego los valores.
        const slots: { id: string; expr: string }[] = [];
        for (const t of s.targets) {
          if (t.k === "var") continue;
          if (t.k !== "index") throw new EmitError("no se puede asignar a esta expresión", s.line);
          const obj = this.temp();
          const key = this.temp();
          slots.push({ id: obj, expr: this.expr(t.obj) });
          slots.push({ id: key, expr: this.expr(t.key) });
        }
        for (const slot of slots) this.emit(`${slot.id} = ${slot.expr};`);
        const arr = this.temp();
        this.emit(`${arr} = ${this.values(s.exprs)};`);
        let slot = 0;
        for (let i = 0; i < s.targets.length; i++) {
          const t = s.targets[i];
          const value = `${arr}[${i}] ?? null`;
          if (t.k === "var") {
            const id = this.lookup(t.name);
            if (id !== null && this.consts.has(id)) {
              this.emit(`H.constAssign(${jsString(t.name)});`);
            } else if (id !== null) this.emit(`${id} = ${value};`);
            else this.emit(`H.setGlobal(${jsString(t.name)}, ${value});`);
          } else {
            const obj = slots[slot++];
            const key = slots[slot++];
            this.emit(`H.setIndex(${obj.id}, ${key.id}, ${value});`);
          }
        }
        return;
      }
      case "call":
        this.guard(s);
        this.emit(`${this.multi(s.e)};`);
        return;
      case "do":
        this.guard(s);
        this.block(s.body);
        return;
      case "while":
        this.guard(s);
        this.emit(`while (H.truthy(${this.expr(s.cond)})) {`);
        this.ind++;
        this.emit("H.tick();");
        this.block(s.body);
        this.ind--;
        this.emit("}");
        return;
      case "repeat": {
        // `do { cuerpo; if condicion then break } while(true)`: el bloque del
        // `do` renueva los locales en cada vuelta y la condición los ve, que es
        // exactamente la regla de `repeat ... until`.
        this.guard(s);
        this.emit("do {");
        this.ind++;
        this.emit("H.tick();");
        this.openScope();
        for (const inner of s.body) this.stat(inner);
        this.emit(`if (H.truthy(${this.expr(s.cond)})) break;`);
        this.closeScope();
        this.ind--;
        this.emit("} while (true);");
        return;
      }
      case "if": {
        this.guard(s);
        s.branches.forEach((b, i) => {
          this.emit(`${i === 0 ? "if" : "} else if"} (H.truthy(${this.expr(b.cond)})) {`);
          this.ind++;
          this.block(b.body);
          this.ind--;
        });
        if (s.orelse && s.orelse.length) {
          this.emit("} else {");
          this.ind++;
          this.block(s.orelse);
          this.ind--;
        }
        this.emit("}");
        return;
      }
      case "fornum": {
        this.guard(s);
        const st = this.ident("s");
        const step = s.step ? this.expr(s.step) : "1n";
        this.emit(
          `for (let ${st} = H.forNew(${this.expr(s.from)}, ${this.expr(s.to)}, ${step}); ` +
            `${st} !== null; ${st} = H.forStep(${st})) {`,
        );
        this.ind++;
        this.emit("H.tick();");
        this.openScope();
        const id = this.bindName(s.name);
        this.emit(`const ${id} = ${st}.i;`);
        for (const inner of s.body) this.stat(inner);
        this.closeScope();
        this.ind--;
        this.emit("}");
        return;
      }
      case "forin": {
        this.guard(s);
        this.emit("{");
        this.ind++;
        const seq = this.temp();
        const it = this.temp();
        const state = this.temp();
        const ctl = this.temp();
        this.emit(`${seq} = ${this.values(s.exprs)};`);
        this.emit(
          `${it} = ${seq}[0] ?? null, ${state} = ${seq}[1] ?? null, ${ctl} = ${seq}[2] ?? null;`,
        );
        this.emit("for (;;) {");
        this.ind++;
        this.emit("H.tick();");
        const rets = this.temp();
        const first = this.temp();
        this.emit(`${rets} = H.call(${it}, [${state}, ${ctl}]);`);
        this.emit(`${first} = ${rets}[0] ?? null;`);
        this.emit(`if (${first} === null) break;`);
        this.emit(`${ctl} = ${first};`);
        this.openScope();
        const names = s.names.map((n) => this.bindName(n));
        names.forEach((id, i) => {
          this.emit(`const ${id} = ${i === 0 ? first : `${rets}[${i}] ?? null`};`);
        });
        for (const inner of s.body) this.stat(inner);
        this.closeScope();
        this.ind--;
        this.emit("}");
        this.ind--;
        this.emit("}");
        return;
      }
      case "funcdecl": {
        this.guard(s);
        const fn = this.func(s.func, this.describe(s.target));
        const t = s.target;
        if (t.k === "var") {
          // `function f()` es azúcar de `f = function()`: escribe donde exista
          // (una local) y si no, la global.
          const id = this.lookup(t.name);
          if (id !== null) this.emit(`${id} = ${fn};`);
          else this.emit(`H.setGlobal(${jsString(t.name)}, ${fn});`);
        } else if (t.k === "index") {
          const obj = this.temp();
          const key = this.temp();
          const objExpr = this.expr(t.obj);
          const keyExpr = this.expr(t.key);
          this.emit(`${obj} = ${objExpr};`);
          this.emit(`${key} = ${keyExpr};`);
          this.emit(`H.setIndex(${obj}, ${key}, ${fn});`);
        } else throw new EmitError("no se puede asignar a esta expresión", s.line);
        return;
      }
      case "return":
        this.guard(s);
        this.emit(`return ${this.values(s.exprs)};`);
        return;
      case "break":
        this.guard(s);
        this.emit("break;");
        return;
      case "goto":
        throw new EmitError(`goto '${s.label}' no se puede traducir`, s.line);
      case "label":
        throw new EmitError(`la etiqueta '${s.name}' no se puede traducir`, s.line);
    }
  }

  private describe(t: Expr): string {
    if (t.k === "var") return t.name;
    if (t.k === "index" && t.key.k === "string") return t.key.v;
    return "?";
  }

  // --------------------------------------------------------- expresiones

  /** Expresión Lua → JS que produce UN valor. */
  private expr(e: Expr): string {
    if (isMulti(e)) return `H.one(${this.multi(e)})`;
    switch (e.k) {
      case "nil":
        return "null";
      case "true":
        return "true";
      case "false":
        return "false";
      case "number":
        return jsNumber(e.v);
      case "string":
        return jsString(e.v);
      case "var": {
        if (NEEDS_SERVER.has(e.name)) {
          throw new EmitError(
            `'${e.name}' no existe en una página traducida a JavaScript (sólo en el servidor)`,
            0,
          );
        }
        const id = this.lookup(e.name);
        return id !== null ? id : `H.getGlobal(${jsString(e.name)})`;
      }
      case "paren":
        return this.expr(e.e);
      case "index":
        return `H.index(${this.expr(e.obj)}, ${this.expr(e.key)}, 0, ${jsString(this.hint(e))})`;
      case "un":
        return `H.unary(${jsString(e.op)}, ${this.expr(e.e)})`;
      case "bin":
        return this.binary(e);
      case "and": {
        const t = this.temp();
        return `(${t} = ${this.expr(e.l)}, H.truthy(${t}) ? ${this.expr(e.r)} : ${t})`;
      }
      case "or": {
        const t = this.temp();
        return `(${t} = ${this.expr(e.l)}, H.truthy(${t}) ? ${t} : ${this.expr(e.r)})`;
      }
      case "table": {
        const pos: string[] = [];
        const kv: string[] = [];
        let extra = "null";
        const positional = e.items.filter((i) => i.key === null);
        const keyed = e.items.filter((i) => i.key !== null);
        positional.forEach((item, i) => {
          if (i === positional.length - 1 && isMulti(item.value)) extra = this.multi(item.value);
          else pos.push(this.expr(item.value));
        });
        for (const item of keyed) {
          kv.push(`[${this.expr(item.key as Expr)}, ${this.expr(item.value)}]`);
        }
        const tail = extra === "null" ? "null" : `(${extra})`;
        return `H.mkTable([${pos.join(", ")}], ${tail}, [${kv.join(", ")}])`;
      }
      case "func":
        return this.func(e, "?");
      default: {
        const bad = e as unknown as { k: string };
        throw new EmitError(`expresión '${bad.k}' sin traducir`, 0);
      }
    }
  }

  private binary(e: Expr & { k: "bin" }): string {
    const a = this.expr(e.l);
    const b = this.expr(e.r);
    switch (e.op) {
      case "..":
        return `H.concat(${a}, ${b})`;
      case "==":
        return `H.eq(${a}, ${b})`;
      case "~=":
        return `!H.eq(${a}, ${b})`;
      case "<":
        return `H.lt(${a}, ${b})`;
      case "<=":
        return `H.le(${a}, ${b})`;
      case ">":
        return `H.lt(${b}, ${a})`;
      case ">=":
        return `H.le(${b}, ${a})`;
      default:
        return `H.arith(${jsString(e.op)}, ${a}, ${b})`;
    }
  }

  /** Pista del origen de un valor, como `originHint` del walk-AST. */
  private hintFor(e: Expr): string {
    if (e.k === "var") {
      return this.lookup(e.name) !== null
        ? ` (local '${e.name}')`
        : ` (global '${e.name}')`;
    }
    if (e.k === "index" && e.key.k === "string") return ` (field '${e.key.v}')`;
    if (e.k === "index" && e.obj.k === "var") return ` (field '${e.obj.name}')`;
    return "";
  }

  private hint(e: Expr & { k: "index" }): string {
    const obj = e.obj;
    if (obj.k === "var") {
      return this.lookup(obj.name) !== null
        ? ` (local '${obj.name}')`
        : ` (global '${obj.name}')`;
    }
    if (obj.k === "index" && obj.key.k === "string") return ` (field '${obj.key.v}')`;
    return "";
  }

  /** Expresión Lua → JS que produce la lista de valores entera. */
  private multi(e: Expr): string {
    switch (e.k) {
      case "call":
        return `H.call(${this.expr(e.fn)}, ${this.values(e.args)}, ${jsString(this.hintFor(e.fn))})`;
      case "method":
        return `H.method(${this.expr(e.obj)}, ${jsString(e.name)}, ${this.values(e.args)})`;
      case "vararg":
        return `H.rest(_$a, ${this.fns[this.fns.length - 1].params})`;
      default:
        return `[${this.expr(e)}]`;
    }
  }

  /** Lista de expresiones, con la regla de expansión del último elemento. */
  private values(exprs: Expr[]): string {
    if (!exprs.length) return "[]";
    const items = exprs.map((e) => this.expr(e));
    const last = exprs[exprs.length - 1];
    if (isMulti(last)) {
      return `H.list([${items.slice(0, -1).join(", ")}], ${this.multi(last)})`;
    }
    return `H.list([${items.join(", ")}], null)`;
  }

  // ----------------------------------------------------------- funciones

  /** `H.fn(nombre, (_$a) => { ... })`: una closure JS como valor-función Lua. */
  private func(f: ExprFunc, name: string): string {
    const savedLines = this.lines;
    const savedInd = this.ind;
    const body: string[] = [];
    this.lines = body;
    this.ind = 0;
    this.openScope();
    this.fns.push({ params: f.params.length, temps: 0, ident: 0, name });
    this.emit("const _$t = [];");
    f.params.forEach((p, i) => {
      const id = this.bindName(p);
      this.emit(`const ${id} = _$a[${i}] ?? null;`);
    });
    for (const s of f.body) this.stat(s);
    this.fns.pop();
    this.closeScope();
    this.lines = savedLines;
    this.ind = savedInd;

    const text = body.map((l) => "  " + l).join("\n");
    return `H.fn(${jsString(name)}, (_$a) => {\n${text}\n    return [];` + "})";
  }
}

/** Traduce un chunk de Lua a un módulo ES con `export function main(H, args)`. */
export function transpile(source: string, options: EmitOptions = {}): string {
  const chunkName = options.chunkName ?? "=cliente";
  let ast: Stat[];
  try {
    ast = parse(source);
  } catch (err) {
    if (err instanceof LuaError) throw new EmitError(`error de sintaxis: ${err.message}`, err.line);
    throw err;
  }
  const t = new Translator();
  const body = t.program(ast);
  return [
    "/* Traducido de Lua por scripts/build-client.mjs — no editar a mano. */",
    `/* Chunk: ${chunkName.replace(/["\\]/g, "")} */`,
    "export function main(H, _$a) {",
    body,
    "  return [];",
    "}",
    "",
  ].join("\n");
}

export { Translator };
