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

### Aurora-specific readable profile (experimental)

`translateReadable(source, from, {profile:"aurora"})` additionally accepts typed
Aurora DOM and Canvas receivers. This is not a new runtime or an untyped
colon-to-dot rewrite. Native host methods preserve receiver binding and evaluate
the receiver once; property reads/writes are type-gated. The explicit host
profile allows known document queries (nullable), selected DOM property/attribute,
classList/style operations, selected Canvas 2D scalar methods, and synchronous
zero-argument click callbacks with compatible captures. Explicit null/nil
comparisons and object conditions are portable. DOM operations still require the
target document to contain the relevant elements. Lua pairs over a known plain
record only converts the distinct-ID listener-registration pattern, not arbitrary
order-sensitive effects; reverse Object.entries preserves the known key order.
Unknown object methods, callbacks with event arguments, numeric coercions,
mutation of receiver bindings, mutable captures and unsupported Web APIs refuse
the entire conversion. Actual Aurora guest acceptance is maintained separately
in the consuming repository. Portable readable and fidelity behavior are unchanged.

The additional Aurora-only function analysis permits nonrecursive local
functions with up to five simple parameters and a fixed inferred primitive
signature or no parameters; procedures need not synthesize a return. Signature
trials are bounded (1,200 per compilation), do not execute source, and every
callsite must satisfy the selected signature. A capture can be used when a
whole-source write scan establishes no reassignment or when all writes match
the same positive, closed cyclic integer invariant over an immutable dense
array. This handles palettes/scene cycling without guessing unbounded counters.
Canvas dimensions refine only after a top-level successful native getContext
call, and finite constant floating expressions are supported in the Canvas
profile. Mutating cached nodes, arbitrary captures, unknown function
parameters and non-finite or unproved numeric expressions still refuse.

For Aurora readable Lua → JS, integer captures that cannot be bounded by a
proved invariant may be represented explicitly as signed 64-bit BigInt:
`BigInt.asIntN(64, n + BigInt(delta))`, not lossy Number arithmetic. This
preserves Lua integer wrap and exact values past 2^53. The direct emitter only
accepts signed64 normalized arithmetic and positive exact modulo, explicit
scalar text conversion and safe proven array indexing; unknown/unbounded JS
BigInt arithmetic is not approximated as Lua numbers. Reverse conversion recognizes
the exact normalization and modulo shape. Ordinary safe integer code remains
unadorned. Array index shifts are cancelled only when the emitter's arithmetic
proof certifies the literal offset and the original expression is evaluated once.

### Localized semantic helpers for larger Aurora games

The explicit option `{profile:"aurora", localizedHelpers:true}` first tries
the direct proof. For unsupported dynamic game constructs it can instead emit
ordinary editable JavaScript statements and functions at the beginning of the
source, with clearly marked local named semantic helpers at the end (no opaque
H/J interpreter or whole-program wrapper). The helpers implement Lua's nil and
truthiness, normalized Map table keys/length/iteration, simultaneous indexed
assignment, explicit multiple-result expansion, protected calls, signed64 and
finite-float arithmetic/text formatting, bounded loops and selected Aurora
native DOM/event/storage/timer methods. The returned `helpers` metadata is
nonempty only for this tier, so the consuming UI can disclose the dependency.

The reverse translator authenticates the exact helper suffix, parses the actual
edited JavaScript body (not embedded original Lua), and reconstructs native
Lua statements. Modifying the helper definitions, arbitrary unsupported JS or
outside-profile capabilities refuses the entire conversion. The bounded helper
profile permits only selected patterns/formatting/host methods; random draw
ranges/distributions are preserved but the exact unseeded RNG sequence is not
a portable observable. Native host error text can differ between languages.
The actual four game projects need separate real Aurora guest/browser acceptance;
the source differential suite is not a substitute for that evidence.
