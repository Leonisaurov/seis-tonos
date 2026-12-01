/* Traducido de Lua por scripts/build-client.mjs — no editar a mano. */
/* Chunk: partitura.lua */
export function main(H, _$a) {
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
