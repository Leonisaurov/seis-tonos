import vm from "node:vm";
import { transpile } from "../src/emit.ts";
import { LuaHost } from "../src/luaHost.ts";

export function createNodeLuaCompiler() {
  return (source, chunkName, environment, host) => {
    const js = transpile(source, { chunkName, debugFrames: true, dynamicCompile: true })
      .replace("export function main(", "function main(");
    const main = vm.compileFunction(`${js}\nreturn main;`, [], { filename: chunkName })();
    return host.fn(chunkName, (args) => main(host, args, environment), chunkName, 1, 1, 0, true);
  };
}

export class NodeDynamicLuaHost extends LuaHost {
  constructor(options = {}) {
    super(options);
    this.dynamicCompiler = createNodeLuaCompiler();
  }

  compile(source, chunkName = "=(load)", environment = this.globals) {
    return this.dynamicCompiler(source, chunkName, environment, this);
  }

  get supportsDynamicCompile() {
    return true;
  }
}