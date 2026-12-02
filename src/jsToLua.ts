/**
 * Traductor JavaScript → Lua.
 *
 * `emit.ts` hace el camino inverso (Lua → JavaScript, para que el navegador
 * ejecute Lua sin intérprete). Éste traduce JavaScript a Lua, que es lo que
 * hace falta para poder *trabajar* en Lua sobre código que llegó de JavaScript.
 *
 * ## El modelo de valores
 *
 * Lua parte los números en entero y flotante; JavaScript tiene uno solo (un
 * doble). Para que el traducido sea JavaScript de verdad, la aritmética no se
 * emite nunca tal cual: pasa por `J.*`, que aplica el estándar (división
 * siempre flotante, resto con el signo del dividendo, enteros que se vuelven
 * flotantes al salir de 2^53, `+` que concatena si alguno de los dos es
 * cadena). La verdad también: `if (x)` no puede ser `if x` en Lua porque `0` y
 * `""` son verdaderos allí y falsos aquí, así que sale `J.t(x)`.
 *
 * Los arreglos de JavaScript son tablas Lua indexadas **desde 0** con un campo
 * `n`, para que `a[0]` se traduzca sin desplazar nada y el Lua generado siga
 * pareciendo JavaScript. Los objetos son tablas normales. Las cadenas son
 * cadenas, pero con longitud e índices en puntos de código UTF-8, como JS.
 *
 * ## Lo que se rechaza, con línea
 *
 * `import`/`export`, `async`/`await`/promesas, `function*`/`yield`, expresiones
 * regulares, `this` fuera de un método, `arguments`, `with`, `eval`, plantillas
 * etiquetadas, accesores `get`/`set`, `debugger`, y `break`/`continue` dentro
 * de un bloque `try` (no hay dónde apoyarlos: el `try` se traduce con `pcall`,
 * que corta la pila). Ninguno se aproxima: se niega y se dice qué hacer.
 *
 * ## Límites conocidos del modelo (documentados, no ocultos)
 *
 * - `null` y `undefined` se juntan en `nil`. El prelude no puede distinguirlos
 *   y `J.tipoDe(nil)` dice `"undefined"`. Un programa que haga
 *   `x === null` sobre algo que puede ser `undefined` se comporta igual, pero
 *   `J.str(null)` da `"undefined"` en vez de `"null"`.
 * - El orden de `for-in` y `Object.keys` sí se respeta (el prelude guarda el
 *   orden de inserción), pero `J.pertenece` sobre claves añadidas con
 *   `J.escribe` depende de la tabla base.
 * - Los errores de Lua traen su propio texto: `J.errorAJS` quita el prefijo de
 *   posición, pero el mensaje interno no es idéntico al de V8.
 */

import type { JClass, JExpr, JFn, JPat, JProgram, JStat } from "./jsParser.ts";

export class TraductorError extends Error {
  line: number;
  constructor(message: string, line: number) {
    super(line > 0 ? `${message} (línea ${line})` : message);
    this.name = "TraductorError";
    this.line = line;
  }
}

/** Palabras que Lua reserva y JavaScript no: hay que renombrarlas. */
const RESERVADAS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function", "goto",
  "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true",
  "until", "while", "self",
]);

/** Propiedades que en JavaScript son método y no deben leerse como valor. */
const PISTA_METODOS_ARR = new Set([
  "map", "filter", "forEach", "reduce", "slice", "join", "push", "pop", "indexOf",
  "includes", "concat", "find", "some", "every", "sort", "reverse", "at", "flat",
]);
const PISTA_CADENA = new Set([
  "toUpperCase", "toLowerCase", "trim", "trimStart", "trimEnd", "split", "join",
  "toString", "toFixed", "padStart", "padEnd", "charAt", "replace", "replaceAll", "concat",
]);
const PISTA_ARREGLO = new Set(["map", "filter", "slice", "split", "concat", "sort", "reverse", "keys", "values", "entries", "from", "of", "flat"]);
const PISTA_NUM = new Set(["length", "size", "indexOf", "lastIndexOf", "charCodeAt", "codePointAt", "search", "valueOf", "round", "floor", "ceil", "abs", "max", "min", "pow", "sqrt", "random"]);

type Pista = "str" | "num" | "arr" | "obj" | "fn" | "bool" | "?" | "nil";

interface MarcoBucle {
  /** Etiqueta Lua a la que salta `break` (o null: se usa la palabra `break`). */
  ruptura: string | null;
  /** Etiqueta Lua de fin de iteración para `continue`. */
  sigue: string;
  dentroTry: boolean;
}

export interface OpcionesTraduccion {
  /** Incluir el prelude al principio del Lua generado. */
  prelude?: string | null;
}

export interface Resultado {
  lua: string;
  renombrados: Array<{ de: string; a: string }>;
  lineas: number;
}

export function traducir(programa: JProgram, opciones: OpcionesTraduccion = {}): Resultado {
  const t = new Traductor();
  t.prohibidoPrimeraPasada(programa.body);
  t.registrarNombres(programa.body);
  t.sentencias(programa.body);
  const cuerpo = t.lineas.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
  const lua = opciones.prelude ? opciones.prelude + "\n\n" + cuerpo : cuerpo;
  return { lua, renombrados: t.renombrados, lineas: lua.split("\n").length };
}

class Traductor {
  lineas: string[] = [];
  nivel = 0;
  renombrados: Array<{ de: string; a: string }> = [];
  private renombre = new Map<string, string>();
  private usados = new Set<string>();
  private contador = 0;
  /** Ámbitos de función: `var` hoisted + banderas del cuerpo actual. */
  private pilas: Array<{ vars: Map<string, string>; constName: string | null }> = [{ vars: new Map(), constName: null }];
  private bucles: MarcoBucle[] = [];
  private enTry = 0;
  private pistaVars = new Map<string, Pista>();
  private selfActual = false;
  /** Nombre de la clase en curso, para `super`. */
  private claseActual: string | null = null;

  // ---------------------------------------------------------- utilidades

  /**
   * Los identifiers del fuente van a `usados` antes de emitir, para que
   * `nueva()` no los pise. Un temporal que coincida con una variable del
   * programa produce Lua válido que declara otra cosa: la prueba falla con
   * salida distinta y la causa queda cinco líneas más arriba.
   */
  registrarNombres(n: unknown): void {
    if (Array.isArray(n)) {
      for (const x of n) this.registrarNombres(x);
      return;
    }
    if (n === null || typeof n !== "object") return;
    for (const [clave, valor] of Object.entries(n as Record<string, unknown>)) {
      if ((clave === "name" || clave === "id") && typeof valor === "string" && /^[A-Za-z_$][\w$]*$/.test(valor)) {
        this.usados.add(valor.replace(/\$/g, "_"));
      } else {
        this.registrarNombres(valor);
      }
    }
  }

  /**
   * Nombre temporal. Se comprueba contra los identifiers del programa: si el
   * traductor mintara `p1` y el fuente tuviera una variable `p1`, el Lua
   * generado sería válido pero declararía otra cosa, y el fallo saldría como
   * salida distinta en cualquier prueba, lejos de su causa.
   */
  nueva(prefix: string): string {
    for (;;) {
      this.contador++;
      const nombre = `${prefix}${this.contador}`;
      if (!this.usados.has(nombre)) {
        this.usados.add(nombre);
        return nombre;
      }
    }
  }

  linea(texto: string): void {
    // Lua no usa punto y coma obligatorio, así que una sentencia que empieza
    // con `(` se funde con la anterior: `dofile("x")\n(f)(a)` es una llamada a
    // lo que devolvió dofile. El envoltorio de `(function() … end)()` que
    // producen `++`, `||` o el ternario cae justo en ese caso, y sólo en
    // posición de sentencia, así que aquí se corta con un `;` vacío.
    if (texto.startsWith("(")) texto = ";" + texto;
    this.lineas.push(texto === "" ? "" : "  ".repeat(this.nivel) + texto);
  }

  nombreDe(n: string): string {
    if (!RESERVADAS.has(n)) return n;
    let alterno = this.renombre.get(n);
    if (!alterno) {
      const base = "js_" + n;
      alterno = base;
      this.renombre.set(n, alterno);
      this.renombrados.push({ de: n, a: alterno });
    }
    return alterno;
  }

  cadenaLua(s: string): string {
    let out = '"';
    for (const ch of s) {
      if (ch === '"') out += '\\"';
      else if (ch === "\\") out += "\\\\";
      else if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else if (ch === "\0") out += "\\0";
      else out += ch;
    }
    return out + '"';
  }

  /** Clave de tabla: `a = …` cuando puede ser nombre, `["a b"] = …` si no. */
  clave(nombre: string): string {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(nombre) && !RESERVADAS.has(nombre)) return nombre;
    return `[${this.cadenaLua(nombre)}]`;
  }

  private prohibidoPrimeraPasada(body: JStat[]): void {
    const ver = (n: unknown, raiz: boolean): void => {
      if (!n || typeof n !== "object") return;
      const o = n as Record<string, unknown>;
      const linea = (o.line as number) ?? 0;
      if (o.k === "seqTag") {
        const nombres: Record<string, string> = {
          await: "`await`: no hay promesas en Lua (reestructura con coroutine si hace falta)",
          yield: "`yield`: en Lua son coroutine.create / coroutine.yield",
          yield0: "`yield` sin valor",
          tagged: "una plantilla etiquetada",
          newtarget: "`new.target`",

        };
        const q = nombres[o.tag as string];
        if (q) throw new TraductorError(`no se puede traducir ${q}`, linea);
      }
      if (o.k === "regex") throw new TraductorError("una expresión regular: los patrones de Lua no son los de JavaScript", linea);
      if (o.k === "fn") {
        if (o.generator) throw new TraductorError("`function*`: usa coroutine en Lua", linea);
        if (o.async) throw new TraductorError("una función `async`: no hay promesas en Lua", linea);
        if (o.usaArguments) throw new TraductorError("`arguments`: usa `...` (varargs) en Lua", linea);
      }
      if (o.k === "obj") {
        for (const pr of o.props as Array<{ kind: string }>) {
          if (pr.kind === "fn" && (pr as { modo: string }).modo !== "method") {
            throw new TraductorError("un accesor `get`/`set` de objeto literal", linea);
          }
        }
      }
      if (o.k === "name" && !raiz && (o.name === "arguments" || o.name === "eval")) {
        throw new TraductorError(`\`${o.name}\` no tiene traducción directa a Lua`, linea);
      }
      if (o.k === "import") throw new TraductorError("`import`: los módulos de JavaScript no se parecen a los de Lua", linea);
      if (o.k === "export") throw new TraductorError("`export`", linea);
      if (o.k === "debugger") throw new TraductorError("`debugger`", linea);
      for (const kk of Object.keys(o)) {
        if (kk === "k" || kk === "line" || kk === "col") continue;
        const v = o[kk];
        if (Array.isArray(v)) for (const x of v) ver(x, false);
        else if (v && typeof v === "object") ver(v, false);
      }
    };
    for (const s of body) {
      if (s.k === "import") throw new TraductorError("`import`: los módulos de JavaScript no se parecen a los de Lua", s.line);
      if (s.k === "export") throw new TraductorError("`export`: el Lua generado es un programa, no un módulo", s.line);
      if (s.k === "debugger") throw new TraductorError("`debugger` no existe en Lua", s.line);
      ver(s, true);
    }
  }

  // ---------------------------------------------------------- sentencias

  sentencias(stats: JStat[]): void {
    for (const s of stats) this.sentencia(s);
  }

  /** Envuelve un cuerpo de bloque respetando el ámbito nuevo de `let`. */
  private bloqueDe(body: JStat | JStat[], interior?: () => void): void {
    this.linea("do");
    this.nivel++;
    if (interior) interior();
    if (Array.isArray(body)) this.sentencias(body);
    else this.sentencia(body);
    this.nivel--;
    this.linea("end");
  }

  sentencia(s: JStat): void {
    switch (s.k) {
      case "empty":
        return;
      case "decl":
        return this.declaracion(s);
      case "expr":
        this.linea(this.sentenciaExpr(s.e));
        return;
      case "block":
        return this.bloqueDe(s.body);
      case "if": {
        this.linea(`if ${this.cond(s.c)} then`);
        this.nivel++;
        this.cuerpoSuelto(s.then);
        this.nivel--;
        let alter = s.alt;
        while (alter) {
          if (alter.k === "if") {
            this.linea(`elseif ${this.cond(alter.c)} then`);
            this.nivel++;
            this.cuerpoSuelto(alter.then);
            this.nivel--;
            alter = alter.alt;
            continue;
          }
          this.linea("else");
          this.nivel++;
          this.cuerpoSuelto(alter);
          this.nivel--;
          alter = null;
        }
        this.linea("end");
        return;
      }
      case "while": {
        const ctx = this.entraBucle(null);
        this.linea(`while ${this.cond(s.c)} do`);
        this.nivel++;
        this.cuerpoBucle(s.body);
        this.nivel--;
        this.linea("end");
        this.sALe(ctx);
        return;
      }
      case "dowhile": {
        const ctx = this.entraBucle(null);
        this.linea("repeat");
        this.nivel++;
        this.cuerpoBucle(s.body);
        this.nivel--;
        this.linea(`until ${this.cond(s.c)};`);
        this.sALe(ctx);
        return;
      }
      case "for":
        return this.bucleFor(s);
      case "forof":
        return this.bucleForDe(s, "of");
      case "forin":
        return this.bucleForDe(s, "in");
      case "return":
        return this.retorno(s);
      case "break":
      case "continue":
        return this.salto(s);
      case "throw":
        this.linea(`J.lanza(${this.expr(s.e)});`);
        return;
      case "try":
        return this.intento(s);
      case "switch":
        return this.conmutador(s);
      case "label":
        return this.etiquetado(s);
      case "fn":
        return this.funcDeclarada(s.name, s.fn, s.line);
      case "class":
        return this.clase(s.cls, s.name);
      default:
        throw new TraductorError(`no sé traducir la sentencia \`${(s as { k: string }).k}\``, (s as { line: number }).line ?? 0);
    }
  }

  /**
   * Expresión usada como sentencia: no hace falta el envoltorio que devuelve
   * el valor, así que sale un Lua limpio (`i = i + 1` en vez de una IIFE).
   */
  private sentenciaExpr(e: JExpr): string {
    switch (e.k) {
      case "seq":
        return e.items.map((x) => this.sentenciaExpr(x)).join(" ");
      case "upd": {
        const x = e.e;
        // `x++` es `ToNumber(x) + 1`: sobre `undefined` da NaN, no un error. El
        // `+` crudo de Lua revienta con nil, así que lo que no se sabe número
        // pasa por `J.num` (`o4.n++` imprimía `NaN NaN` en Node y cortaba en Lua).
        const mas = (lectura: string) => this.sumando(x, lectura, e.op === "++" ? 1 : -1);
        if (x.k === "name") return `${this.nombreDe(x.name)} = ${mas(this.nombreDe(x.name))};`;
        if (x.k === "member") {
          const base = this.receptorParaEscritura(x);
          const tmp = this.nueva("w");
          return `${base.definicion}local ${tmp} = ${this.expr(x)}; ${this.escritura(x, base.obj, mas(tmp))};`;
        }
        break;
      }
      case "assign": {
        const t = e.target;
        if (this.opLogica(e.op)) return this.asignacionLogica(t, e.op, this.expr(e.value), false);
        if (t.k === "name") {
          this.apuntaPista(t.name, e.value);
          const izq = this.nombreDe(t.name);
          return e.op === "="
            ? `${izq} = ${this.expr(e.value)};`
            : `${izq} = ${this.compuestoCon(t, e.op, izq, this.expr(e.value))};`;
        }
        if (t.k === "member") {
          const base = this.receptorParaEscritura(t);
          const tmp = this.nueva("w");
          const val = this.expr(e.value);
          if (e.op === "=") return `${base.definicion}local ${tmp} = ${val}; ${this.escritura(t, base.obj, tmp)};`;
          return `${base.definicion}local ${tmp} = ${val}; ${this.escritura(t, base.obj, this.compuestoCon(t, e.op, this.expr(t), tmp))};`;
        }
        break;
      }
      case "call":
      case "new":
        return `${this.expr(e)};`;
      default:
        // En Lua sólo son sentencia la llamada y la asignación: `x;`, `o.k;`,
        // `(1 + 2);` o `null.x;` (válidos en JavaScript, y el `null.x` lanza, que
        // es justo lo que prueba el programa) dan error de sintaxis. Se asigna a
        // un temporal desechable: evalúa el efecto y no cambia nada.
        return `local ${this.nueva("s")} = ${this.expr(e)};`;
    }
  }

  /** `||=`, `&&=`, `??=` (no `|=`, que es aritmética). */
  opLogica(op: string): boolean {
    return op === "||=" || op === "&&=" || op === "??=";
  }

  /**
   * `x ||= v`, `x &&= v`, `x ??= v`. No se reduce a `x = x || v`: el lado
   * derecho sólo se evalúa si hace falta (en `x ||= f()` con `x` verdadero, `f`
   * no se llama) y en Lua no hay `||` con la verdad de JavaScript.
   */
  private asignacionLogica(t: JExpr, op: string, valor: string, comoExpresion: boolean): string {
    const prueba = op === "||=" ? "not J.t(%s)" : op === "&&=" ? "J.t(%s)" : "(%s == nil or %s == J.NULO)";
    const tmp = this.nueva("u");
    if (t.k === "name") {
      const izq = this.nombreDe(t.name);
      const cuerpo = `local ${tmp} = ${izq}; if ${prueba.replace(/%s/g, tmp)} then ${izq} = ${valor}; end;`;
      return comoExpresion ? `(function() ${cuerpo} return ${izq}; end)()` : cuerpo;
    }
    if (t.k === "member") {
      const base = this.receptorParaEscritura(t);
      const leido = this.expr(t);
      // La escritura usa el temporal ya probado: así el receptor y el índice no
      // se calculan dos veces.
      const escribe = this.escritura(t, base.obj, tmp);
      const cuerpo = `local ${tmp} = ${leido}; if ${prueba.replace(/%s/g, tmp)} then ${escribe}; end;`;
      return comoExpresion
        ? `(function() ${base.definicion}${cuerpo} return ${tmp}; end)()`
        : `${base.definicion}${cuerpo}`;
    }
    throw new TraductorError("no sé traducir esta asignación lógica", (t as { line: number }).line ?? 0);
  }

  /** `x + 1` con la aritmética de JavaScript cuando el tipo no se conoce. */
  sumando(x: JExpr, lectura: string, delta: number): string {
    const base = this.probablementeNumero(x) ? lectura : `J.num(${lectura})`;
    return `${base} ${delta >= 0 ? "+" : "-"} ${Math.abs(delta)}`;
  }

  /** Etiquetas `L_b`/`L_c` pendientes para el bucle que sigue. */
  private pendientes: { b: string | null; c: string | null } | null = null;

  /** `if (x)_stmt` sin llaves: Lua necesita un bloque para las etiquetas. */
  private cuerpoSuelto(s: JStat): void {
    if (s.k === "block") {
      this.sentencias(s.body);
      return;
    }
    this.linea("do");
    this.nivel++;
    this.sentencia(s);
    this.nivel--;
    this.linea("end");
  }

  private entraBucle(rompeA: string | null): MarcoBucle {
    const pend = this.pendientes;
    this.pendientes = null;
    const ctx: MarcoBucle = {
      ruptura: pend?.b ?? rompeA,
      sigue: pend?.c ?? this.nueva("iter"),
      dentroTry: this.enTry > 0,
    };
    this.bucles.push(ctx);
    return ctx;
  }

  private sALe(ctx: MarcoBucle): void {
    if (ctx.ruptura) this.linea("::" + ctx.ruptura + "::;");
    this.bucles.pop();
  }

  /** Cuerpo de un bucle, con la etiqueta de `continue` al final. */
  private cuerpoBucle(body: JStat): void {
    const ctx = this.bucles[this.bucles.length - 1];
    if (body.k === "block") {
      this.sentencias(body.body);
    } else {
      this.linea("do");
      this.nivel++;
      this.sentencia(body);
      this.nivel--;
      this.linea("end");
    }
    this.linea(`::${ctx.sigue}::;`);
  }

  private bucleFor(s: Extract<JStat, { k: "for" }>): void {
    this.linea("do");
    this.nivel++;
    if (s.init) this.sentencia(s.init);
    const ctx = this.entraBucle(null);
    this.linea(`while ${s.test ? this.cond(s.test) : "true"} do`);
    this.nivel++;
    // `for (let i = 0; …)`: JavaScript crea una binding NUEVA en cada
    // iteración (por eso tres closures sobre `i` dan 0,1,2 y no 3,3,3). En Lua
    // se copia el contador al entrar en el cuerpo: el `update` de abajo sigue
    // moviendo el de fuera.
    const nombresDeLet =
      s.init && s.init.k === "decl" && s.init.kind !== "var"
        ? s.init.decls.filter((d) => d.id.k === "name").map((d) => (d.id as { name: string }).name)
        : [];
    if (nombresDeLet.length) {
      this.linea("do");
      this.nivel++;
      for (const n of nombresDeLet) {
        const nom = this.nombreDe(n);
        this.linea(`local ${nom} = ${nom};`);
      }
      this.cuerpoBucle(s.body);
      this.nivel--;
      this.linea("end");
    } else {
      this.cuerpoBucle(s.body);
    }
    if (s.update) this.linea(this.sentenciaExpr(s.update));
    this.nivel--;
    this.linea("end");
    this.sALe(ctx);
    this.nivel--;
    this.linea("end");
  }

  private bucleForDe(s: Extract<JStat, { k: "forof" } | { k: "forin" }>, modo: "of" | "in"): void {
    const coleccion = this.nueva("co");
    const i = this.nueva("k");
    this.linea("do");
    this.nivel++;
    const fuente = this.expr(s.right);
    const pista = this.pistaDe(s.right);
    if (modo === "of" && (pista === "arr" || s.right.k === "arr")) {
      // `for (const x of arreglo)` recorre el arreglo VIVO: Node lee `length` y
      // el elemento en cada paso, as que lo que el cuerpo aade se recorre y lo
      // que quita corta. Con `J.iterador` (copia) un bucle que empuja se paraba
      // en la longitud inicial, y uno que recorta imprima `undefined`.
      const arr = this.nueva("ar");
      const k = this.nueva("j");
      this.linea(`local ${arr} = ${fuente};`);
      this.linea(`local ${k} = -1;`);
      const ctx = this.entraBucle(null);
      this.linea("while true do");
      this.nivel++;
      // El contador se mueve al principio del cuerpo: as `continue` (etiqueta al
      // final) no se salta el avance, y el lmite se mide en cada vuelta.
      this.linea(`${k} = ${k} + 1;`);
      this.linea(`if not (${k} < ${arr}.n) then break; end;`);
      const item = `${arr}[${k}]`;
      if (s.left.k === "decl") {
        this.desarma(s.left.decls[0].id, item, "local", false);
      } else {
        this.linea(`${this.objetivo(s.left.e)} = ${item};`);
      }
      this.cuerpoBucle(s.body);
      this.nivel--;
      this.linea("end");
      this.sALe(ctx);
      this.nivel--;
      this.linea("end");
      return;
    }
    this.linea(`local ${coleccion} = ${modo === "of" ? `J.iterador(${fuente})` : `J.claves(${fuente})`};`);
    const ctx = this.entraBucle(null);
    this.linea(`for ${i} = 0, ${coleccion}.n - 1 do`);
    this.nivel++;
    const item = `${coleccion}[${i}]`;
    if (s.left.k === "decl") {
      this.desarma(s.left.decls[0].id, item, "local", false);
    } else {
      this.linea(`${this.objetivo(s.left.e)} = ${item};`);
    }
    this.cuerpoBucle(s.body);
    this.nivel--;
    this.linea("end");
    this.sALe(ctx);
    this.nivel--;
    this.linea("end");
  }

  private retorno(s: Extract<JStat, { k: "return" }>): void {
    // En Lua `return` sólo puede ser la ÚLTIMA sentencia de un bloque, y en
    // JavaScript no: `return x; console.log("no llega")` es código normal. Se
    // envuelve en `do … end` para que lo que viene después compile.
    if (this.enTry > 0) {
      // El cuerpo del `try` va dentro de un pcall: el retorno sube el valor
      // envuelto, que es lo que deja correr el `finally` y devolver después.
      this.linea(`do return { __retorno = true, valor = ${s.value ? this.expr(s.value) : "nil"} }; end;`);
      return;
    }
    if (!s.value) {
      this.linea("do return; end;");
      return;
    }
    this.linea(`do return ${this.expr(s.value)}; end;`);
  }

  private salto(s: Extract<JStat, { k: "break" } | { k: "continue" }>): void {
    if (s.label) {
      const prefijo = s.k === "break" ? "_b" : "_c";
      this.linea(`goto ${this.nombreLuaConLabel(s.label, prefijo)};`);
      return;
    }
    if (this.enTry > 0) {
      throw new TraductorError(
        `\`${s.k}\` dentro del cuerpo de un \`try\`: el traducido lo mete en un pcall y no puede saltar a través. Saca el \`${s.k}\` del try o usa una bandera.`,
        s.line,
      );
    }
    const marco = this.bucles[this.bucles.length - 1];
    if (!marco) {
      throw new TraductorError(`\`${s.k}\` fuera de un bucle`, s.line);
    }
    if (s.k === "break") {
      if (marco.ruptura) this.linea(`goto ${marco.ruptura};`);
      else this.linea("break;");
      return;
    }
    this.linea(`goto ${marco.sigue};`);
  }

  nombreLuaConLabel(n: string, suf: string): string {
    return this.nombreDe(n) + suf;
  }

  /** Sentencia etiquetada: `L: while …` se traduce con `goto L_b` / `L_c`. */
  private etiquetado(s: Extract<JStat, { k: "label" }>): void {
    const cuerpo = s.body;
    const rb = this.nombreLuaConLabel(s.name, "_b");
    const rc = this.nombreLuaConLabel(s.name, "_c");
    const esBucle = ["while", "for", "dowhile", "forof", "forin"].includes(cuerpo.k);
    if (esBucle) {
      // Las etiquetas van DENTRO del bucle: `L_c` al final del cuerpo (es un
      // continue) y `L_b` después del bucle. Si se emitieran alrededor, el
      // `continue L` se saldría del bucle en vez de pasar a la iteración.
      this.pendientes = { b: null, c: rc };
      const antes = this.bucles.length;
      this.sentencia(cuerpo);
      const marco = this.bucles[antes - 1];
      if (marco) marco.ruptura = rb;
      this.linea(`::${rb}::;`);
      return;
    }
    if (cuerpo.k === "block" || cuerpo.k === "switch" || cuerpo.k === "if") {
      this.linea("do");
      this.nivel++;
      if (cuerpo.k === "block") this.sentencias(cuerpo.body);
      else this.sentencia(cuerpo);
      this.linea(`::${rb}::;`);
      this.nivel--;
      this.linea("end");
      return;
    }
    this.linea("do");
    this.nivel++;
    this.sentencia(cuerpo);
    this.linea(`::${rb}::;`);
    this.nivel--;
    this.linea("end");
  }

  private intento(s: Extract<JStat, { k: "try" }>): void {
    const fTry = this.nueva("ftry");
    const res = this.nueva("ex");
    this.linea("do");
    this.nivel++;
    // 1) El cuerpo del try va en una función: `return` sale de ella envuelto,
    //    que es lo que permite correr el finally y devolver después.
    this.linea(`local function ${fTry}()`);
    this.nivel++;
    const buclesAntes = this.bucles;
    this.bucles = [];
    this.enTry++;
    this.sentencias((s.block as Extract<JStat, { k: "block" }>).body);
    this.enTry = 0;
    this.bucles = buclesAntes;
    this.nivel--;
    this.linea("end");
    this.linea(`local ${res} = table.pack(pcall(${fTry}));`);
    if (s.final) {
      const fFin = this.nueva("ffin");
      this.linea(`local function ${fFin}()`);
      this.nivel++;
      this.sentencias((s.final as Extract<JStat, { k: "block" }>).body);
      this.nivel--;
      this.linea("end");
      // `finally` corre al salir del bloque: por el camino feliz, por el error,
      // por un `return` del catch y por `break`/`goto`. Es exactamente lo que
      // Lua promete para las variables <close>.
      this.linea(`local _cierre <close> = J.cierra(${fFin});`);
    }
    if (s.handler) {
      this.linea(`if not ${res}[1] then`);
      this.nivel++;
      this.cuerpoCatch(s, res);
      this.nivel--;
      this.linea("end");
    } else {
      this.linea(`if not ${res}[1] then error(${res}[2]); end`);
    }
    // 2) si el try devolvió, se devuelve ahora (después del cierre).
    this.linea(`if ${res}[1] and ${res}.n > 1 and ${res}[2].__retorno then return ${res}[2].valor; end`);
    this.nivel--;
    this.linea("end");
  }

  private cuerpoCatch(s: Extract<JStat, { k: "try" }>, res: string): void {
    const err = this.nueva("err");
    this.linea(`local ${err} = J.errorAJS(${res}[2]);`);
    const param = s.handler!.param;
    if (param) this.desarma(param, err, "local", false, null);
    this.sentencias((s.handler!.body as Extract<JStat, { k: "block" }>).body);
  }

  private conmutador(s: Extract<JStat, { k: "switch" }>): void {
    const disp = this.nueva("d");
    const fin = this.nueva("swfin");
    // Locales del switch: en JS comparten un único ámbito entre casos, así que
    // se declaran antes del dispatch (si no, Lua rechazaría el salto).
    const locales = new Set<string>();
    const recoger = (stats: JStat[]): void => {
      for (const st of stats) {
        if (st.k === "decl") for (const d of st.decls) this.nombresDe(d.id, locales);
        else if (st.k === "fn") locales.add(st.name);
        else if (st.k === "block") recoger(st.body);
        else if (st.k === "if") {
          if (st.then.k === "block") recoger(st.then.body);
          if (st.alt && st.alt.k === "block") recoger(st.alt.body);
        }
      }
    };
    for (const c of s.cases) recoger(c.body);
    this.linea("do");
    this.nivel++;
    this.linea(`local ${disp} = ${this.expr(s.d)};`);
    if (locales.size) this.linea(`local ${[...locales].map((n) => this.nombreDe(n)).join(", ")};`);
    // Dispatch: `case` en orden de aparición, `default` al final del if.
    let defaultIdx = -1;
    s.cases.forEach((c, i) => {
      if (c.test === null && defaultIdx < 0) defaultIdx = i;
    });
    const etiquetas = s.cases.map((_, i) => this.nueva("case"));
    let primera = true;
    s.cases.forEach((c, i) => {
      if (i === defaultIdx) return;
      const prueba = c.test ? `${disp} == ${this.expr(c.test)}` : "false";
      this.linea(`${primera ? "if" : "elseif"} ${prueba} then goto ${etiquetas[i]};`);
      primera = false;
    });
    if (defaultIdx >= 0) this.linea(`${primera ? "if" : "elseif"} true then goto ${etiquetas[defaultIdx]};`);
    this.linea(`else goto ${fin};`);
    this.linea("end");
    const marco: MarcoBucle = { ruptura: fin, sigue: this.nueva("iter"), dentroTry: this.enTry > 0 };
    this.bucles.push(marco);
    s.cases.forEach((c, i) => {
      this.linea(`::${etiquetas[i]}::;`);
      for (const st of c.body) this.sentenciaConHoisting(st, locales);
    });
    this.bucles.pop();
    this.linea(`::${fin}::;`);
    this.nivel--;
    this.linea("end");
  }

  /** Dentro de un switch, las declaraciones son asignaciones (ya declaradas). */
  private sentenciaConHoisting(st: JStat, locales: Set<string>): void {
    if (st.k === "decl" && st.decls.every((d) => d.id.k === "name" && locales.has(d.id.name))) {
      for (const d of st.decls) {
        this.linea(`${this.nombreDe((d.id as { name: string }).name)} = ${d.init ? this.expr(d.init) : "nil"};`);
      }
      return;
    }
    if (st.k === "fn" && locales.has(st.name)) {
      this.linea(`${this.nombreDe(st.name)} = ${this.fnComoExpr(st.fn, false)};`);
      return;
    }
    this.sentencia(st);
  }

  nombresDe(pat: JPat, out: Set<string>): void {
    switch (pat.k) {
      case "name":
        out.add(pat.name);
        return;
      case "def":
        this.nombresDe(pat.pat, out);
        return;
      case "rest":
        this.nombresDe(pat.pat, out);
        return;
      case "arr":
        for (const it of pat.items) if (it) this.nombresDe(it, out);
        return;
      case "obj":
        for (const pr of pat.props) this.nombresDe(pr.pat, out);
        return;
      default:
        return;
    }
  }

  // ----------------------------------------------------- declaraciones

  private declaracion(s: Extract<JStat, { k: "decl" }>): void {
    for (const d of s.decls) {
      const esVar = s.kind === "var";
      if (esVar && d.id.k === "name") {
        // `var` es de función: se declaró arriba, aquí sólo se asigna.
        const nombre = this.nombreDe(d.id.name);
        this.linea(`${nombre} = ${d.init ? this.expr(d.init) : "nil"};`);
        if (d.init) this.apuntaPista(d.id.name, d.init);
        continue;
      }
      if (d.id.k === "name") {
        const nombre = this.nombreDe(d.id.name);
        this.usados.add(nombre);
        this.linea(`local ${nombre}${s.kind === "const" ? " <const>" : ""} = ${d.init ? this.expr(d.init) : "nil"};`);
        if (d.init) this.apuntaPista(d.id.name, d.init);
        continue;
      }
      this.desarma(d.id, d.init ? this.expr(d.init) : "nil", "local", s.kind === "const", d.init ?? null);
    }
  }

  /** Desmontar un patrón sobre una expresión ya emitida. */
  private desarma(pat: JPat, fuente: string, modo: "local" | "set", conste: boolean, origen: JExpr | null): void {
    const esTemporal = fuente.includes("(") || fuente.includes("[") || /[+*/%-]/.test(fuente);
    const tmp = esTemporal || pat.k !== "name" ? this.nueva("p") : null;
    if (tmp) this.linea(`local ${tmp} = ${fuente};`);
    const base = tmp ?? fuente;
    const abrir = (p: JPat, de: string, consteLocal: boolean): void => {
      switch (p.k) {
        case "name": {
          const nombre = this.nombreDe(p.name);
          this.usados.add(nombre);
          if (modo === "local") this.linea(`local ${nombre}${consteLocal ? " <const>" : ""} = ${de};`);
          else this.linea(`${this.objetivoNombre(p.name)} = ${de};`);
          return;
        }
        case "def": {
          const v = this.nueva("v");
          this.linea(`local ${v} = ${de};`);
          this.linea(`if ${v} == nil then ${v} = ${this.expr(p.def)}; end;`);
          abrir(p.pat, v, consteLocal);
          return;
        }
        case "rest": {
          const esArreglo = de.startsWith(base) && !/J\.restObj/.test(de);
          const resto = esArreglo ? `J.rest(${base}, ${this.desdeDe(p, base)})` : de;
          abrir(p.pat, resto, false);
          return;
        }
        case "arr": {
          // Una cadena no se puede desestructurar por índice sin pasar por
          // su lista de caracteres (los índices de JS son puntos de código).
          // `de`, no `base`: `base` es la fuente del patrón más externo y está
          // capturada por el cierre; en `[[a, b] = [8, 9]] = []` enlazaría `a`
          // contra el arreglo vacío en vez de contra el defecto aplicado.
          let fuente = de;
          if (origen && this.pistaDe(origen) === "str") {
            fuente = this.nueva("it");
            this.linea(`local ${fuente} = J.iterador(${base});`);
          }
          p.items.forEach((it, i) => {
            if (!it) return;
            if (it.k === "rest") {
              abrir(it, `J.rest(${fuente}, ${i})`, false);
              return;
            }
            abrir(it, `${fuente}[${i}]`, consteLocal);
          });
          return;
        }
        case "obj": {
          for (const pr of p.props) {
            if (pr.pat.k === "rest") {
              const excluidas: string[] = [];
              for (const otro of p.props) {
                if (otro === pr || otro.key.k !== "str") continue;
                excluidas.push(this.cadenaLua(otro.key.v));
              }
              abrir(pr.pat, `J.restObj(${de}, {${excluidas.join(", ")}})`, false);
              continue;
            }
            const clave = pr.computed ? this.expr(pr.key) : pr.key.k === "str" ? this.cadenaLua(pr.key.v) : this.expr(pr.key);
            abrir(pr.pat, `${de}[${clave}]`, consteLocal);
          }
          return;
        }
        default:
          throw new TraductorError("patrón sin traducir", 0);
      }
    };
    abrir(pat, base, conste);
  }

  desdeDe(_p: JPat, _base: string): number {
    return 0;
  }

  // ----------------------------------------------------- funciones

  private funcDeclarada(nombre: string, fn: JFn, linea: number): void {
    void linea;
    const enCima = this.bucles.length === 0 && this.nivel === 0;
    void enCima;
    const nombreLua = this.nombreDe(nombre);
    if (!this.usados.has(nombreLua)) {
      this.usados.add(nombreLua);
      this.linea(`local ${nombreLua};`);
    }
    this.linea(`${nombreLua} = ${this.fnComoExpr(fn, false)};`);
  }

  /** Cuerpo de función como expresión Lua (`function(...) … end`). */
  private fnComoExpr(fn: JFn, esMetodo: boolean): string {
    const antes = this.lineas;
    const nivelAntes = this.nivel;
    const buclesAntes = this.bucles;
    const pilasAntes = this.pilas;
    const enTryAntes = this.enTry;
    const selfAntes = this.selfActual;
    const claseAntes = this.claseActual;
    const pistaAntes = new Map(this.pistaVars);

    this.lineas = [];
    this.nivel = 0;
    this.bucles = [];
    this.enTry = 0;
    this.pilas = [{ vars: new Map(), constName: null }];
    if (fn.usaThis && !esMetodo && !fn.arrow) {
      throw new TraductorError(
        "`this` en una función normal: Lua no tiene receptor implícito. Pásalo como parámetro, o conviértelo en método de objeto/clase.",
        fn.body instanceof Array ? (fn.body[0]?.line ?? 0) : (fn.body as JExpr).line,
      );
    }
    const necesitaSelf = esMetodo || fn.usaThis;
    this.selfActual = necesitaSelf;
    this.claseActual = null;

    // Lista limpia antes de `paramsDe`: lo que apunte ése son los parámetros de
    // ESTA función (los que traen desestructuración o defecto, y el `...` con
    // nombre), y aquí abajo se convierten en locales de su cuerpo. Si se
    // dejaran en la lista común, la siguiente función traducida se los
    // encontraría y emitiría un `J.args(...)` que no declara `...`.
    this.temporalesParams = [];
    this.temporalesResto = [];
    const args = this.paramsDe(fn, necesitaSelf);
    const binds = this.temporalesParams;
    const rest = this.temporalesResto;
    this.temporalesParams = [];
    this.temporalesResto = [];
    this.linea(`function (${args})`);
    this.nivel++;
    for (const r of rest) {
      // El receptor no se quita: va nombrado en la cabecera (`function (self, ...)`)
      // as que `...` ya empieza en el primer argumento de JavaScript. Habra
      // `select(2, ...)` y perda el primero: `new D(4, 5, 6)` con
      // `constructor(...ns)` daba ns = [5, 6].
      this.linea(`local ${r.nombre} <const> = J.args(...);`);
    }
    for (const t of binds) this.desarma(t.pat, t.tmp, "local", false, null);
    if (fn.body instanceof Array) this.sentencias(fn.body);
    else this.linea(`return ${this.expr(fn.body as JExpr)};`);
    this.nivel--;
    this.linea("end");

    const cuerpo = this.lineas;
    this.lineas = antes;
    this.nivel = nivelAntes;
    this.bucles = buclesAntes;
    this.pilas = pilasAntes;
    this.enTry = enTryAntes;
    this.selfActual = selfAntes;
    this.claseActual = claseAntes;
    this.pistaVars = pistaAntes;

    const sangria = "  ".repeat(nivelAntes);
    const texto = cuerpo
      .map((l, i) => (i === 0 ? l : sangria + l))
      .join("\n");
    return texto;
  }

  private paramsDe(fn: JFn, conSelf: boolean): string {
    const partes: string[] = conSelf ? ["self"] : [];
    let resto = false;
    for (const p of fn.params) {
      if (p.k === "rest") {
        partes.push("...");
        const nombre = p.pat.k === "name" ? this.nombreDe(p.pat.name) : null;
        if (nombre) {
          this.usados.add(nombre);
          // Se rellena al principio del cuerpo: `local resto = J.argsRest(...)`.
          this.temporalesResto.push({ nombre });
        }
        resto = true;
        continue;
      }
      if (p.k === "name") {
        partes.push(this.nombreDe(p.name));
        this.usados.add(this.nombreDe(p.name));
        continue;
      }
      const tmp = this.nueva("a");
      partes.push(tmp);
      this.temporalesParams.push({ tmp, pat: p });
    }
    return partes.join(", ");
  }

  private temporalesParams: Array<{ tmp: string; pat: JPat }> = [];
  private temporalesResto: Array<{ nombre: string }> = [];

  // ----------------------------------------------------- clases

  private clase(cls: JClass, nombre: string | null): string {
    const nombreLua = nombre ? this.nombreDe(nombre) : this.nueva("cls");
    if (!this.usados.has(nombreLua)) {
      this.linea(`local ${nombreLua};`);
      this.usados.add(nombreLua);
    }
    const base = cls.superClass ? this.expr(cls.superClass) : "nil";
    // El prelude registra la clase con su constructor (`J.clase(base, ctor)`)
    // para poder resolver `super(...)`: sin ese registro no sabe de qué clase
    // viene el método en ejecución. Se emite el constructor primero y se pasa.
    const nombreCtor = this.nueva("ctor");
    const ctor = cls.members.find((m) => m.kind === "ctor");
    const campos = cls.members.filter((m) => (m.kind === "field" || m.kind === "staticField") && m.value);
    const camposInst = campos.filter((m) => m.kind === "field");
    const antesSelf = this.selfActual;
    const antesClase = this.claseActual;
    this.selfActual = true;
    this.claseActual = nombreLua;
    if (ctor || camposInst.length) {
      // El constructor: `super` implícito cuando hay base + campos de instancia.
      const paramsCtor = ctor ? this.paramsDe(ctor.fn!, true) : "";
      const sinSelf = paramsCtor === "self" ? "" : paramsCtor.replace(/^self, /, "");
      const bindsC = this.temporalesParams;
      const restC = this.temporalesResto;
      this.temporalesParams = [];
      this.temporalesResto = [];
      this.linea(`local function ${nombreCtor}(self${sinSelf ? ", " + sinSelf : ""})`);
      this.nivel++;
      // Igual que en `fnComoExpr`: los parámetros con desestructuración, con
      // defecto, y el `...` con nombre se enlazan al principio del cuerpo.
      for (const r of restC) this.linea(`local ${r.nombre} <const> = J.args(...);`);
      for (const t of bindsC) this.desarma(t.pat, t.tmp, "local", false, null);
      if (!ctor && cls.superClass) this.linea(`J.super(${base}, self);`);
      for (const m of camposInst) {
        this.linea(`self.${this.propSegura(m.key.k === "str" ? m.key.v : "?")} = ${this.expr(m.value!)};`);
      }
      if (ctor) {
        const antes = this.lineas;
        const nivelAntes = this.nivel;
        this.lineas = [];
        this.nivel = 0;
        this.enTry = 0;
        this.sentencias((ctor.fn!.body as JStat[]));
        const cuerpo = this.lineas;
        this.lineas = antes;
        this.nivel = nivelAntes;
        for (const l of cuerpo) this.linea(l);
      }
      this.nivel--;
      this.linea("end");
    }
    this.linea(`${nombreLua} = J.clase(${base}, ${ctor || camposInst.length ? nombreCtor : "nil"});`);
    for (const m of cls.members) {
      if (m.kind === "method" || m.kind === "staticMethod") {
        const destino = m.kind === "method" ? nombreLua : `${nombreLua}.statico`;
        if (m.kind === "staticMethod") this.linea(`${nombreLua}.statico = ${nombreLua}.statico or {};`);
        const clave = m.key.k === "str" ? this.propSegura(m.key.v) : `[${this.expr(m.key)}]`;
        // `A.["repeat"] = …` no es Lua: con corchetes no lleva punto delante.
        this.linea(`${destino}${clave.startsWith("[") ? "" : "."}${clave} = ${this.fnComoExpr({ ...m.fn!, method: m.kind === "method" }, m.kind === "method")};`);
      }
    }
    this.selfActual = antesSelf;
    this.claseActual = antesClase;
    for (const m of campos) {
      if (m.kind !== "staticField") continue;
      const clave = m.key.k === "str" ? this.propSegura(m.key.v) : `[${this.expr(m.key)}]`;
      this.linea(`${nombreLua}.${clave} = ${this.expr(m.value!)};`);
    }
    return nombreLua;
  }

  propSegura(n: string): string {
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(n) && !RESERVADAS.has(n) ? n : `[${this.cadenaLua(n)}]`;
  }

  // ----------------------------------------------------- expresiones

  expr(e: JExpr): string {
    switch (e.k) {
      case "num":
        return String(e.v);
      case "bigint":
        return `${e.v}`;
      case "str":
        return this.cadenaLua(e.v);
      case "bool":
        return e.v ? "true" : "false";
      case "null":
        // El prelude distingue `J.NULO` de `nil`: así `String(null)` da "null",
        // `Number(null)` da 0 y `typeof null` da "object", como en JavaScript.
        return "J.NULO";
      case "undef":
        return "nil";
      case "name":
        if (e.name === "NaN") return "(0 / 0)";
        if (e.name === "Infinity") return "math.huge";
        return this.nombreDe(e.name);
      case "this":
        if (!this.selfActual) throw new TraductorError("`this` fuera de un método: Lua no tiene receptor implícito", e.line);
        return "self";
      case "super":
        // El prelude resuelve `super.x` desde la pila de marcos de clase.
        return "J.SUPER";
      case "tmpl": {
        const trozos = e.parts.map((p) => ("s" in p ? this.cadenaLua(p.s) : `J.str(${this.expr(p.e)})`));
        if (!trozos.length) return '""';
        return trozos.length === 1 ? trozos[0] : trozos.join(" .. ");
      }
      case "arr": {
        const partes = e.items.map((a) => (a.spread ? `J.ext(${this.expr(a.e)})` : this.expr(a.e)));
        return `J.arr(${partes.join(", ")})`;
      }
      case "obj":
        return this.objetoLiteral(e);
      case "fn":
        return this.fnComoExpr(e, e.method);
      case "class":
        return this.clase(e.cls, null);
      case "member":
        return this.acceso(e);
      case "call":
        return this.llamada(e);
      case "new": {
        const c = e.callee;
        if (c.k === "name" && (c.name === "Map" || c.name === "Set" || c.name === "WeakMap")) {
          return `J.${c.name === "WeakMap" ? "map" : c.name.toLowerCase()}(${this.invoc(e.args)})`;
        }
        return `J.nuevo(${this.expr(c)}${e.args.length ? ", " + this.invoc(e.args) : ""})`;
      }
      case "un":
        return this.unario(e);
      case "bin":
        return this.binario(e);
      case "logic":
        return this.logica(e);
      case "cond": {
        const v = this.nueva("q");
        return `(function() local ${v} = ${this.expr(e.c)}; if ${this.condVar(v)} then return ${this.expr(e.a)} else return ${this.expr(e.b)} end end)()`;
      }
      case "assign":
        return this.asignacionExpresion(e);
      case "upd":
        return this.actualiza(e);
      case "seq": {
        const partes = e.items.map((x) => this.expr(x));
        const sueltos = partes.slice(0, -1).map((p) => p + ";");
        return `(function() ${sueltos.join(" ")} return ${partes[partes.length - 1]}; end)()`;
      }
      case "paren": {
        const interior = this.expr(e.e);
        // En Lua no se puede llamar a un literal de función sin parentear:
        // `function() … end()` es error de sintaxis, `(function() … end)()` no.
        return e.e.k === "fn" ? `(${interior})` : interior;
      }
      case "spread":
        throw new TraductorError("`...` fuera de una llamada, un arreglo o un patrón", e.line);
      case "seqTag": {
        if (e.tag === "supercall") {
          const inner = e.e as Extract<JExpr, { k: "call" }>;
          return `J.SUPER(${this.invoc(inner.args)})`;
        }
        throw new TraductorError(`no sé traducir \`${e.tag}\``, e.line);
      }
      case "regex":
        throw new TraductorError("una expresión regular", e.line);
      default:
        throw new TraductorError(`no sé traducir la expresión \`${(e as { k: string }).k}\``, (e as { line: number }).line ?? 0);
    }
  }

  /**
   * Literal de objeto. Se emite SIEMPRE como `J.obj(clave, valor, …)`: la
   * constructora de tablas de Lua no conserva el orden de inserción, y el
   * orden de `Object.keys`/`JSON.stringify` es observable en JavaScript.
   */
  private objetoLiteral(e: Extract<JExpr, { k: "obj" }>): string {
    const partes: string[] = [];
    for (const pr of e.props) {
      if (pr.kind === "fn") {
        const clave = pr.key.k === "str" ? this.cadenaLua(pr.key.v) : pr.key.k === "num" ? this.cadenaLua(String(pr.key.v)) : this.expr(pr.key);
        const fun = this.lineaDentro(this.fnComoExpr({ ...pr.fn, method: true }, true));
        partes.push(pr.computed ? `(${clave})` : clave, fun);
        continue;
      }
      if (pr.value.k === "spread") {
        partes.push("J.extinto(" + this.expr(pr.value.e) + ")");
        continue;
      }
      const clave = pr.computed
        ? this.expr(pr.key)
        : pr.key.k === "num"
          ? this.cadenaLua(String(pr.key.v))
          : pr.key.k === "str"
            ? this.cadenaLua(pr.key.v)
            : this.expr(pr.key);
      partes.push(clave, this.expr(pr.value));
    }
    return `J.obj(${partes.join(", ")})`;
  }

  /** Un literal de función no puede ir en medio de una línea de tabla. */
  lineaDentro(fun: string): string {
    return fun.replace(/\n/g, "\n" + "  ".repeat(this.nivel + 1));
  }

  acceso(e: Extract<JExpr, { k: "member" }>): string {
    const obj = this.expr(e.obj);
    const pista = this.pistaDe(e.obj);
    // Cadena opcional sobre algo que se sabe que es nada: `null?.x` no lee nada,
    // vale `undefined`. Sin este corte el acceso se iba por `J.prop` (que lanza,
    // bien para `null.x`) y la variante opcional reventaba la página.
    if (e.optional && (pista === "?" || pista === "nil" || pista === "J.NULO")) return "nil";
    if (!e.computed && e.prop.k === "str") {
      const prop = e.prop.v;
      if (prop === "length" && (pista === "str" || pista === "arr")) {
        return pista === "arr" ? `${obj}.n` : `J.prop(${obj}, "length")`;
      }
      if (pista === "str") return `J.prop(${obj}, ${this.cadenaLua(prop)})`;
      if (pista === "?" || pista === "nil" || pista === "J.NULO") return `J.prop(${obj}, ${this.cadenaLua(prop)})`;
      if (e.optional) return `(${this.vacio(obj)} and nil or ${obj}${this.une(prop)})`;
      return `${obj}${this.une(prop)}`;
    }
    const clave = this.expr(e.prop);
    // Acceso con corchetes: se pasa por `J.at`, que es `J.prop`. En JavaScript
    // `o[5]` y `o["5"]` son la MISMA propiedad, y aquí no: el índice de una
    // tabla Lua es el valor que le eches. `porInicio[i] = []` con `i` número y
    // luego `porInicio[k]` con `k` cadena (porque `Object.keys` da cadenas)
    // daba `nil` y el error salía tres líneas más lejos. Se conserva el índice
    // crudo cuando el receptor es arreglo sabido y la clave es entera: allí las
    // claves son numéricas por los dos lados y el Lua generado se lee mejor.
    const entero = /^\d+$/.test(clave.trim());
    const directo = pista === "arr" && entero ? `${obj}[${clave}]` : `J.at(${obj}, ${clave})`;
    return e.optional ? `(${this.vacio(obj)} and nil or ${directo})` : directo;
  }

  /**
   * «Nada» para JavaScript: `undefined` (nil) o `null` (el centinela `J.NULO`).
   * Comparar sólo con `nil` se comía el `null`: `null?.x` y `null ?? d` daban el
   * centinela en vez de `undefined` y del defecto.
   */
  private vacio(v: string): string {
    return `(${v} == nil or ${v} == J.NULO)`;
  }

  /**
   * `true` cuando el静的amente es `null` o `undefined`: sirve para cortar una
   * cadena opcional (`?.`) sin emitir la lectura ni la llamada.
   */
  private nadaSabida(c: JExpr): boolean {
    if (c.k === "null" || c.k === "undef") return true;
    const p = this.pistaDe(c);
    return p === "?" || p === "nil" || p === "J.NULO";
  }

  arguementos(args: Array<{ spread: boolean; e: JExpr }>): string {
    return args.map((a) => (a.spread ? `J.despl(${this.expr(a.e)})` : this.expr(a.e))).join(", ");
  }

  /**
   * Lista de argumentos lista para meter entre paréntesis de llamada. Si hay un
   * `...`, la lista entera pasa por `J.args`, que devuelve los valores ya
   * extendidos: `f(J.args(1, J.despl(v), 2))`. En Lua slo se expande la ltima
   * expresin de la lista, y `J.despl` por s sola es UN valor (una tabla
   * marcadora), as que `Math.max(J.despl(a))`, `new C(J.despl(a))` o
   * `super(J.despl(a))` llegaban con un argumento-envoltorio en vez de los
   * elementos. Se decide por el AST (`a.spread`), no buscando la cadena
   * `J.despl(` en lo emitido: una cadena del programa poda contenerla.
   */
  invoc(args: Array<{ spread: boolean; e: JExpr }>): string {
    const partes = this.arguementos(args);
    if (!args.some((a) => a.spread)) return partes;
    // `J.args` devuelve UN arreglo (para `function f(...ns)`); lo que va en una
    // llamada es `J.argsMulti`, que devuelve los valores sueltos y así Lua los
    // expande en la posición final de la lista de argumentos.
    return `J.argsMulti(${partes})`;
  }

  llamada(e: Extract<JExpr, { k: "call" }>): string {
    const callee = e.callee;
    // Globales de JavaScript que en Lua son función del prelude, no tabla.
    const directo: Record<string, string> = {
      Number: "J.num", String: "J.str", Boolean: "J.t", isNaN: "J.isNaN",
      isFinite: "J.isFinite", parseInt: "J.parseInt", parseFloat: "J.parseFloat",
    };
    if (callee.k === "name" && directo[callee.name]) {
      return `${directo[callee.name]}(${this.invoc(e.args)})`;
    }
    // `null?.()`, `undefined?.()`: la llamada no ocurre.
    if (e.optional && this.nadaSabida(callee)) return "nil";
    if (callee.k === "member" && !callee.computed && callee.obj.k === "name" && callee.prop.k === "str") {
      const base = callee.obj.name;
      const m = callee.prop.v;
      // Espacios de nombres de JavaScript: en el prelude son funciones normales
      // (no reciben receptor), a diferencia de los métodos de arreglo/cadena.
      const ESPACIOS = new Set(["console", "Math", "JSON", "Object", "Array", "Number", "String", "Boolean", "Map", "Set"]);
      if (ESPACIOS.has(base)) return `J.${base}.${m}(${this.invoc(e.args)})`;
      if (base === "Array" && m === "isArray") return `J.esArreglo(${this.invoc(e.args)})`;
      if (base === "Array" && m === "from") return `J.iterador(${this.invoc(e.args)})`;
      if (base === "Number" && (m === "isInteger" || m === "isFinite" || m === "isNaN")) {
        return `J.${m === "isInteger" ? "Number_isInteger" : m === "isFinite" ? "Number_isFinite" : "Number_isNaN"}(${this.invoc(e.args)})`;
      }
          }
    // `super(...)` dentro de un constructor.
    if (callee.k === "seqTag" && callee.tag === "supercall") {
      const inner = callee.e as Extract<JExpr, { k: "call" }>;
      return `J.SUPER(${this.invoc(inner.args)})`;
    }
    // `a.b(...)` y `a[b](...)`: JavaScript pasa `a` como receptor.
    if (callee.k === "member") {
      const obj = this.expr(callee.obj);
      const pista = this.pistaDe(callee.obj);
      const prop = !callee.computed && callee.prop.k === "str" ? callee.prop.v : null;
      if (prop !== null && (pista === "obj" || pista === "fn" || pista === "arr")) {
        // `o:["repeat"](x)` no es Lua: el azúcar de método exige un nombre. Con
        // palabra reservada se va por `J.met`, que es la forma del contrato.
        const clave = this.propSegura(prop);
        const extra = e.args.length ? ", " + this.invoc(e.args) : "";
        const llamado = clave.startsWith("[")
          ? `(J.met(${obj}, ${clave}))(${obj}${extra})`
          : `${obj}:${clave}(${this.invoc(e.args)})`;
        if (e.optional) return `(${this.vacio(obj)} and nil or ${llamado})`;
        return llamado;
      }
      const clave = prop !== null ? this.cadenaLua(prop) : this.expr(callee.prop);
      // Un receptor que no es una variable (lleva una llamada, o un literal de
      // función multi-línea) NO puede copiarse dos veces: `J.met(o,"m")(o, …)`
      // con `o` una llamada con efectos ejecuta dos veces. `b.splice(1,2)`
      // devolvía [4,5] y dejaba b = [1] en la segunda pasada. Se guarda en un
      // temporal dentro de un IIFE, que es además la forma legible.
      if (obj.includes("\n") || /[(`]/.test(obj)) {
        const r = this.nueva("r");
        const m = this.nueva("m");
        const kk = /[(`]/.test(clave) ? this.nueva("k") : null;
        const cabecera = kk ? `local ${kk} = ${clave};` : "";
        const nombreClave = kk ?? clave;
        const interior = `local ${r} = ${obj}; ${cabecera}local ${m} = J.met(${r}, ${nombreClave}); return ${m}(${r}${e.args.length ? ", " + this.invoc(e.args) : ""});`;
        return `(function() ${interior.replace(/\n/g, "\n" + "  ".repeat(this.nivel + 1))} end)()`;
      }
      const resuelto = `J.met(${obj}, ${clave})`;
      const llamada = `(${resuelto})(${obj}${e.args.length ? ", " + this.invoc(e.args) : ""})`;
      return e.optional ? `(${this.vacio(obj)} or ${resuelto} == nil) and nil or ${llamada}` : llamada;
    }
    const fun = this.expr(callee);
    const args = this.invoc(e.args);
    if (e.optional) return `(${fun} and ${fun}(${args}) or nil)`;
    return `${fun}(${args})`;
  }

  unario(e: Extract<JExpr, { k: "un" }>): string {
    const x = this.expr(e.e);
    switch (e.op) {
      case "-":
        // `-0` no puede salir `(-0)`: en Lua el cero entero no tiene signo y
        // `String(-0)` perdería el "-0" de JavaScript. Se va por el prelude.
        if (e.e.k === "num" && e.e.v === 0) return "J.neg(0)";
        return this.probablementeNumero(e.e) ? `(-${x})` : `J.neg(${x})`;
      case "+":
        return this.probablementeNumero(e.e) ? x : `J.num(${x})`;
      case "!":
        // `not` liga MENOS que las comparaciones en Lua: `not a == b` es
        // `not (a == b)`, mientras que `!a === b` en JavaScript es `(!a) === b`.
        // Se paréntesis siempre; en posición de condición sobra y no estropea.
        return `(not ${this.cond(e.e)})`;
      case "~":
        return `J.bnot(${x})`;
      case "typeof":
        return `J.tipoDe(${x})`;
      case "void":
        return `(function() ${x}; return nil end)()`;
      case "delete": {
        const t = e.e;
        if (t.k !== "member") throw new TraductorError("`delete` sólo se traduce sobre propiedades (`delete o.k`)", e.line);
        const obj = this.expr(t.obj);
        const clave = t.computed ? this.expr(t.prop) : t.prop.k === "str" ? this.cadenaLua(t.prop.v) : "nil";
        return `J.borra(${obj}, ${clave})`;
      }
      default:
        throw new TraductorError(`operador unario \`${e.op}\``, e.line);
    }
  }

  binario(e: Extract<JExpr, { k: "bin" }>): string {
    return this.binarioDe(e.op, this.expr(e.l), this.expr(e.r), e.line, this.probablementeNumero(e.l) && this.probablementeNumero(e.r));
  }

  binarioDe(op: string, a: string, b: string, linea: number, num = false): string {
    switch (op) {
      case "+":
        return num ? `(${a} + ${b})` : `J.add(${a}, ${b})`;
      case "-":
        return num ? `(${a} - ${b})` : `J.sub(${a}, ${b})`;
      case "*":
        return num ? `(${a} * ${b})` : `J.mul(${a}, ${b})`;
      case "/":
        return `J.div(${a}, ${b})`;
      case "%":
        return `J.mod(${a}, ${b})`;
      case "**":
        return `J.pow(${a}, ${b})`;
      case "==":
        return `J.eq(${a}, ${b})`;
      case "!=":
        return `(not J.eq(${a}, ${b}))`;
      case "===":
        return `(${a} == ${b})`;
      case "!==":
        return `(${a} ~= ${b})`;
      case "<":
        return `J.menor(${a}, ${b})`;
      case ">":
        return `J.mayor(${a}, ${b})`;
      case "<=":
        return `J.menorIg(${a}, ${b})`;
      case ">=":
        return `J.mayorIg(${a}, ${b})`;
      case "&":
        return `J.band(${a}, ${b})`;
      case "|":
        return `J.bor(${a}, ${b})`;
      case "^":
        return `J.bxor(${a}, ${b})`;
      case "<<":
        return `J.shl(${a}, ${b})`;
      case ">>":
        return `J.shr(${a}, ${b})`;
      case ">>>":
        return `J.shr32(${a}, ${b})`;
      case "in":
        return `J.pertenece(${b}, ${a})`;
      case "instanceof":
        return `J.instanceOf(${a}, ${b})`;
      default:
        throw new TraductorError(`operador \`${op}\``, linea);
    }
  }

  probablementeNumero(e: JExpr): boolean {
    switch (e.k) {
      case "num":
        return true;
      case "bool":
      case "str":
        return false;
      case "un":
        return e.op === "-" || e.op === "~" ? this.probablementeNumero(e.e) : false;
      case "bin":
        if (e.op === "+") return this.probablementeNumero(e.l) && this.probablementeNumero(e.r);
        return ["-", "*", "/", "%", "**", "&", "|", "^", "<<", ">>", ">>>"].includes(e.op);
      case "paren":
        return this.probablementeNumero(e.e);
      case "upd":
        return true;
      case "member":
        if (!e.computed && e.prop.k === "str") {
          if (e.prop.v === "length") return true;
          const raiz = this.pistaDe(e.obj);
          if (raiz === "arr" || raiz === "obj" || raiz === "str") return PISTA_NUM.has(e.prop.v);
          return false;
        }
        return false;
      case "call": {
        const c = e.callee;
        if (c.k === "member" && !c.computed && c.prop.k === "str") {
          const raiz = this.pistaDe(c.obj);
          if (raiz === "str" || raiz === "?") return false;
          if (raiz === "arr") return PISTA_METODOS_ARR.has(c.prop.v) ? false : false;
        }
        return false;
      }
      default:
        return false;
    }
  }

  logica(e: Extract<JExpr, { k: "logic" }>): string {
    const b = this.expr(e.r);
    if (e.op === "&&") {
      const v = this.nueva("l");
      return `(function() local ${v} = ${this.expr(e.l)}; if not ${this.condVar(v)} then return ${v} end return ${b} end)()`;
    }
    if (e.op === "||") {
      const v = this.nueva("l");
      return `(function() local ${v} = ${this.expr(e.l)}; if ${this.condVar(v)} then return ${v} end return ${b} end)()`;
    }
    const v = this.nueva("l");
    return `(function() local ${v} = ${this.expr(e.l)}; if not ${this.vacio(v)} then return ${v} end return ${b} end)()`;
  }

  asignacionExpresion(e: Extract<JExpr, { k: "assign" }>): string {
    const t = e.target;
    if (this.opLogica(e.op)) return this.asignacionLogica(t, e.op, this.expr(e.value), true);
    const der = this.expr(e.value);
    if (t.k === "name") {
      const izq = this.nombreDe(t.name);
      this.apuntaPista(t.name, e.value);
      const nuevo = e.op === "=" ? der : this.compuestoCon(t, e.op, izq, der);
      return `(function() ${izq} = ${nuevo}; return ${izq} end)()`;
    }
    if (t.k === "member") {
      const w = this.nueva("w");
      const base = this.receptorParaEscritura(t);
      const leido = this.expr(t);
      const nuevo = e.op === "=" ? w : this.compuestoCon(t, e.op, leido, w);
      return `(function() local ${w} = ${der}; ${base.definicion}${this.escritura(t, base.obj, nuevo)}; return ${w} end)()`;
    }
    if (t.k === "arr" || t.k === "obj") {
      throw new TraductorError("la desestructuración sólo se traduce en una declaración (`const {a} = o`)", e.line);
    }
    throw new TraductorError("no sé traducir esta asignación", e.line);
  }

  /** `x += y` sobre una lectura ya emitida. */
  compuestoCon(objetivo: JExpr, op: string, lectura: string, valor: string): string {
    const base = op.slice(0, -1);
    if (base === "=") return valor;
    return this.binarioDe(base, lectura, valor, objetivo.line);
  }

  /** El receptor se guarda en un temporal si calcularlo tiene efectos. */
  receptorParaEscritura(t: Extract<JExpr, { k: "member" }>): { obj: string; definicion: string } {
    const o = t.obj;
    if (o.k === "name" || o.k === "member" || o.k === "this") return { obj: this.expr(o), definicion: "" };
    const tmp = this.nueva("r");
    return { obj: tmp, definicion: `local ${tmp} = ${this.expr(o)}; ` };
  }

  escritura(t: Extract<JExpr, { k: "member" }>, obj: string, valor: string): string {
    const pista = this.pistaDe(t.obj);
    if (!t.computed && t.prop.k === "str") {
      if (pista === "?" || pista === "str" || pista === "nil" || pista === "J.NULO") {
        return `J.escribe(${obj}, ${this.cadenaLua(t.prop.v)}, ${valor})`;
      }
      return `${obj}${this.une(t.prop.v)} = ${valor}`;
    }
    return `J.escribe(${obj}, ${this.expr(t.prop)}, ${valor})`;
  }

  /** `.nombre` o `["nombre"]` según el nombre sea un identificador Lua usable. */
  une(nombre: string): string {
    const clave = this.propSegura(nombre);
    return `${clave.startsWith("[") ? "" : "."}${clave}`;
  }

  actualiza(e: Extract<JExpr, { k: "upd" }>): string {
    const x = e.e;
    if (x.k !== "name" && x.k !== "member") {
      throw new TraductorError("`++`/`--` sobre una expresión que no es variable ni propiedad", e.line);
    }
    // Temporal con nombre propio: el `local v` a secas se comía un `v` del
    // programa (`o[v]++` escribía en la clave equivocada, porque el índice se
    // leía después de sombra). Y la suma pasa por `J.num` cuando el tipo no se
    // conoce, igual que en posición de sentencia.
    const v = this.nueva("v");
    if (x.k === "name") {
      const n = this.nombreDe(x.name);
      return e.pre
        ? `(function() ${n} = ${this.sumando(x, n, e.op === "++" ? 1 : -1)}; return ${n} end)()`
        : `(function() local ${v} = ${n}; ${n} = ${this.sumando(x, n, e.op === "++" ? 1 : -1)}; return ${v} end)()`;
    }
    const base = this.receptorParaEscritura(x);
    const leido = this.expr(x);
    if (e.pre) {
      return `(function() ${base.definicion}local ${v} = ${this.sumando(x, leido, e.op === "++" ? 1 : -1)}; ${this.escritura(x, base.obj, v)}; return ${v} end)()`;
    }
    return `(function() ${base.definicion}local ${v} = ${leido}; ${this.escritura(x, base.obj, this.sumando(x, v, e.op === "++" ? 1 : -1))}; return ${v} end)()`;
  }

  cond(e: JExpr): string {
    if (e.k === "bool") return e.v ? "true" : "false";
    return `J.t(${this.expr(e)})`;
  }

  condVar(v: string): string {
    return `J.t(${v})`;
  }

  objetivo(e: JExpr): string {
    if (e.k === "name") return this.nombreDe(e.name);
    if (e.k === "member") return this.acceso(e);
    throw new TraductorError("no sé asignar sobre esta expresión", e.line);
  }

  objetivoNombre(n: string): string {
    return this.nombreDe(n);
  }

  // ----------------------------------------------------- pistas de tipo

  private aplicaHintDeclarado(pat: JPat, p: Pista): void {
    if (pat.k === "name") this.pistaVars.set(pat.name, p);
  }

  apuntaPista(nombre: string, e: JExpr): void {
    const p = this.pistaDe(e);
    const antes = this.pistaVars.get(nombre);
    this.pistaVars.set(nombre, antes && antes !== p ? "?" : p);
  }

  private aplicPistaDeLlamada(c: JExpr): Pista {
    if (c.k !== "member" || c.computed || c.prop.k !== "str") return "?";
    const raiz = this.pistaDe(c.obj);
    const m = c.prop.v;
    if (raiz === "str") {
      if (PISTA_CADENA.has(m)) return m === "split" ? "arr" : "str";
      if (m === "indexOf" || m === "lastIndexOf" || m === "charCodeAt" || m === "search") return "num";
      if (m === "includes" || m === "startsWith" || m === "endsWith") return "bool";
      return "?";
    }
    if (raiz === "arr") {
      if (m === "join") return "str";
      if (PISTA_ARREGLO.has(m)) return "arr";
      if (m === "indexOf" || m === "includes") return m === "includes" ? "bool" : "num";
      if (m === "push" || m === "pop" || m === "shift" || m === "unshift") return m === "pop" || m === "shift" ? "?" : "num";
      return "?";
    }
    if (c.obj.k === "name") {
      const base = c.obj.name;
      if (base === "Object" && (m === "keys" || m === "values" || m === "entries" || m === "fromEntries")) return "arr";
      if (base === "JSON" && m === "stringify") return "str";
      if (base === "Math") return "num";
      if (base === "String") return "str";
      if (base === "Number" || base === "parseInt" || base === "parseFloat") return "num";
      if (base === "Array" && m === "isArray") return "bool";
    }
    return "?";
  }

  pistaDe(e: JExpr): Pista {
    switch (e.k) {
      case "str":
      case "tmpl":
        return "str";
      case "num":
      case "bigint":
        return "num";
      case "bool":
        return "bool";
      case "null":
        // El prelude distingue `J.NULO` de `nil`: así `String(null)` da "null",
        // `Number(null)` da 0 y `typeof null` da "object", como en JavaScript.
        return "J.NULO";
      case "undef":
        return "nil";
      case "arr":
        return "arr";
      case "obj":
        return "obj";
      case "fn":
        return "fn";
      case "class":
        return "fn";
      case "name":
        return this.pistaVars.get(e.name) ?? "?";
      case "this":
        return "obj";
      case "paren":
        return this.pistaDe(e.e);
      case "un":
        if (e.op === "!" || e.op === "delete") return "bool";
        if (e.op === "typeof") return "str";
        return "num";
      case "logic":
        return this.pistaDe(e.r);
      case "cond":
        return this.pistaDe(e.a) === this.pistaDe(e.b) ? this.pistaDe(e.a) : "?";
      case "seq":
        return this.pistaDe(e.items[e.items.length - 1]);
      case "assign":
        return this.pistaDe(e.value);
      case "upd":
        return "num";
      case "member": {
        if (!e.computed && e.prop.k === "str") {
          if (e.prop.v === "length") {
            const raiz = this.pistaDe(e.obj);
            return raiz === "str" || raiz === "arr" ? "num" : "?";
          }
          const raiz = this.pistaDe(e.obj);
          if (raiz === "str" || raiz === "arr" || raiz === "obj") return "?";
        }
        return "?";
      }
      case "call":
        return this.aplicPistaDeLlamada(e.callee);
      case "new":
        return "obj";
      default:
        return "?";
    }
  }
}

