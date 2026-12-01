/**
 * Ayudas para implementar la librería estándar: comprobación de argumentos,
 * conversión de índices y mensajes de error como los de `luaL_argerror`.
 */

import { LuaError } from "./lexer.js?v=75ecaf6b5b";
                                            
                                               
import { isTable, LuaTable, isInteger } from "./luaValues.js?v=75ecaf6b5b";
import { strToNum } from "./luaNum.js?v=75ecaf6b5b";

/** Error de argumento: `bad argument #n to 'fn' (msg)`. */
export function argError(n        , fn        , message        )        {
  throw new LuaError(`bad argument #${n} to '${fn}' (${message})`);
}

export function typeArgError(n        , fn        , expected        , got          , I         )        {
  return argError(n, fn, `${expected} expected, got ${I.typeName(got)}`);
}

export function checkAny(args            , n        , fn        )           {
  if (n > args.length) argError(n, fn, "value expected");
  return args[n - 1] ?? null;
}

export function checkString(args            , n        , fn        , I         )         {
  const v = n <= args.length ? args[n - 1] : null;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "bigint") return I.toStr(v);
  return typeArgError(n, fn, "string", v, I);
}

/** Cadena o número: `luaL_checknumber` acepta cadenas numéricas. */
export function checkNumber(args            , n        , fn        , I         )         {
  const v = n <= args.length ? args[n - 1] : null;
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string") {
    const x = strToNum(v);
    if (x !== null) return Number(x);
  }
  return typeArgError(n, fn, "number", v, I);
}

export function checkInteger(args            , n        , fn        , I         )                  {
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

export function optInteger(args            , n        , fn        , I         , def                 )                  {
  const v = n <= args.length ? args[n - 1] : null;
  if (v === null || v === undefined) return def;
  return checkInteger(args, n, fn, I);
}

export function checkTable(args            , n        , fn        , I         )           {
  const v = n <= args.length ? args[n - 1] : null;
  if (isTable(v)) return v;
  return typeArgError(n, fn, "table", v, I);
}

export function optTable(args            , n        , fn        , I         )                  {
  const v = n <= args.length ? args[n - 1] : null;
  if (v === null || v === undefined) return null;
  return checkTable(args, n, fn, I);
}

export function checkFunction(args            , n        , fn        , I         )           {
  const v = n <= args.length ? args[n - 1] : null;
  if (typeof v === "object" && v !== null && "kind" in (v          )) return v;
  return typeArgError(n, fn, "function", v, I);
}

/** Índice relativo a una cadena: `posrelatI`. */
export function posRelative(pos        , len        )         {
  if (pos >= 0) return pos;
  if (pos < -len) return 0;
  return len + pos + 1;
}

/** Índice normalizado a base 0; -1 si cae fuera. */
export function strIndex(pos        , len        )         {
  const p = posRelative(pos, len);
  if (p < 1 || p > len + 1) return -1;
  return p - 1;
}

export function toInt(v          , I         )         {
  const x = I.toInteger(v);
  return Number(x);
}
