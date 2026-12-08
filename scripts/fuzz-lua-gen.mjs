export const FAMILIAS = ["aritmetica", "control", "tablas", "closures", "coroutines", "metamethods", "close", "utf8"];

function randomFor(seed) {
  let state = seed >>> 0 || 0x9e3779b9;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

function integer(random, max) {
  return Math.floor(random() * max);
}

function choose(random, values) {
  return values[integer(random, values.length)];
}

export function cadena(value) {
  if (Buffer.byteLength(value, "utf8") > 64) throw new RangeError("cadena Lua generada >64 bytes");
  return { value, source: JSON.stringify(value) };
}

export function concatena(left, right) {
  const value = left.value + right.value;
  if (Buffer.byteLength(value, "utf8") > 64) throw new RangeError("concatenación Lua generada >64 bytes");
  return { value, source: `(${left.source}..${right.source})` };
}

export function genera(seed, index) {
  const family = FAMILIAS[index % FAMILIAS.length];
  const random = randomFor((seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0);

  if (family === "aritmetica") {
    const a = 1 + integer(random, 40);
    const b = 1 + integer(random, 12);
    const c = 1 + integer(random, 9);
    return {
      family,
      source: `local a=${a}; local b=${b}; local c=${c}; local x=(a+b)*c-b; print(x,a//b,a%b,(a&c)|(b&c))`,
    };
  }

  if (family === "control") {
    const start = integer(random, 10) - 5;
    const end = 1 + integer(random, 8);
    return {
      family,
      source: `local total=${start}; for i=1,${end} do if i%2==0 then total=total+i else total=total-i end end; print(total)`,
    };
  }

  if (family === "tablas") {
    const length = 1 + integer(random, 8);
    const values = Array.from({ length }, () => integer(random, 20)).join(",");
    const key = integer(random, length) + 1;
    const extra = integer(random, 30);
    return {
      family,
      source: `local t={${values}}; t.marca=${extra}; print(#t,t[1],t[${key}],t.marca)`,
    };
  }

  if (family === "closures") {
    const offset = integer(random, 20) - 10;
    const factor = 1 + integer(random, 4);
    const a = integer(random, 20) - 10;
    const b = integer(random, 20) - 10;
    return {
      family,
      source: `local function fabrica(x) local factor=${factor}; return function(y) return x+factor*y end end; local f=fabrica(${offset}); print(f(${a}),fabrica(${b})(${a}))`,
    };
  }

  if (family === "coroutines") {
    const start = integer(random, 20) - 10;
    const answer = integer(random, 20) - 10;
    return {
      family,
      source: `local co=coroutine.create(function(n) local answer=coroutine.yield(n+1); return answer+n end); local ok,yielded=coroutine.resume(co,${start}); local done,result=coroutine.resume(co,${answer}); print(ok,yielded,done,result,coroutine.status(co))`,
    };
  }

  if (family === "metamethods") {
    const base = 1 + integer(random, 30);
    const add = 1 + integer(random, 10);
    return {
      family,
      source: `local t=setmetatable({base=${base}},{__index=function(self,key) if key=="value" then return rawget(self,"base")+2 end end,__add=function(self,other) return self.value+other end,__len=function(self) return self.base%7 end}); print(t.value,t+${add},#t)`,
    };
  }

  if (family === "close") {
    const initial = integer(random, 20);
    return {
      family,
      source: `local closed=0; do local guard <close> = setmetatable({}, {__close=function() closed=closed+1 end}); closed=${initial}; end; print(closed)`,
    };
  }

  const words = ["sonido", "café", "音", "🙂", "廣東話", "ñandú", "粤语"];
  const left = cadena(choose(random, words));
  const middle = cadena(choose(random, words));
  const right = cadena(choose(random, words));
  const text = concatena(concatena(left, middle), right);
  return {
    family,
    source: `local texto=${text.source}; print(texto,#texto,utf8.len(texto))`,
  };
}