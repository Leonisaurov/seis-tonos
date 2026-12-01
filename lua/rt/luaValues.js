/**
 * Valores, tablas, ámbitos e hilos de Lua 5.4.
 *
 * Los enteros se guardan como `number` mientras son exactos y como `bigint`
 * cuando no; las operaciones que desbordan dan la vuelta a 64 bits como en el
 * Lua oficial. Las cadenas son cadenas de bytes (ver lexer.ts).
 */

import { LuaError } from "./lexer.js?v=75ecaf6b5b";

                      
        
           
          
          
          
            
               
              

                              
                         
                    
                   
                                      
                  
                    
                
                  
                
              
                     
 

/** Las funciones nativas son generadores para poder suspenderlas. */
                                                                                           

                                                                                             

                                                                       

export const MAX_INT = 2n ** 63n - 1n;
export const MIN_INT = -(2n ** 63n);

export function isTable(v          )                {
  return v instanceof LuaTable;
}

export function isFunction(v          )                   {
  return (
    typeof v === "object" &&
    v !== null &&
    !(v instanceof LuaTable) &&
    !(v instanceof LuaThread) &&
    ((v               ).kind === "lua" || (v               ).kind === "native")
  );
}

export function isThread(v          )                 {
  return v instanceof LuaThread;
}

export function isInteger(v          )              {
  return typeof v === "bigint";
}

/**
 * Enteros de Lua: siempre `bigint`, con vuelta a 64 bits con signo.
 * (Un `number` es siempre un flotante, como en el intérprete oficial.)
 */
export function intVal(n        )         {
  return BigInt.asIntN(64, n);
}

export function toBig(v                 )         {
  return typeof v === "bigint" ? v : BigInt(v);
}

/**
 * Un hilo (corrutina). El generador se crea al primer `resume` y se reanuda
 * con `next`, así que un `yield` en el fondo de la pila suspende todo.
 */
export class LuaThread {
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

export class LuaTable {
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

export class Scope {
  vars = new Map                  ();
  parent              ;
  /** Argumentos extra de una función vararg, vistos por `...`. */
  varargs                    = null;
  /**
   * Tabla de globales (`_ENV`). Solo la usa el ámbito raíz: una variable que
   * no existe en ningún ámbito se lee y se escribe ahí.
   */
  fallback                  = null;
  /** Locales `<close>` declaradas aquí, para cerrarlas al salir del bloque. */
  toClose                                      = [];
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
