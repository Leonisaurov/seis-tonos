/* Traducido de Lua por scripts/build-client.mjs — no editar a mano. */
/* Chunk: barrido.lua */
export function main(H, _$a) {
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
