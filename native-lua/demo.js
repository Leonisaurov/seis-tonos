import { MAX_MODULE_BYTES, MAX_PROJECT_ENTRIES, MAX_PROJECT_FILES, MAX_TOTAL_INPUT_BYTES, validateProjectFiles } from "./lua-input.mjs";
import { runNativeLua } from "./lua-worker-client.mjs";

const source = document.querySelector("#source");
const projectInput = document.querySelector("#project-files");
const assetInput = document.querySelector("#asset-files");
const runButton = document.querySelector("#run");
const output = document.querySelector("#output");
const status = document.querySelector("#status");

function setStatus(message, state) {
  status.textContent = message;
  status.dataset.state = state;
}

function projectPath(file, rootName) {
  const filePath = file.webkitRelativePath || file.name;
  const prefix = rootName ? `${rootName}/` : "";
  return prefix && filePath.startsWith(prefix) ? filePath.slice(prefix.length) : filePath;
}

function selectedFiles() {
  const projectFiles = Array.from(projectInput.files);
  if (projectFiles.length > MAX_PROJECT_ENTRIES) {
    throw new RangeError(`la selección supera ${MAX_PROJECT_ENTRIES} entradas`);
  }
  const rootName = projectFiles[0]?.webkitRelativePath?.split("/")[0] ?? "";
  const luaFiles = projectFiles
    .map((file) => ({ file, path: projectPath(file, rootName) }))
    .filter(({ file, path: filePath }) =>
      file.name.endsWith(".lua") &&
      !filePath.split("/").some((part) => part === ".git" || part === "node_modules"),
    );
  const assets = Array.from(assetInput.files, (file) => ({ file, path: file.webkitRelativePath || file.name }));
  const selected = [...luaFiles, ...assets];
  if (selected.length > MAX_PROJECT_FILES) {
    throw new RangeError(`se admiten como máximo ${MAX_PROJECT_FILES} archivos`);
  }

  let total = 0;
  for (const { file } of selected) {
    if (file.size > MAX_MODULE_BYTES) throw new RangeError(`${file.name} supera ${MAX_MODULE_BYTES} bytes`);
    total += file.size;
    if (total > MAX_TOTAL_INPUT_BYTES) {
      throw new RangeError(`los archivos superan ${MAX_TOTAL_INPUT_BYTES} bytes en total`);
    }
  }
  validateProjectFiles(selected.map(({ path }) => ({ path, bytes: new Uint8Array() })));
  return selected;
}

async function run() {
  runButton.disabled = true;
  output.textContent = "";
  setStatus("Preparing selected files…", "running");
  try {
    const files = await Promise.all(selectedFiles().map(async ({ file, path }) => ({
      path,
      bytes: new Uint8Array(await file.arrayBuffer()),
    })));
    setStatus("Running Lua in a fresh Worker…", "running");
    const result = await runNativeLua(source.value, { files, timeoutMs: 5000 });
    output.textContent = result.output;
    setStatus("Finished", "done");
  } catch (error) {
    output.textContent = error.output ?? "";
    output.textContent += error.message ? `${error.message}\n` : "Execution failed.\n";
    setStatus(error.name === "TimeoutError" ? "Timed out" : "Could not run Lua", "error");
  } finally {
    runButton.disabled = false;
  }
}

runButton.addEventListener("click", run);