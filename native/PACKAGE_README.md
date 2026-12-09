# Lua 5.4.9 WebAssembly for Node and browsers

This ESM package runs the official Lua 5.4.9 VM in a dedicated WebAssembly Worker. The release tarball contains prebuilt assets; installing or using it does not require Docker. The repository's `npm run native:package` command needs Docker/Emscripten to create a fresh tarball.

## Install

Install the generated tarball with npm:

```bash
npm install ./seis-tonos-native-lua-{{version}}.tgz
```

The artifact is intentionally not published to npm. It can be installed from a local tarball or downloaded from a GitHub Release; the release workflow attaches the tarball and SHA-256 only for stable `v<version>` releases after tests pass.

## Node API

```js
import { runWasmLua } from "seis-tonos-native-lua/node";

const result = await runWasmLua('print(6 * 7)');
if (!result.ok) throw new Error(result.error);
process.stdout.write(result.output);
```

The `lua-wasm` executable is also available after installation:

```bash
lua-wasm --project-root=./my-lua-app --project-file=data/input.bin ./my-lua-app/main.lua
```

The CLI discovers `.lua` files recursively, omits `.git` and `node_modules`, and adds other data only through repeatable `--project-file=RELATIVE_PATH` options. Project paths are opened relative to a pinned directory descriptor; symlinks and special files are rejected.

## Browser API

```js
import { runNativeLua } from "seis-tonos-native-lua/browser";

const files = [{ path: "lib/value.lua", bytes: new TextEncoder().encode("return 42") }];
const result = await runNativeLua('print(require("lib.value"))', { files });
console.log(result.output);
```

The browser export and its `lua-worker.mjs`, `lua-web.mjs`, `lua-web.wasm`, and `lua-input.mjs` files must remain together under the same static URL path. Serve them with a JavaScript/WebAssembly-compatible MIME type and a CSP that permits module Workers and WebAssembly compilation. The repository demo is `public/native-lua/demo.html`.

## Limits and trust

- ESM-only; Node.js `>=22.18` for the Node API and CLI.
- Source: 64 KiB; default timeout: 5 seconds; maximum timeout: 30 seconds including Worker initialization; captured output: 64 KiB.
- Up to 256 project files, 4 MiB each, 16 MiB combined with C modules. C modules: up to 16, 4 MiB each, 128 characters per module name.
- The CLI project scanner examines at most 8,192 entries, 1,024 directories, and 32 directory levels. It reads `.lua` files automatically; other assets are explicit.
- Lua project files and trusted C `SIDE_MODULE` files are code, not data-only inputs. A Worker and WebAssembly memory limit are not a security sandbox. Never run untrusted Lua or C modules.
- `package.path` is restricted to the mounted project files when `files` is supplied; `package.cpath` is `/modules/?.so`. Without `files`, the existing default Lua search path is unchanged.

The tarball includes notices for Lua, Emscripten, musl, and LLVM/compiler-rt. The source repository and build instructions are at <https://github.com/Leonisaurov/seis-tonos>.