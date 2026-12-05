/**
 * Generador de programas JavaScript aleatorios con semilla.
 *
 * Lo consume `scripts/fuzz-j2l.mjs`: cada programa se ejecuta con Node y se
 * ejecuta también traducido a Lua (`src/jsToLua.ts` + `lua/jsrt.lua`), y las dos
 * salidas se comparan byte a byte. Para que eso sirva de algo, el generador
 * tiene que caer *deliberadamente* en los sitios donde el traductor se equivoca,
 * y tiene que ser reproducible: mismo `seed` → mismos programas, en el mismo
 * orden.
 *
 * ## Reproducibilidad
 *
 * Todo azar sale de `Rnd`, un mulberry32 de 32 bits. No se usa `Math.random` ni
 * `Date.now` en ningún punto, y las colecciones se recorren siempre en el orden
 * en que están escritas (nunca `for...in` sobre un objeto literal de control).
 *
 * ## Qué se evita, y por qué
 *
 * - **Caracteres astrales** (U+10000 y arriba): `src/interp.ts` no recorre
 *   secuencias UTF-8 de cuatro bytes y el prelude mide puntos de código, no
 *   unidades UTF-16. Son dos límites escritos en AGENTS.md; generarlos sería
 *   rellenar el informe de ruido en vez de encontrar bugs.
 * - **Nondeterminismo**: `Math.random`, `Date`, `performance`.
 * - **Lo que el traductor rechaza a propósito**: `async`/`await`,
 *   `function*`/`yield`, regex, `import`/`export`, `this` fuera de método,
 *   `arguments`, accesores `get`/`set` de objeto literal, plantillas
 *   etiquetadas, `with`, `eval`, `debugger`, y `break`/`continue` dentro del
 *   cuerpo de un `try`. Rechazar está bien; lo que se busca es donde traduce.
 * - **Bucles sin cota**: todo `while`/`do` lleva un contador declarado por el
 *   generador con su tope, para que un programa no pueda colgar por su cuenta.
 *   El timeout del que se protege el fuzzador es del fuzzador.
 * - **Contenedores grandes impresos crudos**: `console.log(obj)` usa
 *   `util.inspect`, y el umbral de corte a multilínea del prelude es un límite
 *   documentado (71 caracteres frente a la heurística de Node). Se imprimen
 *   crudos sólo contenedores de tres elementos y claves cortas.
 */

/** RNG mulberry32: determinista, de 32 bits, sin estado global. */
export class Rnd {
  constructor(semilla) {
    this.s = (semilla >>> 0) || 0x6d2b79f5;
  }

  u32() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  f() {
    return this.u32() / 0x100000000;
  }

  int(n) {
    return n <= 0 ? 0 : this.u32() % n;
  }

  entre(a, b) {
    return a + this.int(b - a + 1);
  }

  pick(arr) {
    return arr[this.int(arr.length)];
  }

  prob(p) {
    return this.f() < p;
  }

  /**_weighted_: elige de `[[valor, peso], …]`._ */
  pond(lista) {
    let total = 0;
    for (const [, p] of lista) total += p;
    let r = this.f() * total;
    for (const [v, p] of lista) {
      r -= p;
      if (r <= 0) return v;
    }
    return lista[lista.length - 1][0];
  }
}

/** Tipos que dirige el generador. `any` = da igual, se coge lo que haya. */
const TIPOS = ["num", "str", "arr", "obj", "bool", "fn"];

/** Cadenas sin caracteres astrales (ver el encabezado). */
const CADENAS = [
  "a", "hola", "", "42", "3.5", "0", "uno dos", "X", "cantón", "ñ", "  espacio  ",
  "a,b,c", "x-y", "7", "-1", "1e3", "true", "null", "abc", "áb", "日本",
  "línea\nsiguiente", "tab\tdos", "comilla'dobles\"", "contra\\slash",
];

/** Números con los que el canal entero/flotante de Lua se prueba a sí mismo. */
const NUMEROS = [0, 1, 2, 3, 7, -1, -2, 0.5, 1.5, 2.5, -0.5, 10, 100, 1 / 3, 1e15, 9007199254740993, -3.25, 12345678901234567890];

/** Nombres cortos que el traductor usa como temporales: si el programa los
 *  tiene propios, un temporal mal elegido se ve (véase `nueva()`). */
const NOMBRES_RIESGOSOS = ["v", "n", "i", "k", "r", "p", "q", "l", "m", "s", "a", "d", "e", "w", "base", "fin", "res", "err", "iter", "self", "ex", "co", "disp"];

/** Palabras que JavaScript reserva: jamás salen como nombre de variable. */
const RESERVADAS_JS = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do",
  "else", "export", "extends", "finally", "for", "function", "if", "import", "in", "instanceof",
  "new", "return", "super", "switch", "this", "throw", "try", "typeof", "var", "void", "while",
  "with", "yield", "let", "static", "enum", "await", "async", "arguments", "null", "true", "false",
]);

/** Palabras que Lua reserva: un método con uno de estos nombres se traduce mal
 *  si el emisor escribe `o.nombre` o `o:["nombre"]` en vez de `J.met`. */
const RESERVADAS_LUA = ["repeat", "end", "in", "do", "then", "and", "or", "not", "if", "while", "for", "until", "goto", "local", "function"];

export const FAMILIAS = [
  "decl", "destruct", "log", "asig", "upd", "if", "for", "while", "dowhile",
  "forof", "forin", "label", "switch", "try", "fn", "closure", "arrow", "class",
  "objmetodo", "arreglos", "cadenas", "coercion", "plantilla", "json", "mapset",
  "numerico", "spread", "iife", "secuencia", "opcional", "recursion", "precedencia",
  "asi",
];

export class Generador {
  /**
   * @param {Rnd} rng
   * @param {{sentencias?: [number, number], asi?: number, familias?: string[], dimension?: number}} opciones
   */
  constructor(rng, opciones = {}) {
    this.rng = rng;
    this.op = {
      sentencias: opciones.sentencias ?? [7, 16],
      asi: opciones.asi ?? 0.18,
      familias: opciones.familias ?? FAMILIAS,
      dimension: opciones.dimension ?? 3,
    };
    this.uid = 0;
    /** Nombres ya repartidos en el programa: dos `const` con el mismo nombre
     *  no son un programa, son un fallo del generador. */
    this.usados = new Set();
    /** Dentro de una función: autoriza `return`. Un `return` al principio del
     *  chunk sería válido en CommonJS y no en un módulo; no lo generamos. */
    this.enFn = 0;
    /** Pila de ámbitos: cada marco lista sus variables con su tipo. */
    this.marco = [{ vars: [] }];
    /** Clases declaradas, para `instanceof` y `extends`. */
    this.clases = [];
    /** Cuántas sentencias llevamos (para no pasarnos del presupuesto). */
    this.quedan = 0;
  }

  // -------------------------------------------------------------- utilidades

  get r() {
    return this.rng;
  }

  /**
   * Variable existente del tipo pedido. Dos reglas que vienen de lo que mide el
   * fuzzador:
   *
   * - Si hay más de una declaración viva con el mismo nombre (sombra), el nombre
   *   sólo vale como *asignable* si todas son asignables: si no, `x = 1` cae
   *   sobre el `const` exterior y Node muere con «Assignment to constant
   *   variable», que es un fallo del generador, no del traductor.
   * - Un `any` no se mezcla con los tipos concretos si hay candidatos exactos:
   *   `for (const e de n)` sobre una variable que resultó ser un número no
   *   prueba nada y corta el programa.
   */
  varDe(t, asignable = null) {
    const viva = new Map();
    for (const m of this.marco) {
      for (const v of m.vars) {
        if (v.n === "this") continue; // no es un nombre: `{ this }` no es JavaScript
        const previo = viva.get(v.n);
        if (!previo) viva.set(v.n, { t: v.t, asignable: v.asignable });
        else {
          if (previo.t !== v.t) previo.t = "any";
          previo.asignable = previo.asignable && v.asignable;
        }
      }
    }
    const exactos = [];
    const difusos = [];
    for (const [n, info] of viva) {
      if (asignable !== null && info.asignable !== asignable) continue;
      if (t === "any" || info.t === "any") difusos.push(n);
      else if (info.t === t) exactos.push(n);
    }
    const pool = exactos.length && !this.r.prob(0.12) ? exactos : exactos.concat(difusos);
    return pool.length ? this.r.pick(pool) : null;
  }

  nombreBase(prefijo) {
    for (let intento = 0; intento < 8; intento++) {
      if (intento === 0 && this.r.prob(0.16)) {
        const arriesgado = this.r.pick(NOMBRES_RIESGOSOS);
        if (!RESERVADAS_JS.has(arriesgado) && !this.viva(arriesgado)) {
          this.usados.add(arriesgado);
          return arriesgado;
        }
        continue;
      }
      this.uid++;
      const nombre = `${prefijo}${this.uid}`;
      if (!this.viva(nombre)) {
        this.usados.add(nombre);
        return nombre;
      }
    }
    this.uid += 8;
    this.usados.add(`${prefijo}${this.uid}`);
    return `${prefijo}${this.uid}`;
  }

  /** Nombre con el contador del generador, apuntado en `usados`. */
  nombreUid(prefijo) {
    this.uid++;
    this.usados.add(`${prefijo}${this.uid}`);
    return `${prefijo}${this.uid}`;
  }

  /** ¿Está el nombre en algún marco abierto, o ya repartido? */
  viva(n) {
    if (this.usados.has(n)) return true;
    for (const m of this.marco) for (const v of m.vars) if (v.n === n) return true;
    return false;
  }

  /** Declara una variable del tipo dado y devuelve su nombre. */
  nueva(t, init, asignable = true) {
    const exteriores = this.marco.slice(0, -1).flatMap((m) => m.vars);
    let n;
    // Una vez de cada once, sombra de un nombre exterior: legal en JavaScript y
    // es justo donde el `local` de Lua se equivoca de ámbito.
    // La sombra no puede ser `var`: sube hasta la función y choca con el `let`
    // al que sombra (SyntaxError de Node, no del traductor).
    const sombra = exteriores.length && this.r.prob(0.09);
    n = sombra ? this.r.pick(exteriores).n : this.nombreBase(prefijoDe(t));
    let kind = sombra ? "let" : this.r.pick(["const", "const", "let", "let", "var"]);
    // Lo que se emite manda sobre el modelo: si sale `const`, el nombre NO es
    // asignable, y si el llamante pedía algo asignable no sacamos `const`.
    if (asignable && kind === "const") kind = this.r.prob(0.5) ? "let" : "var";
    else if (kind === "const") asignable = false;
    this.marco[this.marco.length - 1].vars.push({ n, t, asignable });
    this.decl(n, init, t, kind);
    return n;
  }

  /** Emite la declaración (separa «elegir nombre» de «escribir línea»). */
  decl(nombre, init, _t, kind = null) {
    const k = kind ?? this.r.pick(["const", "const", "let", "let", "var"]);
    this.push(`${k} ${nombre} = ${init};`);
  }

  push(linea) {
    this.salidas.push(this.indent(linea));
  }

  indent(l) {
    return "  ".repeat(this.nivel) + l;
  }

  // --------------------------------------------------------------- programa

  /** Genera un programa completo. Devuelve el texto JavaScript. */
  programa() {
    this.salidas = [];
    this.nivel = 0;
    this.quedan = this.r.entre(this.op.sentencias[0], this.op.sentencias[1]);
    // Semilla: dos o tres declaraciones para que las sentencias siguientes
    // tengan material de todos los tipos.
    const semillas = [
      ["arr", () => this.arrLiteral()],
      ["obj", () => this.objLiteral(0)],
      ["str", () => this.cadenaLiteral()],
      ["num", () => this.r.pick(NUMEROS) + ""],
    ];
    for (const [t, f] of semillas) {
      if (this.r.prob(0.82)) this.nueva(t, f(), this.r.prob(0.5));
    }
    const pesos = {
      decl: 3, destruct: 2, log: 5, asig: 2.5, upd: 2, if: 2, for: 2.5, while: 1.2,
      dowhile: 0.8, forof: 1.6, forin: 1, label: 1, switch: 1.4, try: 1.4, fn: 2,
      closure: 1.4, arrow: 1.4, class: 1.5, objmetodo: 1.2, arreglos: 2, cadenas: 2,
      coercion: 1.6, plantilla: 1, json: 0.9, mapset: 0.9, numerico: 1.2, spread: 1.4,
      iife: 0.9, secuencia: 1, opcional: 1, recursion: 0.8, precedencia: 1.4, asi: 1,
    };
    const disponibles = this.op.familias.filter((f) => f in pesos);
    while (this.quedan > 0) {
      this.quedan--;
      this.sentenciaAlazar(disponibles);
    }
    return this.salidas.join("\n") + "\n";
  }


  /** Línea con su punto y coma, o sin él (ASI). */
  fin(texto) {
    if (this.r.prob(this.op.asi) && !/[{}(]$/.test(texto)) return texto.replace(/;$/, "");
    return texto;
  }

  // ------------------------------------------------------------- sentencias

  sent_decl() {
    const t = this.r.pick(TIPOS.filter((x) => x !== "fn"));
    this.nueva(t, this.E(t, this.r.entre(1, this.op.dimension)), this.r.prob(0.55));
  }

  sent_log() {
    const cuantas = this.r.entre(1, 3);
    const partes = [];
    for (let i = 0; i < cuantas; i++) {
      const t = this.r.pick(["num", "str", "str", "bool", "num", "any"]);
      if (t === "any" && this.r.prob(0.35)) {
        const crudo = this.E("arr", 1);
        partes.push(crudo.length < 34 ? crudo : `${crudo}.join(",")`);
      } else if (t === "any" && this.r.prob(0.3)) {
        const crudo = this.E("obj", 1);
        partes.push(crudo.length < 34 ? crudo : `JSON.stringify(${crudo})`);
      } else {
        partes.push(this.E(t, this.r.entre(1, this.op.dimension)));
      }
    }
    this.push(this.fin(`console.log(${partes.join(", ")});`));
  }

  sent_destruct() {
    const modo = this.r.pick(["arr", "obj", "ambos", "parametros"]);
    if (modo === "arr") {
      const fuente = this.E("arr", 2);
      const [x, y] = [this.nombreBase("d"), this.nombreBase("d")];
      const resto = this.r.prob(0.5) ? `, ...${this.nombreBase("rr")}` : "";
      this.push(this.fin(`const [${x}, ${y}${resto}] = ${fuente};`));
      this.marco[this.marco.length - 1].vars.push({ n: x, t: "any", asignable: false });
      this.marco[this.marco.length - 1].vars.push({ n: y, t: "any", asignable: false });
      this.push(this.fin(`console.log(${x}, ${y});`));
      return;
    }
    if (modo === "obj") {
      const fuente = this.E("obj", 2);
      const p = this.nombreBase("d");
      const zn = this.nombreUid("z");
      const defecto = this.r.prob(0.6) ? ` = ${this.E("num", 1)}` : "";
      const on = this.r.prob(0.4) ? this.nombreUid("o") : null;
      const resto = on ? `, ...${on}` : "";
      this.push(this.fin(`const { k: ${p}, ${zn}${defecto}${resto} } = ${fuente};`));
      this.marco[this.marco.length - 1].vars.push({ n: p, t: "any", asignable: false });
      this.marco[this.marco.length - 1].vars.push({ n: zn, t: "any", asignable: false });
      this.push(this.fin(`console.log(${p}, ${zn}${on ? `, JSON.stringify(${on})` : ""});`));
      return;
    }
    if (modo === "ambos") {
      // patrón anidado con defecto sobre un hueco: `[[a,b] = [8,9]] = []`
      const pn = this.nombreUid("p");
      const qn = this.nombreUid("q");
      const sn = this.nombreUid("s");
      const fuente = this.r.prob(0.5) ? "[]" : `[${this.E("num", 1)}, ${this.E("num", 1)}]`;
      this.push(this.fin(`const [[${pn}, ${qn}] = [${this.E("num", 1)}, ${this.E("num", 1)}]] = ${fuente};`));
      this.push(this.fin(`const { r: ${sn} } = ${this.E("obj", 1)};`));
      this.marco[this.marco.length - 1].vars.push({ n: pn, t: "num", asignable: false });
      this.marco[this.marco.length - 1].vars.push({ n: qn, t: "num", asignable: false });
      this.marco[this.marco.length - 1].vars.push({ n: sn, t: "any", asignable: false });
      this.push(this.fin(`console.log(${pn}, ${qn}, ${sn});`));
      return;
    }
    const f = this.nombreBase("fd");
    const a = this.nombreBase("pa");
    const b = this.nombreBase("pb");
    const c = this.nombreBase("pc");
    this.push(`function ${f}({ ${a}, ${b} = ${this.E("num", 1)} }, [${c}]) { console.log(${a}, ${b}, ${c}); }`);
    this.marco[this.marco.length - 1].vars.push({ n: f, t: "fn", asignable: false });
    this.push(this.fin(`${f}({ ${a}: ${this.E("any", 1)} }, [${this.E("str", 1)}]);`));
  }

  sent_asig() {
    const modo = this.r.pick(["simple", "compuesta", "propiedad", "indice", "delete", "logica"]);
    if (modo === "simple") {
      const v = this.varDe("num", true) ?? this.varDe("any", true);
      if (!v) return this.sent_decl();
      this.push(this.fin(`${v} = ${this.E("num", 2)};`));
      this.push(this.fin(`console.log(${v});`));
      return;
    }
    if (modo === "compuesta") {
      const v = this.varDe("num", true) ?? this.varDe("str", true);
      if (!v) return this.sent_decl();
      const ops = ["+=", "-=", "*=", "/=", "%=", "**=", "&=", "|=", "^=", "<<=", ">>=", ">>>="];
      const op = this.r.pick(ops);
      const der = this.E(this.r.prob(0.2) ? "str" : "num", 2);
      this.push(this.fin(`${v} ${op} ${der};`));
      this.push(this.fin(`console.log(${v});`));
      return;
    }
    if (modo === "logica") {
      const v = this.varDe("num", true) ?? this.varDe("any", true);
      if (!v) return this.sent_decl();
      const op = this.r.pick(["&&=", "||=", "??="]);
      this.push(this.fin(`${v} ${op} ${this.E("any", 1)};`));
      this.push(this.fin(`console.log(${v});`));
      return;
    }
    if (modo === "propiedad") {
      const o = this.varDe("obj");
      if (!o) return this.sent_decl();
      const clave = this.r.prob(0.3) ? this.r.pick(RESERVADAS_LUA) : this.nombreBase("c");
      const escrito = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(clave) ? `.${clave}` : `[${JSON.stringify(clave)}]`;
      this.push(this.fin(`${o}${escrito} = ${this.E("any", 2)};`));
      this.push(this.fin(`console.log(${o}${escrito}, Object.keys(${o}).join("|"));`));
      return;
    }
    if (modo === "indice") {
      const a = this.varDe("arr");
      const i = this.r.entre(-1, 4);
      if (!a) return this.sent_decl();
      this.push(this.fin(`${a}[${i}] = ${this.E("any", 1)};`));
      this.push(this.fin(`console.log(${a}.length, ${a}.join(","));`));
      return;
    }
    const o = this.varDe("obj");
    if (!o) return this.sent_decl();
    const clave = JSON.stringify(this.nombreBase("c"));
    this.push(this.fin(`${o}[${clave}] = ${this.E("num", 1)};`));
    this.push(this.fin(`console.log(${clave} in ${o}, delete ${o}[${clave}], ${clave} in ${o}, Object.keys(${o}).length);`));
  }

  sent_upd() {
    const v = this.varDe("num", true) ?? this.varDe("any", true);
    if (!v) return this.sent_decl();
    const op = this.r.pick(["++", "--"]);
    const pre = this.r.prob(0.4);
    const donde = this.r.pick(["log", "log", "expresion", "propiedad"]);
    if (donde === "log") {
      this.push(this.fin(`console.log(${pre ? `${op}${v}` : `${v}${op}`}, ${v});`));
      return;
    }
    if (donde === "expresion") {
      this.push(this.fin(`console.log(${pre ? `${op}${v}` : `${v}${op}`} + ${this.E("num", 1)}, ${v});`));
      return;
    }
    const o = this.varDe("obj") ?? this.nueva("obj", this.objLiteral(0));
    this.push(this.fin(`${o}.n++;`));
    this.push(this.fin(`console.log(${o}.n, ++${o}.m);`));
    this.push(this.fin(`console.log(${pre ? `${op}${v}` : `${v}${op}`});`));
  }

  sent_if() {
    const c = this.E("bool", 2);
    let texto = `if (${c}) ${this.bloqueInline(this.r.entre(1, 2))}`;
    if (this.r.prob(0.5)) {
      if (this.r.prob(0.3)) texto += `\n${this.indent(`else if (${this.E("bool", 1)}) ${this.bloqueInline(1)}`)}`;
      else texto += `\n${this.indent(`else ${this.bloqueInline(this.r.entre(1, 2))}`)}`;
    }
    this.salidas.push(this.indent(texto));
  }

  /** Un bloque o una sentencia suelta, en una sola línea cuando es suelta. */
  bloqueInline(n = 2) {
    if (n === 1 && this.r.prob(0.35)) {
      const cuerpo = this.capturar(() => this.sent_log());
      return cuerpo[0].trim();
    }
    return this.bloqueTexto(n, ["log", "decl", "asig", "upd", "forof", "switch", "arreglos", "cadenas", "precedencia"]);
  }

  /**
   * Ejecuta `fn` capturando lo que emita, un nivel más adentro. Sin esto el
   * nivel se desequilibraba y `indent` recibía negativos (`"  ".repeat(-1)`);
   * una llave de más en el programa generado es un error de sintaxis de Node
   * que tapa todo lo demás, así que el bloque se construye como texto.
   */
  capturar(fn) {
    const salidas = this.salidas;
    const nivel = this.nivel;
    this.salidas = [];
    this.nivel = nivel + 1;
    try {
      fn();
      const cuerpo = this.salidas;
      return cuerpo;
    } finally {
      this.salidas = salidas;
      this.nivel = nivel;
    }
  }

  /** Bloque `{ … }` como texto, con `n` sentencias en un marco nuevo. */
  bloqueTexto(n = this.r.entre(1, 3), familias = null) {
    const lista = familias ?? ["log", "log", "decl", "asig", "upd", "if", "forof", "switch", "try", "secuencia", "spread", "cadenas", "arreglos", "precedencia"];
    const cuerpo = this.capturar(() => {
      this.marco.push({ vars: [] });
      for (let i = 0; i < n; i++) this.sentenciaAlazar(lista);
      this.marco.pop();
    });
    return "{\n" + cuerpo.join("\n") + "\n" + this.indent("}");
  }

  /** Una sentencia de familia elegida al azar, sin que un fallo tuerza el lote. */
  sentenciaAlazar(lista) {
    try {
      this["sent_" + this.r.pick(lista)]();
    } catch (e) {
      this.push(`/* generador: ${String(e && e.message).slice(0, 60)} */`);
    }
  }

  sent_for() {
    const i = this.nombreBase("i");
    const lim = this.r.entre(1, 5);
    const init = this.r.pick([`let ${i} = 0`, `var ${i} = 0`, `let ${i} = ${this.r.entre(-1, 1)}, ${i}b = 0`]);
    const test = this.r.pick([`${i} < ${lim}`, `${i} <= ${lim}`, `${i} !== ${lim}`]);
    const upd = this.r.pick([`${i}++`, `++${i}`, `${i} += 1`, `${i} = ${i} + 1`]);
    const usarLet = init.startsWith("let");
    this.push(`for (${init}; ${test}; ${upd}) {`);
    this.nivel++;
    // Con `let` el contador muere al salir del bucle: si se registrara en el
    // marco de fuera, las sentencias posteriores lo nombrarían y Node daría
    // ReferenceError (un fallo del generador, no del traductor).
    this.marco.push({ vars: [{ n: i, t: "num", asignable: false }] });
    const cuerpo = this.r.entre(1, 2);
    for (let j = 0; j < cuerpo; j++) this.sentenciaAlazar(["log", "decl", "asig", "arreglos", "cadenas", "precedencia"]);
    if (this.r.prob(0.45)) this.push(this.r.prob(0.5) ? `if (${i} === ${this.r.entre(1, Math.max(1, lim - 1))}) continue;` : `if (${i} > ${this.r.entre(0, lim)}) break;`);
    this.marco.pop();
    this.nivel--;
    this.push("}");
    if (!usarLet && this.r.prob(0.5)) this.push(this.fin(`console.log("fin", ${i});`));
  }

  sent_while() {
    const c = this.nombreBase("c");
    const lim = this.r.entre(1, 4);
    this.push(`let ${c} = 0;`);
    // El contador NO es asignable: la guarda del bucle es `c < lim` y el cuerpo
    // sólo hace `c++` (lo escribe este método, no el generador de sentencias).
    // Si el cuerpo pudiera tocarlo —`--c` en una actualización o `c = Math.max(…)`—
    // el bucle no terminaba en NINGÚN motor: `do { c++; … (--c == x) } while (c < 3)`
    // se quedaba en 0 para siempre y el fuzzador lo apuntaba como `cuelga-ambos`.
    this.marco[this.marco.length - 1].vars.push({ n: c, t: "num", asignable: false });
    this.push(`while (${c} < ${lim}) {`);
    this.nivel++;
    this.marco.push({ vars: [{ n: c, t: "num", asignable: false }] });
    this.push(`${c}++;`);
    this.sentenciaAlazar(["log", "asig", "cadenas", "arreglos"]);
    if (this.r.prob(0.3)) this.push(`if (${c} === ${lim}) break;`);
    this.marco.pop();
    this.nivel--;
    this.push("}");
  }

  sent_dowhile() {
    const c = this.nombreBase("c");
    this.push(`let ${c} = 0;`);
    // Igual que en `sent_while`: el cuerpo no puede tocar el contador.
    this.marco[this.marco.length - 1].vars.push({ n: c, t: "num", asignable: false });
    this.push("do {");
    this.nivel++;
    this.marco.push({ vars: [{ n: c, t: "num", asignable: false }] });
    this.push(`${c}++;`);
    this.sentenciaAlazar(["log", "arreglos", "cadenas", "decl", "asig"]);
    this.marco.pop();
    this.nivel--;
    this.push(`} while (${c} < ${this.r.entre(1, 3)});`);
  }

  sent_forof() {
    const fuenteTipo = this.r.pick(["arr", "arr", "str", "arrobj"]);
    const fuente = fuenteTipo === "arr" ? this.E("arr", 2) : fuenteTipo === "str" ? this.E("str", 1) : this.E("arr", 1);
    const x = this.nombreBase("e");
    const izq = this.r.pick([`const ${x}`, `let ${x}`, `${this.varDe("any", true) ?? `const ${x}`}`]);
    const esNueva = izq.startsWith("const") || izq.startsWith("let");
    this.push(`for (${esNueva ? `const ${x}` : izq} of ${fuente}) {`);
    this.nivel++;
    this.marco.push({ vars: esNueva ? [{ n: x, t: fuenteTipo === "arrobj" ? "obj" : "any", asignable: false }] : [] });
    this.sentenciaAlazar(["log", "asig", "cadenas", "arreglos", "precedencia"]);
    if (this.r.prob(0.3)) this.push(`if (${this.E("bool", 1)}) continue;`);
    if (this.r.prob(0.2)) this.push("break;");
    this.marco.pop();
    this.nivel--;
    this.push("}");
  }

  sent_forin() {
    const o = this.varDe("obj") ?? this.nueva("obj", this.objLiteral(1));
    const a = this.varDe("arr") ?? this.nueva("arr", this.arrLiteral());
    const fuente = this.r.prob(0.7) ? o : a;
    const k = this.nombreBase("kk");
    this.push(`for (const ${k} in ${fuente}) {`);
    this.nivel++;
    this.marco.push({ vars: [{ n: k, t: "str", asignable: false }] });
    this.push(this.fin(`console.log(${k}, typeof ${fuente}[${k}]);`));
    if (this.r.prob(0.4)) this.push(`for (const ${k}2 of [${fuente}[${k}]]) console.log(${k}2);`);
    this.marco.pop();
    this.nivel--;
    this.push("}");
  }

  sent_label() {
    const l = this.nombreBase("L");
    const i = this.nombreBase("i");
    const j = this.nombreBase("j");
    this.push(`${l}: for (let ${i} = 0; ${i} < ${this.r.entre(2, 3)}; ${i}++) {`);
    this.nivel++;
    this.marco.push({ vars: [{ n: i, t: "num", asignable: false }] });
    this.push(`for (let ${j} = 0; ${j} < ${this.r.entre(2, 3)}; ${j}++) {`);
    this.nivel++;
    this.marco.push({ vars: [{ n: j, t: "num", asignable: false }] });
    this.push(`console.log(${i}, ${j});`);
    if (this.r.prob(0.5)) this.push(`if (${j} === 1) continue ${l};`);
    if (this.r.prob(0.5)) this.push(`if (${i} === 2) break ${l};`);
    if (this.r.prob(0.25)) {
      const o2 = this.nombreUid("otro");
      this.push(`${o2}: while (${j} < 1) { ${j}++; continue ${o2}; }`);
    }
    this.marco.pop();
    this.nivel--;
    this.push("}");
    this.marco.pop();
    this.nivel--;
    this.push("}");
    this.push(this.fin(`console.log("despues de ${l}");`));
  }

  sent_switch() {
    const d = this.E(this.r.pick(["num", "str", "any", "bool"]), 2);
    const u = ++this.uid;
    const acum = this.nombreBase("sw");
    this.push(`let ${acum} = "";`);
    this.marco[this.marco.length - 1].vars.push({ n: acum, t: "str", asignable: true });
    this.push(`switch (${d}) {`);
    this.nivel++;
    this.marco.push({ vars: [{ n: acum, t: "str", asignable: true }] });
    const casos = this.r.entre(2, 4);
    const huecoDefault = this.r.prob(0.25) ? this.r.entre(0, casos - 1) : -1;
    let tuvoDefault = false;
    for (let i = 0; i < casos; i++) {
      // Dos `default` en un mismo `switch` no son JavaScript: el default va en
      // una posición elegida de antemano, no a suerte en cada caso.
      const prueba = i === huecoDefault && !tuvoDefault ? (tuvoDefault = true, "default") : `case ${this.E(this.r.pick(["num", "str", "bool", "any"]), 1)}`;
      this.push(`${prueba}:`);
      this.nivel++;
      if (this.r.prob(0.3)) {
        const loc = `lc${u}_${i}`;
        this.push(`let ${loc} = ${this.E("num", 1)};`);
        this.marco[this.marco.length - 1].vars.push({ n: loc, t: "num", asignable: true });
        this.push(`${acum} = ${acum} + "${i}" + ${loc};`);
      } else {
        this.push(`${acum} = ${acum} + "${i}";`);
      }
      if (this.r.prob(0.55)) this.push("break;");
      if (this.r.prob(0.2)) this.push(`console.log(${acum});`);
      this.nivel--;
    }
    if (this.r.prob(0.6) && !tuvoDefault) this.push("default:");
    this.marco.pop();
    this.nivel--;
    this.push("}");
    this.push(this.fin(`console.log("${acum} |");`));
  }

  sent_try() {
    this.push("try {");
    this.nivel++;
    this.marco.push({ vars: [] });
    this.sentenciaAlazar(["log", "asig", "coercion"]);
    const blanco = this.r.pick([
      `throw ${this.E("str", 1)};`,
      `throw new Error("fallos ${this.r.entre(1, 9)}");`,
      `throw { codigo: ${this.r.entre(1, 9)} };`,
      `null.x;`,
      `undefined.y;`,
      `[1,2,3].map(function (x) { if (x === 2) throw "dos"; return x });`,
      `throw new TypeError("tipo");`,
      `throw 0;`,
      `throw NaN;`,
      `({}).noMetodo();`,
    ]);
    this.push(blanco);
    if (this.enFn > 0 && this.r.prob(0.25)) this.push(`return ${this.E("num", 1)};`);
    this.marco.pop();
    this.nivel--;
    this.push("} catch (e) {");
    this.nivel++;
    this.marco.push({ vars: [{ n: "e", t: "any", asignable: false }] });
    this.push(`console.log("capturado", ${this.r.pick(["e", "typeof e", "e && e.message", "String(e)", "e && e.codigo", "e instanceof Error", "JSON.stringify(String(e))"])});`);
    if (this.r.prob(0.25)) this.push("throw e;");
    this.marco.pop();
    this.nivel--;
    if (this.r.prob(0.6)) {
      this.push("} finally {");
      this.nivel++;
      this.push(`console.log("finally");`);
      this.nivel--;
    }
    this.push("}");
  }

  sent_fn() {
    const f = this.nombreBase("fn");
    this.enFn++;
    const p1 = this.nombreBase("p");
    const p2 = this.nombreBase("q");
    const defectos = this.r.prob(0.4);
    const resto = this.r.prob(0.35);
    const params = [p1 + (defectos ? ` = ${this.E("num", 1)}` : ""), p2, resto ? `...${this.nombreBase("ns")}` : null].filter(Boolean).join(", ");
    this.push(`function ${f}(${params}) {`);
    this.nivel++;
    this.marco.push({ vars: [{ n: p1, t: "any", asignable: true }, { n: p2, t: "any", asignable: true }] });
    this.sentenciaAlazar(["log", "asig", "precedencia", "coercion"]);
    this.push(`return ${this.E(this.r.pick(["num", "str", "any"]), 2)};`);
    if (this.r.prob(0.2)) this.push(`console.log("no llega");`);
    this.marco.pop();
    this.nivel--;
    this.push("}");
    this.marco[this.marco.length - 1].vars.push({ n: f, t: "fn", asignable: false });
    const llamada = this.r.pick([
      `console.log(${f}(${this.E("num", 1)}));`,
      `console.log(${f}(${this.E("num", 1)}, ${this.E("str", 1)}));`,
      `console.log(${f}());`,
      `console.log(${f}(...[${this.E("num", 1)}, ${this.E("num", 1)}]));`,
    ]);
    this.push(this.fin(llamada));
    this.enFn--;
  }

  sent_closure() {
    const f = this.nombreBase("cl");
    const n = this.nombreBase("cn");
    this.push(`function ${f}() {`);
    this.nivel++;
    this.push(`let ${n} = 0;`);
    this.push(`return function () { ${n} += 1; return ${n}; };`);
    this.nivel--;
    this.push("}");
    const c = this.nueva("fn", `${f}()`);
    this.push(this.fin(`console.log(${c}(), ${c}(), ${c}());`));
    if (this.r.prob(0.6)) {
      // binding POR ITERACIÓN: tres closures sobre el `i` de un `for (let …)`
      // dan 0,1,2 en JavaScript y 3,3,3 en un Lua ingenuo.
      const arr = this.nombreBase("cs");
      const i = this.nombreBase("ci");
      this.push(`const ${arr} = [];`);
      this.push(`for (let ${i} = 0; ${i} < 3; ${i}++) ${arr}.push(function () { return ${i} * 10 });`);
      this.push(this.fin(`console.log(${arr}.map(function (g) { return g(); }).join(","));`));
      const vn = this.nombreUid("vg");
      const wn = this.nombreUid("wg");
      this.push(this.fin(`const ${vn} = []; for (var ${wn} = 0; ${wn} < 3; ${wn}++) ${vn}.push(function () { return ${wn} }); console.log(${vn}.map(function (g) { return g() }).join(","));`));
      this.marco[this.marco.length - 1].vars.push({ n: vn, t: "arr", asignable: false });
      this.marco[this.marco.length - 1].vars.push({ n: wn, t: "num", asignable: true });
    }
  }

  sent_arrow() {
    const f = this.nombreBase("ar");
    const p = this.nombreBase("x");
    const cuerpoExpresion = this.r.prob(0.6);
    // El cuerpo de expresión va entre paréntesis SIEMPRE: `E("any")` puede dar
    // un literal de objeto, y `(x) => { a: 1 }` es un bloque con una etiqueta
    // (`do10: {...}` no es JavaScript válido), no un objeto.
    const cuerpo = cuerpoExpresion ? `(${this.E(this.r.pick(["num", "str", "any"]), 2)})` : `{ return ${this.E("num", 2)}; }`;
    this.push(this.fin(`const ${f} = (${p}) => ${cuerpo};`));
    this.marco[this.marco.length - 1].vars.push({ n: f, t: "fn", asignable: false });
    const a = this.varDe("arr") ?? this.nueva("arr", this.arrLiteral());
    this.push(this.fin(`console.log(${f}(${this.E("any", 1)}), ${a}.map(${f}).join(","));`));
    if (this.r.prob(0.4)) {
      const g = this.nueva("fn", `(${p}, ${this.nombreBase("y")}) => ${this.E("num", 2)}`, false);
      this.push(this.fin(`console.log(${g}(1, 2), [1,2].reduce(${g}, 0));`));
    }
  }

  sent_class() {
    const c = this.nombreBase("K");
    this.enFn++;
    const base = this.clases.length && this.r.prob(0.5) ? this.r.pick(this.clases) : null;
    const campo = this.nombreBase("mm");
    this.push(`class ${c}${base ? ` extends ${base}` : ""} {`);
    this.nivel++;
    this.marco.push({ vars: [{ n: "this", t: "obj", asignable: false }] });
    const marcos = this.r.entre(2, 4);
    let tieneCtor = false;
    for (let i = 0; i < marcos; i++) {
      const kind = this.r.pick(["ctor", "method", "method", "static", "field", "reservado"]);
      if (kind === "ctor" && !tieneCtor) {
        tieneCtor = true;
        const args = [campo, this.nombreBase("cz")].join(", ");
        this.push(`constructor(${args}) {`);
        this.nivel++;
        if (base) this.push(`super(${this.E("num", 1)}, ${this.E("num", 1)});`);
        this.push(`this.${campo} = ${this.E(this.r.pick(["num", "str", "any"]), 1)};`);
        if (this.r.prob(0.4)) this.push(`this.${this.nombreBase("mt")}.push(${this.E("num", 1)});`);
        this.nivel--;
        this.push("}");
        continue;
      }
      if (kind === "field") {
        this.push(this.fin(`${this.nombreBase("cf")} = ${this.E("any", 1)};`));
        continue;
      }
      if (kind === "static") {
        const s = this.nombreBase("st");
        this.push(`static ${s} = ${this.E("num", 1)};`);
        this.push(`static ver() { return "estatico " + ${this.r.pick(["1", '"x"', "this.name"]) }; }`);
        continue;
      }
      const met = i === 0 && this.r.prob(0.4) ? this.r.pick(RESERVADAS_LUA) : this.nombreBase("mt");
      const pm = this.nombreBase("z");
      this.push(`${met}(${pm}) {`);
      this.nivel++;
      if (base && this.r.prob(0.5)) this.push(`return "s|" + ${this.r.pick([`super.${met}(${this.E("num", 1)})`, `super.${met}()`])};`);
      else this.push(`return ${this.r.pick([`"${c}:"`, `this.${campo}`, `String(${pm})`, `${pm} + 1`])} + ${this.E("str", 1)};`);
      this.nivel--;
      this.push("}");
    }
    this.marco.pop();
    this.nivel--;
    this.push("}");
    this.clases.push(c);
    this.marco[this.marco.length - 1].vars.push({ n: c, t: "fn", asignable: false });
    const inst = this.nueva("obj", `new ${c}(${this.E("num", 1)}${this.r.prob(0.5) ? ", " + this.E("str", 1) : ""})`);
    this.push(this.fin(`console.log(${inst} instanceof ${c}, ${base ? `(${inst} instanceof ${base})` : "true"}, typeof ${inst});`));
    const primero = this.r.pick(["ver", "mt1", "repeat", "in"]);
    this.push(this.fin(`console.log(typeof ${inst}.${primero}, ${c}.statico ? "hay estatico" : "no");`));
    if (this.r.prob(0.5)) this.push(this.fin(`console.log(JSON.stringify(Object.keys(${inst}).sort().join(",")));`));
    this.enFn--;
  }

  sent_objmetodo() {
    const o = this.nombreBase("om");
    const m = this.r.prob(0.3) ? this.r.pick(RESERVADAS_LUA) : this.nombreBase("do");
    const clave = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(m) ? m : JSON.stringify(m);
    const p = this.nombreBase("op");
    const a = this.nombreBase("oa");
    const cuerpo = this.r.pick([`"${m}"`, a, `${a} + 1`, `this.${p}`]);
    this.push(`const ${o} = { ${p}: ${this.E("num", 1)}, ${clave}(${a}) { return ${this.E("any", 1)} + ${cuerpo}; }, "extra": 1 };`);
    this.marco[this.marco.length - 1].vars.push({ n: o, t: "obj", asignable: false });
    const llamada = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(m) ? `${o}.${m}(${this.E("num", 1)})` : `${o}[${clave}](${this.E("num", 1)})`;
    this.push(this.fin(`console.log(${llamada}, Object.keys(${o}).join(","));`));
  }

  sent_arreglos() {
    const a = this.varDe("arr") ?? this.nueva("arr", this.arrLiteral());
    const modo = this.r.pick(["huecos", "metodos", "sort", "splice", "anidado", "extras", "from"]);
    if (modo === "huecos") {
      const h = this.nueva("arr", `[${this.E("num", 1)},, ${this.E("num", 1)},,]`);
      this.push(this.fin(`console.log(${h}.length, ${h}.join("|"), ${h}.map(function (x) { return x * 2 }).join(","));`));
      this.push(this.fin(`${h}.forEach(function (x, i) { console.log("f", i, x) });`));
      this.push(this.fin(`console.log(${h}.filter(function (x) { return x > 0 }).length, ${h}.includes(undefined));`));
      return;
    }
    if (modo === "extras") {
      this.push(this.fin(`${a}.extra = "${this.r.pick(CADENAS).slice(0, 4)}";`));
      this.push(this.fin(`console.log(Object.keys(${a}).join(","), ${a}.length, ${a}.n);`));
      this.push(this.fin(`for (const k in ${a}) console.log("kk", k);`));
      return;
    }
    if (modo === "metodos") {
      const op = this.r.pick(["map", "filter", "slice", "concat", "indexOf", "includes", "find", "findIndex", "some", "every", "reduce", "at", "flat", "reverse", "join"]);
      if (op === "map" || op === "filter" || op === "find" || op === "findIndex" || op === "some" || op === "every") {
        this.push(this.fin(`console.log(${a}.${op}(function (x, i) { return ${this.r.pick(["typeof x === \"number\"", "x > 1", "i % 2 === 0", "String(x) + i"])} })${op === "map" ? `.join("/")` : ""});`));
      } else if (op === "slice" || op === "concat" || op === "reverse" || op === "flat") {
        this.push(this.fin(`console.log(${a}.${op}${op === "concat" ? `([${this.E("num", 1)}])` : op === "flat" ? "(1)" : ""}.join(","), ${a}.join(","));`));
      } else if (op === "reduce") {
        this.push(this.fin(`console.log(${a}.reduce(function (s, x) { return s + x }, 0), ${a}.reduce(function (s, x) { return s + String(x) }, ""));`));
      } else if (op === "join" || op === "at") {
        this.push(this.fin(`console.log(${a}.${op}(${op === "join" ? JSON.stringify(this.r.pick(["-", "", ", ", "ab"])) : this.r.entre(-3, 3)}));`));
      } else {
        this.push(this.fin(`console.log(${a}.${op}(${this.E("any", 1)}));`));
      }
      return;
    }
    if (modo === "sort") {
      this.push(this.fin(`console.log(${a}.slice().sort().join(","), ${a}.slice().sort(function (x, y) { return y - x }).join(","));`));
      this.push(this.fin(`console.log([10, 9, 1, 26].sort().join(","));`));
      return;
    }
    if (modo === "splice") {
      const copia = `${a}.slice()`;
      this.push(this.fin(`console.log(${copia}.splice(${this.r.entre(0, 2)}, ${this.r.entre(0, 2)}${this.r.prob(0.4) ? `, ${this.E("any", 1)}` : ""}).join("+"), ${copia}.join("+"));`));
      return;
    }
    const u = ++this.uid;
    if (modo === "anidado") {
      this.push(this.fin(`const m${u} = [[1, 2], [${this.E("num", 1)}], []];`));
      this.marco[this.marco.length - 1].vars.push({ n: `m${u}`, t: "arr", asignable: false });
      this.push(this.fin(`console.log(m${u}.map(function (f) { return f.length }).join("-"), m${u}[0][1], m${u}[2][0]);`));
      return;
    }
    this.push(this.fin(`console.log(Array.from(${this.E(this.r.pick(["str", "arr", "obj"]), 1)}).join("."), Array.of(1, ${this.E("any", 1)}).join("."), Array.isArray(${a}));`));
  }

  sent_cadenas() {
    const s = this.varDe("str") ?? this.nueva("str", this.cadenaLiteral());
    const modo = this.r.pick(["indices", "metodos", "split", "compare", "pad", "unicode", "buscar"]);
    if (modo === "indices") {
      this.push(this.fin(`console.log(${s}.length, ${s}[0], ${s}[${this.r.entre(-1, 6)}], ${s}.charAt(${this.r.entre(0, 4)}), ${s}.at(${this.r.entre(-3, 3)}));`));
      return;
    }
    if (modo === "metodos") {
      const op = this.r.pick(["toUpperCase", "toLowerCase", "trim", "trimStart", "trimEnd", "toUpperCase", "toString"]);
      this.push(this.fin(`console.log(${s}.${op}() + "|");`));
      return;
    }
    if (modo === "split") {
      const sep = this.r.pick([",", "", " ", "ab", ""]);
      this.push(this.fin(`console.log(${s}.split(${JSON.stringify(sep)}).length, ${s}.split(${JSON.stringify(sep)}).join("<"));`));
      return;
    }
    if (modo === "compare") {
      this.push(this.fin(`console.log(${s} < ${this.E("str", 1)}, ${s}.localeCompare(${this.E("str", 1)}) >= 0, ${s} === ${s});`));
      return;
    }
    if (modo === "pad") {
      this.push(this.fin(`console.log(${s}.padStart(${this.r.entre(1, 6)}, ${JSON.stringify(this.r.pick(["-", "0", "ab"]))}).padEnd(9, "."));`));
      return;
    }
    if (modo === "unicode") {
      this.push(this.fin(`console.log(${s}.codePointAt(0), ${s}.charCodeAt(${this.r.entre(0, 2)}), String.fromCharCode(97, 98), ${s}.length);`));
      return;
    }
    const op = this.r.pick(["indexOf", "lastIndexOf", "includes", "startsWith", "endsWith", "replace", "replaceAll", "search", "slice", "substring", "substr", "repeat", "concat"]);
    if (op === "search") {
      // `search` SIEMPRE convierte su argumento en una RegExp (también una
      // cadena): con un objeto daba «[object Object]» como patrón, que es una
      // clase de caracteres, y con un patrón con metacaracteres el prelude no
      // puede responder (los regex están fuera del modelo, `esPatronCrudo`).
      // Un literal sin metacaracteres se busca igual como texto.
      this.push(this.fin(`console.log(${s}.search(${JSON.stringify(this.r.pick(["a", "l", " ", "ab"]))}));`));
    } else if (op === "replace" || op === "replaceAll") {
      this.push(this.fin(`console.log(${s}.${op}(${JSON.stringify(this.r.pick(["a", " ", "l", "ó"]))}, ${JSON.stringify(this.r.pick(["X", "$&!", "-"]))}));`));
    } else if (op === "repeat") {
      this.push(this.fin(`console.log(${s}.repeat(${this.r.entre(0, 3)}));`));
    } else if (op === "slice" || op === "substring" || op === "substr") {
      this.push(this.fin(`console.log(${s}.${op}(${this.r.entre(-3, 3)}${this.r.prob(0.6) ? ", " + this.r.entre(-3, 5) : ""}));`));
    } else if (op === "concat") {
      this.push(this.fin(`console.log(${s}.concat(${this.E("str", 1)}, ${this.E("num", 1)}));`));
    } else {
      this.push(this.fin(`console.log(${s}.${op}(${this.E("any", 1)}));`));
    }
  }

  sent_coercion() {
    const a = this.E("any", 1);
    const b = this.E("any", 1);
    const modo = this.r.pick(["igualdad", "mas", "num", "unarios", "orden", "vacio"]);
    if (modo === "igualdad") {
      this.push(this.fin(`console.log(${a} == ${b}, ${a} === ${b}, ${a} != ${b});`));
      return;
    }
    if (modo === "mas") {
      this.push(this.fin(`console.log(${a} + ${b}, typeof (${a} + ${b}));`));
      return;
    }
    if (modo === "num") {
      this.push(this.fin(`console.log(${a} * ${b}, ${a} - ${b}, ${a} / ${b}, ${a} % ${b});`));
      return;
    }
    if (modo === "unarios") {
      // Con paréntesis: `+++x` no es JavaScript, `+(++x)` sí.
      this.push(this.fin(`console.log(!(${a}), -(${a}), +(${a}), ~(${a}), typeof ${a}, void ${a}, !!(${a}));`));
      return;
    }
    if (modo === "orden") {
      this.push(this.fin(`console.log(${a} < ${b}, ${a} >= ${b}, ${a} > ${b});`));
      return;
    }
    this.push(this.fin(`console.log([] + {}, "" + [], ${a} + "", null == undefined, null === undefined, -0 === 0, 1 / 0, -1 / 0, NaN === NaN, NaN < 1);`));
  }

  sent_plantilla() {
    const s = this.E("str", 1);
    const n = this.E("num", 1);
    const arr = this.varDe("arr") ?? this.nueva("arr", this.arrLiteral());
    const Q = "`";
    const plantillas = [
      Q + "${" + s + "}" + Q,
      Q + "a${" + n + "}b" + Q,
      Q + "x " + n + " $ " + Q,
      Q + "${typeof " + s + "}|" + Q,
      Q + "${(" + n + ") > 0 ? \"si\" : \"no\"}" + Q,
      Q + "${" + arr + ".length}y${" + arr + "[0] ?? \"nada\"}" + Q,
    ];
    this.push(this.fin("console.log(" + this.r.pick(plantillas) + ");"));
  }

  sent_json() {
    const v = this.E(this.r.pick(["obj", "arr", "str", "num", "any"]), 2);
    this.push(this.fin(`console.log(JSON.stringify(${v}));`));
    const texto = this.r.pick(['{"k":[1,2],"n":null}', "{}", "[]", '"x"', "3", '{"a":{"b":1}}']);
    const pn = this.nombreUid("pj");
    this.push(this.fin(`const ${pn} = JSON.parse(${JSON.stringify(texto)}); console.log(typeof ${pn}, JSON.stringify(${pn}));`));
    this.marco[this.marco.length - 1].vars.push({ n: pn, t: "any", asignable: false });
  }

  sent_mapset() {
    const u = ++this.uid;
    if (this.r.prob(0.5)) {
      this.push(this.fin(`const mp${u} = new Map();`));
      this.marco[this.marco.length - 1].vars.push({ n: `mp${u}`, t: "obj", asignable: false });
      this.push(this.fin(`mp${u}.set("a", ${this.E("any", 1)}); mp${u}.set(${this.r.entre(0, 3)}, ${this.E("str", 1)});`));
      this.push(this.fin(`console.log(mp${u}.size, mp${u}.get("a"), mp${u}.has("z"), Array.from(mp${u}.keys()).join(","));`));
      this.push(this.fin(`for (const par of mp${u}) console.log("par", par[0], par[1]);`));
    } else {
      this.push(this.fin(`const st${u} = new Set([${this.E("any", 1)}, ${this.E("any", 1)}, ${this.r.entre(0, 2)}]);`));
      this.marco[this.marco.length - 1].vars.push({ n: `st${u}`, t: "obj", asignable: false });
      this.push(this.fin(`st${u}.add(${this.E("any", 1)}); st${u}.add(${this.E("any", 1)});`));
      this.push(this.fin(`console.log(st${u}.size, st${u}.has(1), Array.from(st${u}).join("/"));`));
    }
  }

  sent_numerico() {
    const n = this.varDe("num") ?? this.nueva("num", this.r.pick(NUMEROS) + "");
    const modo = this.r.pick(["tointeger", "radices", "math", "parse", "especiales", "redondeo"]);
    if (modo === "tointeger") {
      this.push(this.fin(`console.log(Number.isInteger(${n}), Number.isFinite(${n}), Number.isNaN(${n}), isFinite(${n}), isNaN(${n}));`));
      return;
    }
    if (modo === "radices") {
      this.push(this.fin(`console.log((${n}).toString(${this.r.pick([2, 8, 16, 3, 36, 10])}), (255).toString(16), (0.5).toString(3).slice(0, 6));`));
      return;
    }
    if (modo === "math") {
      this.push(this.fin(`console.log(Math.abs(${n}), Math.floor(${n}), Math.ceil(${n}), Math.round(${n}), Math.max(${n}, ${this.E("num", 1)}), Math.min(2, 3), Math.pow(2, ${this.r.entre(0, 5)}), Math.sqrt(16), Math.trunc(-1.7), Math.sign(-3));`));
      return;
    }
    if (modo === "parse") {
      this.push(this.fin(`console.log(parseInt(${this.E("str", 1)}), parseInt("0x1f"), parseFloat("3.5abc"), Number(${this.E("str", 1)}), Number(""), Number(${this.E("bool", 1)}));`));
      return;
    }
    if (modo === "especiales") {
      this.push(this.fin(`console.log(NaN, Infinity, -Infinity, 1/0, -1/0, 0/0, 0.1 + 0.2, 1e21, 1e-7, -0, Object.is(${n}, ${n}), Object.is(0, -0), Object.is(NaN, NaN));`));
      return;
    }
    this.push(this.fin(`console.log((${n}).toFixed(${this.r.entre(0, 4)}), Math.round(${n} * 100) / 100, ${n} | 0, ${n} >>> 0, ${n} & 255, ~${n});`));
  }

  sent_spread() {
    const a = this.varDe("arr") ?? this.nueva("arr", this.arrLiteral());
    const o = this.varDe("obj") ?? this.nueva("obj", this.objLiteral(1));
    const modo = this.r.pick(["arreglo", "objeto", "llamada", "nueva", "mesclado"]);
    if (modo === "arreglo") {
      this.push(this.fin(`console.log([${a}[0], ...${a}, ${this.E("num", 1)}].join(":"), [..."${this.r.pick(CADENAS).slice(0, 3)}"].length);`));
      return;
    }
    if (modo === "objeto") {
      const u = ++this.uid;
      this.push(this.fin(`const z${u} = { ...${o}, extra: ${this.E("num", 1)}, ...{ otro: 1 }, 3: "tres" };`));
      this.marco[this.marco.length - 1].vars.push({ n: `z${u}`, t: "obj", asignable: false });
      this.push(this.fin(`console.log(Object.keys(z${u}).join("|"), JSON.stringify(z${u}));`));
      return;
    }
    if (modo === "llamada") {
      this.push(this.fin(`console.log(Math.max(...[3, ${this.E("num", 1)}, 1]), Math.min(...[4, 2]));`));
      return;
    }
    if (modo === "nueva") {
      const f = this.nombreBase("sf");
      this.push(`function ${f}(a1, b1) { return String(a1) + "|" + String(b1) }`);
      this.marco[this.marco.length - 1].vars.push({ n: f, t: "fn", asignable: false });
      this.push(this.fin(`console.log(${f}(...[7, 8]), ${f}(1, ...[2, 3]));`));
      return;
    }
    const u = ++this.uid;
    this.push(this.fin(`const w${u} = { ...${o}, ...{ k: ${this.E("num", 1)} } };`));
    this.marco[this.marco.length - 1].vars.push({ n: `w${u}`, t: "obj", asignable: false });
    this.push(this.fin(`console.log(JSON.stringify(w${u}), Object.keys({ ..."ab" }).join(","));`));
  }

  sent_iife() {
    this.push(this.fin(`console.log((function () { return ${this.E("any", 2)}; })());`));
    if (this.r.prob(0.4)) {
      this.push(this.fin(`console.log((function ${this.nombreBase("ii")}(x) { return x + ${this.E("num", 1)}; })(${this.E("any", 1)}));`));
    }
  }

  sent_secuencia() {
    const v = this.varDe("num", true) ?? this.nueva("num", "1");
    this.push(this.fin(`console.log((${v}++, ${v} + 1, ${this.E("str", 1)}));`));
    if (this.r.prob(0.5)) {
      const u = ++this.uid;
      this.push(this.fin(`let t${u} = 0; t${u} += 1, t${u} += 2; console.log(t${u});`));
      this.marco[this.marco.length - 1].vars.push({ n: `t${u}`, t: "num", asignable: true });
    }
  }

  sent_opcional() {
    const o = this.varDe("obj") ?? this.nueva("obj", this.objLiteral(1));
    this.push(this.fin(`console.log(${o}.no?.tamano, ${o}?.k, ${o} ?? "por defecto", ${o}.no ?? ${this.E("num", 1)});`));
    if (this.r.prob(0.4)) {
      const f = this.varDe("fn");
      if (f) this.push(this.fin(`console.log((typeof ${f} === "function" ? ${f}(1) : "sin") ?? "nada");`));
    }
  }

  sent_recursion() {
    const f = this.nombreBase("rec");
    this.push(`function ${f}(n) { return n < 2 ? n : ${f}(n - 1) + ${f}(n - 2); }`);
    this.marco[this.marco.length - 1].vars.push({ n: f, t: "fn", asignable: false });
    this.push(this.fin(`console.log(${f}(${this.r.entre(5, 11)}));`));
    if (this.r.prob(0.4)) {
      const g = this.nombreBase("fac");
      this.push(`function ${g}(n) { if (n <= 1) return 1; return n * ${g}(n - 1); }`);
      this.marco[this.marco.length - 1].vars.push({ n: g, t: "fn", asignable: false });
      this.push(this.fin(`console.log(${g}(${this.r.entre(3, 12)}));`));
    }
  }

  sent_precedencia() {
    const a = this.E("num", 1);
    const b = this.E("num", 1);
    const c = this.E("num", 1);
    const plantillas = [
      `${a} + ${b} * ${c}`,
      `${a} * ${b} + ${c}`,
      `${a} < ${b} === ${c} < ${a}`,
      `1 < 2 < 3`,
      `${a} - ${b} - ${c}`,
      `${a} % ${b} * (${c}) ** 2`,
      `(-(${a})) ** 2`,
      `(${a}) ** (${b}) ** 2`,
      `${a} & ${b} | ${c} ^ ${a}`,
      `${a} << 1 + ${b}`,
      `${a} + "" + ${b} + ${c}`,
      `${a} == ${b} != ${c} === ${a}`,
      `typeof ${a} === "number" && ${a} > 0`,
      `${a} || ${b} && ${c}`,
      `${a} ?? (${b} || ${c})`, // sin paréntesis, `??` con `||` es SyntaxError
      `${a} , ${b}`,
      `!${a} == !${b}`,
      `void 0 === undefined`,
      `${a} / ${b} % ${c}`,
    ];
    this.push(this.fin(`console.log(${this.r.pick(plantillas)});`));
  }

  /** ASI: líneas que sin punto y coma significan otra cosa. */
  sent_asi() {
    const u = ++this.uid;
    const modo = this.r.pick(["return-salto", "postfix", "cadena-multilinea", "nueva-linea"]);
    if (modo === "return-salto") {
      const f = this.nombreBase("af");
      this.push(`function ${f}() {`);
      this.push("  return");
      this.push(`  ${this.E("num", 1)};`);
      this.push("}");
      this.marco[this.marco.length - 1].vars.push({ n: f, t: "fn", asignable: false });
      this.push(this.fin(`console.log(${f}());`));
      return;
    }
    if (modo === "postfix") {
      const v = this.varDe("num", true) ?? this.nueva("num", "3");
      this.push(`let z${u} = ${v}`);
      this.marco[this.marco.length - 1].vars.push({ n: `z${u}`, t: "num", asignable: false });
      this.push(`${v}++`);
      this.push(this.fin(`console.log(z${u}, ${v});`));
      return;
    }
    if (modo === "cadena-multilinea") {
      const a = this.varDe("arr") ?? this.nueva("arr", this.arrLiteral());
      this.push(this.fin(`const c${u} = ${a}`));
      this.marco[this.marco.length - 1].vars.push({ n: `c${u}`, t: "arr", asignable: false });
      this.push(`  .slice(1)`);
      this.push(`  .map(function (x) { return x })`);
      this.push(`  .join("-");`);
      this.push(this.fin(`console.log(c${u}, typeof c${u});`));
      return;
    }
    const arr = this.varDe("arr") ?? this.nueva("arr", this.arrLiteral());
    this.push(`const l${u} = [`);
    this.push(`  ${this.E("num", 1)},`);
    this.push(`  ${this.E("str", 1)}`);
    this.push("];");
    this.marco[this.marco.length - 1].vars.push({ n: `l${u}`, t: "arr", asignable: false });
    this.push(this.fin(`console.log(l${u}.length, ${arr}.length);`));
  }

  // ----------------------------------------------------------- expresiones

  /** Expresión del tipo pedido, con profundidad máxima `d`. */
  E(t, d = 2) {
    if (d <= 0) return this.hoja(t);
    const r = this.r;
    const opciones = [
      [() => this.hoja(t), d <= 1 ? 9 : 4],
      [() => this.varSegura(t), 5],
      [() => this.binaria(t, d), 4],
      [() => this.unaria(t, d), 2],
      [() => this.llamada(t, d), 3],
      [() => this.condicional(t, d), 1.2],
      [() => this.logica(t, d), 1.6],
      [() => this.acceso(t, d), 2],
      [() => this.asigExpr(t, d), 1.2],
      [() => this.actualizaExpr(d), 1.2],
      [() => this.parenteada(t, d), 1],
    ];
    const f = r.pond(opciones.map(([g, p], i) => [i, p]));
    return opciones[f][0]();
  }

  varSegura(t) {
    const v = this.varDe(t === "fn" ? "fn" : t === "any" ? "any" : t);
    if (v) return v;
    return this.hoja(t);
  }

  hoja(t) {
    const r = this.r;
    switch (t) {
      case "num":
        return r.prob(0.15) ? `(${r.pick(NUMEROS)})` : String(r.pick(NUMEROS));
      case "str":
        return this.cadenaLiteral();
      case "bool":
        return r.pick(["true", "false"]);
      case "arr":
        return r.prob(0.5) ? this.arrLiteral() : `[${r.pick(["1", '"x"', "true"])}]`;
      case "obj":
        return r.prob(0.5) ? this.objLiteral(0) : `{ p: ${r.entre(1, 9)} }`;
      case "fn":
        return `(function ${this.nombreBase("g")}(x) { return x })`;
      case "any":
        return this.hoja(r.pick(["num", "str", "bool", "arr", "obj"]));
      default:
        return "1";
    }
  }

  cadenaLiteral() {
    const s = this.r.pick(CADENAS);
    const json = JSON.stringify(s);
    if (!this.r.prob(0.18)) return json;
    // Con comilla simple: hay que deshacer los \"\" de JSON y escapar la '.
    const dentro = json.slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'");
    return "'" + dentro + "'";
  }

  arrLiteral() {
    const r = this.r;
    const n = r.entre(0, 3);
    const items = [];
    for (let i = 0; i < n; i++) {
      if (r.prob(0.14)) {
        items.push("");
        continue;
      }
      if (r.prob(0.12)) {
        const a = this.varDe("arr");
        items.push(`...${a ?? "[1,2]"}`);
        continue;
      }
      items.push(this.E(r.pick(["num", "str", "bool", "any", "arr"]), 1));
    }
    return `[${items.join(", ")}]`;
  }

  objLiteral(profundidad) {
    const r = this.r;
    const partes = [];
    const n = r.entre(1, 3);
    for (let i = 0; i < n; i++) {
      const tipo = r.entre(0, 9);
      const v = this.E(r.pick(["num", "str", "bool", "any"]), Math.max(0, profundidad));
      if (tipo < 3) partes.push(`${this.nombreBase("q")}: ${v}`);
      else if (tipo < 4) partes.push(`${r.entre(0, 4)}: ${v}`);
      else if (tipo < 5) partes.push(`${JSON.stringify(this.r.pick(["clave con espacio", "2", "x"]))}: ${v}`);
      else if (tipo < 6) partes.push(`[${this.E("num", 1)}]: ${v}`);
      else if (tipo < 7) partes.push(`...${this.varDe("obj") ?? "{}"}`);
      else if (tipo < 8) {
        // forma corta: la variable tiene que existir, si no es ReferenceError.
        const atajo = this.varDe("any");
        partes.push(atajo ?? `${this.nombreBase("v")}: ${v}`);
      }
      else partes.push(`${this.nombreBase("do")}: { ${this.nombreBase("w")}: ${this.E("num", 1)} }`);
    }
    return `{ ${partes.join(", ")} }`;
  }

  binaria(t, d) {
    const r = this.r;
    if (t === "bool") {
      const op = r.pick(["==", "===", "!=", "!==", "<", ">", "<=", ">=", "instanceof", "in"]);
      if (op === "instanceof") {
        const c = r.prob(0.6) && this.clases.length ? this.r.pick(this.clases) : "Error";
        return `(${this.E("any", d - 1)} ${op} ${c})`;
      }
      if (op === "in") {
        const o = this.varDe("obj") ?? this.objLiteral(0);
        return `(${JSON.stringify(r.pick(["k", "p", "a", "1, x"]))} ${op} ${o})`;
      }
      return `(${this.E(r.pick(["num", "str", "any", "bool"]), d - 1)} ${op} ${this.E(r.pick(["num", "str", "any", "bool"]), d - 1)})`;
    }
    if (t === "str") {
      if (r.prob(0.45)) return `(${this.E("str", d - 1)} + ${this.E(r.pick(["num", "str", "any", "bool"]), d - 1)})`;
      return `(${this.E(r.pick(["num", "any", "arr"]), d - 1)} + "")`;
    }
    const op = r.pick(["+", "-", "*", "/", "%", "**", "&", "|", "^", "<<", ">>", ">>>"]);
    const izq = op === "+" && r.prob(0.3) ? this.E("str", d - 1) : this.E(r.prob(0.12) ? "any" : "num", d - 1);
    const der = op === "+" && r.prob(0.3) ? this.E("any", d - 1) : this.E(r.prob(0.12) ? "any" : "num", d - 1);
    // `**` es el único que prohíbe un unario sin paréntesis al lado: `-2 ** 3`
    // no es JavaScript, así que allí los dos operandos van entre paréntesis.
    if (op === "**") return `((${izq}) ** (${der}))`; // el todo entre paréntesis: `!x ** y` no es JavaScript
    return `(${izq} ${op} ${der})`;
  }

  unaria(t, d) {
    const r = this.r;
    if (t === "str" && r.prob(0.5)) return `typeof ${this.E("any", d - 1)}`;
    if (t === "bool") return r.pick([`!${this.E("any", d - 1)}`, `typeof ${this.E("any", d - 1)} === "string"`, `(${this.E("any", d - 1)} !== undefined)`]);
    if (t === "num") {
      const op = r.pick(["-", "+", "~"]);
      const x = this.E("any", d - 1);
      // `--3.25` no es JavaScript: si el operando ya empieza por signo,
      // el unario va con paréntesis delante.
      return /^[+-]/.test(x) ? `${op}(${x})` : op + x;
    }
    if (t === "arr") return `[...${this.E("str", d - 1)}]`;
    return `(${this.E("any", d - 1)} === undefined)`;
  }

  llamada(t, d) {
    const r = this.r;
    const globales = {
      num: ["Number", "parseInt", "parseFloat", "Math.floor", "Math.abs", "Math.round", "Math.max", "Math.min"],
      str: ["String", "JSON.stringify"],
      bool: ["Array.isArray", "Number.isInteger"],
      arr: ["Array.from", "Array.of"],
      any: ["String", "Number", "Object.keys"],
      obj: ["Object", "JSON"],
    };
    const pool = globales[t] ?? globales.any;
    const g = r.pick(pool);
    const args = [];
    const cuantas = r.entre(1, 2);
    for (let i = 0; i < cuantas; i++) {
      if (i === 0 && r.prob(0.12)) {
        const a = this.varDe("arr");
        args.push(`...${a ?? "[1,2]"}`);
        continue;
      }
      args.push(this.E(r.pick(["any", "num", "str"]), Math.max(0, d - 1)));
    }
    if (g === "Object") return this.objLiteral(0);
    if (g === "JSON") return `JSON.stringify(${args[0]})`;
    return `${g}(${args.join(", ")})`;
  }

  condicional(t, d) {
    return `(${this.E("bool", d - 1)} ? ${this.E(t, d - 1)} : ${this.E(t, d - 1)})`;
  }

  logica(t, d) {
    const r = this.r;
    const op = r.pick(["&&", "||", "??"]);
    return `(${this.E(op === "??" ? "any" : "bool", d - 1)} ${op} ${this.E(t, d - 1)})`;
  }

  acceso(t, d) {
    const r = this.r;
    // `{ a: 1 }[0]` como sentencia no es un acceso: `{` abre un bloque, y un
    // literal numérico seguido de punto tampoco: `9.length` no es JavaScript.
    const protege = (x) => {
      const t = x.trimStart();
      return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(t) ? x : `(${x})`;
    };
    const base = r.pick(["str", "arr", "obj", "any"]);
    let obj;
    if (base === "str") obj = this.varDe("str") ?? this.cadenaLiteral();
    else if (base === "arr") obj = this.varDe("arr") ?? this.arrLiteral();
    else if (base === "obj") obj = this.varDe("obj") ?? this.objLiteral(0);
    else obj = this.E("any", d - 1);
    if (t === "num") {
      if (r.prob(0.4)) return `${protege(obj)}.length`;
      return `${protege(obj)}[${this.E("num", 1)}]`;
    }
    if (t === "str") return `${protege(obj)}[${this.r.entre(0, 2)}]`;
    if (base === "obj") return `${protege(obj)}.${this.nombreBase("p")}`;
    return `${protege(obj)}[${JSON.stringify(this.r.pick(["k", "p", "0", "extra"]))}]`;
  }

  asigExpr(t, d) {
    const v = this.varDe(t === "any" ? "any" : t, true);
    if (!v) return this.hoja(t);
    const op = this.r.pick(["=", "+=", "-=", "*=", "||=", "&&=", "??="]);
    return `(${v} ${op} ${this.E(t === "num" ? "num" : "any", Math.max(0, d - 1))})`;
  }

  actualizaExpr(d) {
    const v = this.varDe("num", true) ?? this.varDe("any", true);
    if (!v) return this.hoja("num");
    const op = this.r.pick(["++", "--"]);
    return this.r.prob(0.5) ? `${op}${v}` : `${v}${op}`;
  }

  parenteada(t, d) {
    if (this.r.prob(0.25)) {
      return `(function () { return ${this.E(t, Math.max(0, d - 1))}; })()`;
    }
    return `(${this.E(t, Math.max(0, d - 1))})`;
  }
}

function prefijoDe(t) {
  return { num: "n", str: "s", arr: "a", obj: "o", bool: "b", fn: "f", any: "u" }[t] ?? "u";
}

/**
 * Programa i-ésimo del lote `semilla`: mismo `semilla` y mismo `indice`
 * garantizan el mismo texto, que es lo que hace útil el informe de un fallo.
 */
export function generar(semilla, indice = 0, opciones = {}) {
  const rng = new Rnd((((semilla >>> 0) ^ 0x5bf03635) + indice * 0x9e3779b1) >>> 0);
  return new Generador(rng, opciones).programa();
}
