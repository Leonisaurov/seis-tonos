/* Traducido de Lua por scripts/build-client.mjs — no editar a mano. */
/* Chunk: teclas.lua */
export function main(H, _$a) {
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
