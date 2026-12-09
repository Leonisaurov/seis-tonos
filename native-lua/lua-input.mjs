export const MAX_SOURCE_BYTES = 64 * 1024;
export const MAX_MODULES = 16;
export const MAX_MODULE_NAME_LENGTH = 128;
export const MAX_MODULE_BYTES = 4 * 1024 * 1024;
export const MAX_PROJECT_FILES = 256;
export const MAX_PROJECT_DIRECTORIES = 1024;
export const MAX_PROJECT_ENTRIES = 8192;
export const MAX_PROJECT_DEPTH = 32;
export const MAX_PROJECT_PATH_BYTES = 512;
export const MAX_TOTAL_INPUT_BYTES = 16 * 1024 * 1024;
export const MAX_TOTAL_MODULE_BYTES = MAX_TOTAL_INPUT_BYTES;

export function validateSource(source) {
  if (typeof source !== "string") throw new TypeError("el código Lua debe ser texto");
  if (source.includes("\0")) throw new TypeError("el código Lua debe ser texto sin NUL");
  if (new TextEncoder().encode(source).byteLength > MAX_SOURCE_BYTES) {
    throw new RangeError(`el código Lua supera ${MAX_SOURCE_BYTES} bytes`);
  }
}

export function validateTimeout(timeoutMs) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw new RangeError("timeoutMs debe estar entre 1 y 30000");
  }
  return timeoutMs;
}

function bytesView(inputBytes, errorMessage) {
  let bytes;
  try {
    bytes = inputBytes instanceof ArrayBuffer
      ? new Uint8Array(inputBytes)
      : ArrayBuffer.isView(inputBytes)
        ? new Uint8Array(inputBytes.buffer, inputBytes.byteOffset, inputBytes.byteLength)
        : null;
  } catch {
    bytes = null;
  }
  if (!bytes) throw new TypeError(errorMessage);
  return bytes;
}

export function validateModules(modules, initialTotal = 0) {
  if (!Array.isArray(modules)) throw new TypeError("modules debe ser una lista");
  if (modules.length > MAX_MODULES) throw new RangeError(`se admiten como máximo ${MAX_MODULES} módulos C`);

  let total = initialTotal;
  const names = new Set();
  const validated = modules.map((module) => {
    if (!module || typeof module !== "object") throw new TypeError("módulo C no válido");
    const name = module.name;
    if (typeof name !== "string") throw new TypeError("módulo C no válido");
    if (name.length > MAX_MODULE_NAME_LENGTH) {
      throw new RangeError(`el nombre del módulo supera ${MAX_MODULE_NAME_LENGTH} caracteres`);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(name)) {
      throw new TypeError(`nombre de módulo C no válido: ${name}`);
    }
    if (names.has(name)) throw new TypeError(`módulo C duplicado: ${name}`);
    names.add(name);

    const bytes = bytesView(module.bytes, `bytes no válidos para el módulo ${name}`);
    if (bytes.byteLength > MAX_MODULE_BYTES) {
      throw new RangeError(`el módulo ${name} supera ${MAX_MODULE_BYTES} bytes`);
    }
    total += bytes.byteLength;
    if (total > MAX_TOTAL_INPUT_BYTES) {
      throw new RangeError(`los archivos y módulos C superan ${MAX_TOTAL_INPUT_BYTES} bytes en total`);
    }
    return { name, bytes };
  });
  return { modules: validated, totalBytes: total };
}

function validUtf8Length(value) {
  const encoded = new TextEncoder().encode(value);
  if (new TextDecoder("utf-8", { fatal: true }).decode(encoded) !== value) {
    throw new TypeError("la ruta del archivo no es UTF-8 válido");
  }
  return encoded.byteLength;
}

export function validateProjectFiles(files) {
  if (!Array.isArray(files)) throw new TypeError("files debe ser una lista");
  if (files.length > MAX_PROJECT_FILES) {
    throw new RangeError(`se admiten como máximo ${MAX_PROJECT_FILES} archivos del proyecto`);
  }

  let total = 0;
  const paths = new Set();
  const validated = files.map((file) => {
    if (!file || typeof file !== "object") throw new TypeError("archivo del proyecto no válido");
    const filePath = file.path;
    if (typeof filePath !== "string" || filePath.length === 0) {
      throw new TypeError("ruta de archivo del proyecto no válida");
    }
    if (filePath.startsWith("/") || filePath.endsWith("/") || filePath.includes("\\") || /[\u0000-\u001f\u007f]/.test(filePath)) {
      throw new TypeError(`ruta de archivo del proyecto no válida: ${filePath}`);
    }
    const pathBytes = validUtf8Length(filePath);
    if (pathBytes > MAX_PROJECT_PATH_BYTES) {
      throw new RangeError(`la ruta del archivo supera ${MAX_PROJECT_PATH_BYTES} bytes`);
    }
    const components = filePath.split("/");
    if (components.some((component) => component === "" || component === "." || component === "..")) {
      throw new TypeError(`ruta de archivo del proyecto no válida: ${filePath}`);
    }
    if (paths.has(filePath)) throw new TypeError(`ruta de archivo del proyecto duplicada: ${filePath}`);
    paths.add(filePath);

    const bytes = bytesView(file.bytes, `bytes no válidos para el archivo ${filePath}`);
    if (bytes.byteLength > MAX_MODULE_BYTES) {
      throw new RangeError(`el archivo ${filePath} supera ${MAX_MODULE_BYTES} bytes`);
    }
    total += bytes.byteLength;
    if (total > MAX_TOTAL_INPUT_BYTES) {
      throw new RangeError(`los archivos y módulos C superan ${MAX_TOTAL_INPUT_BYTES} bytes en total`);
    }
    return { path: filePath, bytes };
  });

  for (const filePath of paths) {
    let separator = filePath.indexOf("/");
    while (separator !== -1) {
      const parent = filePath.slice(0, separator);
      if (paths.has(parent)) {
        throw new TypeError(`un archivo del proyecto también es directorio: ${parent}`);
      }
      separator = filePath.indexOf("/", separator + 1);
    }
  }

  return { files: validated, totalBytes: total };
}