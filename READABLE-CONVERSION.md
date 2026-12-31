# Optional readable source conversion

The exact converters in `src/emit.ts` and `src/jsToLua.ts` remain the defaults.
They preserve language semantics using their respective runtime helpers.
`src/readable.ts` is a separate, opt-in API for editing a portable subset:

```ts
import { translateReadable } from "./src/readable.ts";
const result = translateReadable(
  "-- Buscaminas clásico: primera casilla segura, expansión y banderas.\nlocal rows,cols,mines = 8,8,10",
  "lua"
);
if (result.ok) console.log(result.code);
else console.error(result.diagnostics);
```

Output:

```js
// Buscaminas clásico: primera casilla segura, expansión y banderas.
let [rows, cols, mines] = [8, 8, 10];
```

The opposite direction uses `"javascript"`. A successful result contains plain
source code, no runtime bundle, no implicit execution, no H/J wrappers, and
no generated compatibility globals. A refusal has `ok: false`, `code: null`
and a diagnostic code, line and explanation. It never claims that partial or
approximate output is correct. A UI may recommend switching to Fidelity,
but must not silently substitute it or overwrite the user's source.

## Supported direct semantics

* Closed scripts, ASCII names valid in both languages, ordinary non-shadowing
  lexical locals, explicitly initialized values, const bindings, ordered and
  parallel assignments with known arity. JS literal array destructuring maps
  to Lua parallel assignment.
* Safe, finite signed integers, addition/subtraction/multiplication/remainder
  when an interval proof guarantees exactness and compatible remainder/zero
  behavior. Booleans, Unicode text, string concatenation, strict primitive
  equality, ordered integer/ASCII-text comparisons. Actual boolean conditions,
  short-circuiting, if/else and nested blocks.
* Dense arrays, static data records, read-only statically known fields and
  in-range indexing, with one-based Lua / zero-based JavaScript adjustment.
  Length on dense arrays. Bounds can be derived from bounded loop variables.
* Bounded numeric Lua for loops and canonical JS for loops with literal bounds.
  Assignment of outer state in a loop is conservatively refused.
* Locally defined zero-argument functions with a single direct return,
  immutable captures, no recursion, no method receiver or escaping function.
  Locally bound JS function expressions/arrow functions only; hoisted function
  declarations are deliberately not guessed.
* Scalar `print` / `console.log` with correct argument separator.
  JavaScript multi-argument logging with a possible format-string first
  operand is refused because console formatting is host-dependent.
* Comments are collected by the actual lexers, not regex replacement. Their
  text and order are retained as target-language line comments near the
  nearest statement; inline comments may move to a separate line. Formatting
  is regenerated from the parsed AST, not from generated fidelity output.

## Explicit limitations

No claim of general semantic equivalence is made. The readable API refuses
Lua floats, unsafe integer ranges (including arithmetic overflow),
JavaScript BigInt, negative zero, byte escapes and ambiguous text encodings,
nil/null/undefined, nonboolean truthiness, coercive equality, multiple
returns/varargs, unknown globals, dynamic or missing keys, sparse/heterogeneous
table shapes, table mutation, metatables/prototypes, unproven parameters,
mutable captures, generators/async/promises, DOM and other host APIs.
Scope shadowing, dynamic loops and implicit control-flow/state changes that
cannot be proved direct are also refused. For these cases, select Fidelity
and use the qualified runtime/profile; its own explicit limitations still
apply.

The readable proof uses static values/types, conservative integer intervals,
scope-local binding state, array bounds and merged branch facts. It does not
execute user code to infer types, contact a model, or infer a browser API from
a method name. It is intentionally conservative: a rejected program may be
perfectly valid source, but has not met the direct lowering proof. Output
should still be tested in the actual intended host environment.

## Qualification

`LUA_BIN=/path/to/lua5.4 node scripts/test-readable.mjs` executes both original
and emitted scripts under real Node and official Lua 5.4 and compares stdout
byte-for-byte. It separately asserts the exact example, comments, no H/J
runtime wrapper and precise refusals. This suite runs alongside the existing
fidelity suites in `.github/workflows/comprobaciones.yml`.
