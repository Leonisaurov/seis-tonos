import fs from "node:fs";
import path from "node:path";
import {
  MAX_MODULE_BYTES,
  MAX_PROJECT_DEPTH,
  MAX_PROJECT_DIRECTORIES,
  MAX_PROJECT_ENTRIES,
  MAX_PROJECT_FILES,
  MAX_PROJECT_PATH_BYTES,
  MAX_TOTAL_INPUT_BYTES,
  validateProjectFiles,
} from "../native/lua-input.mjs";

const ignoredDirectories = new Set([".git", "node_modules"]);
const directoryFlags = fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW;
const fileFlags = fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW;
const descriptorRoot = ["/proc/self/fd", "/dev/fd"].find((candidate) => fs.existsSync(candidate));

function descriptorPath(fd) {
  if (!descriptorRoot || !fs.constants.O_DIRECTORY || !fs.constants.O_NOFOLLOW) {
    throw new Error("--project-root requiere descriptores POSIX con O_NOFOLLOW");
  }
  return path.join(descriptorRoot, String(fd));
}

function readBoundedDescriptor(fd, maxBytes, description) {
  const stat = fs.fstatSync(fd);
  if (!stat.isFile()) throw new TypeError(`${description} debe ser un archivo regular`);
  if (stat.size > maxBytes) throw new RangeError(`${description} supera ${maxBytes} bytes`);

  const buffer = Buffer.allocUnsafe(maxBytes + 1);
  let offset = 0;
  while (offset < buffer.byteLength) {
    const read = fs.readSync(fd, buffer, offset, buffer.byteLength - offset, null);
    if (read === 0) break;
    offset += read;
  }
  if (offset > maxBytes) throw new RangeError(`${description} supera ${maxBytes} bytes`);
  return Buffer.from(buffer.subarray(0, offset));
}

function strictName(rawName) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(rawName);
  } catch {
    throw new TypeError("el proyecto contiene una ruta que no es UTF-8 válido");
  }
}

function validatePath(filePath) {
  validateProjectFiles([{ path: filePath, bytes: new Uint8Array() }]);
  if (Buffer.byteLength(filePath, "utf8") > MAX_PROJECT_PATH_BYTES) {
    throw new RangeError(`la ruta del archivo supera ${MAX_PROJECT_PATH_BYTES} bytes`);
  }
}

function readFromRoot(rootFd, filePath, maxBytes, description) {
  validatePath(filePath);
  const parts = filePath.split("/");
  const openDirectories = [];
  let parentFd = rootFd;
  let fileFd;
  try {
    for (const part of parts.slice(0, -1)) {
      const directory = fs.openSync(path.join(descriptorPath(parentFd), part), directoryFlags);
      openDirectories.push(directory);
      parentFd = directory;
    }
    fileFd = fs.openSync(path.join(descriptorPath(parentFd), parts.at(-1)), fileFlags);
    return readBoundedDescriptor(fileFd, maxBytes, description);
  } finally {
    if (fileFd !== undefined) fs.closeSync(fileFd);
    for (const fd of openDirectories.reverse()) fs.closeSync(fd);
  }
}

export function openLuaProject(rootDirectory, { assetPaths = [], initialBytes = 0 } = {}) {
  if (typeof rootDirectory !== "string" || rootDirectory.length === 0) {
    throw new TypeError("--project-root requiere un directorio");
  }
  if (!Array.isArray(assetPaths)) throw new TypeError("--project-file debe ser una lista");
  if (!Number.isInteger(initialBytes) || initialBytes < 0 || initialBytes > MAX_TOTAL_INPUT_BYTES) {
    throw new RangeError("tamaño inicial de módulos C no válido");
  }

  const rootPath = path.resolve(rootDirectory);
  const rootFd = fs.openSync(rootPath, directoryFlags);
  let closed = false;
  const files = [];
  let totalBytes = initialBytes;
  let entries = 0;
  let directories = 1;

  function close() {
    if (closed) return;
    closed = true;
    fs.closeSync(rootFd);
  }

  function canAdd(filePath) {
    if (files.length >= MAX_PROJECT_FILES) {
      throw new RangeError(`se admiten como máximo ${MAX_PROJECT_FILES} archivos del proyecto`);
    }
    validateProjectFiles([
      ...files.map(({ path: existingPath }) => ({ path: existingPath, bytes: new Uint8Array() })),
      { path: filePath, bytes: new Uint8Array() },
    ]);
  }

  function addFile(filePath, fd) {
    canAdd(filePath);
    const remaining = MAX_TOTAL_INPUT_BYTES - totalBytes;
    const limit = Math.min(MAX_MODULE_BYTES, remaining);
    const bytes = readBoundedDescriptor(fd, limit, `archivo ${filePath}`);
    totalBytes += bytes.byteLength;
    files.push({ path: filePath, bytes });
  }

  function visit(directoryFd, relativeDirectory, depth) {
    const directory = fs.opendirSync(descriptorPath(directoryFd), { encoding: "buffer", bufferSize: 1 });
    try {
      let entry;
      while ((entry = directory.readSync()) !== null) {
        const name = strictName(entry.name);
        if (name === "." || name === ".." || ignoredDirectories.has(name)) continue;
        entries++;
        if (entries > MAX_PROJECT_ENTRIES) {
          throw new RangeError(`el proyecto supera ${MAX_PROJECT_ENTRIES} entradas examinadas`);
        }

        const filePath = relativeDirectory ? `${relativeDirectory}/${name}` : name;
        const candidate = path.join(descriptorPath(directoryFd), name);
        let childDirectory;
        try {
          childDirectory = fs.openSync(candidate, directoryFlags);
        } catch (error) {
          if (error.code === "ELOOP") throw new TypeError(`no se admiten symlinks en el proyecto: ${filePath}`);
          if (error.code !== "ENOTDIR") throw error;
          let fileFd;
          try {
            fileFd = fs.openSync(candidate, fileFlags);
          } catch (fileError) {
            if (fileError.code === "ELOOP") {
              throw new TypeError(`no se admiten symlinks en el proyecto: ${filePath}`);
            }
            throw fileError;
          }
          try {
            if (!fs.fstatSync(fileFd).isFile()) {
              throw new TypeError(`el proyecto contiene un archivo no regular: ${filePath}`);
            }
            if (name.endsWith(".lua")) addFile(filePath, fileFd);
          } finally {
            fs.closeSync(fileFd);
          }
          continue;
        }
        try {
          if (depth >= MAX_PROJECT_DEPTH) {
            throw new RangeError(`el proyecto supera ${MAX_PROJECT_DEPTH} niveles de directorio`);
          }
          directories++;
          if (directories > MAX_PROJECT_DIRECTORIES) {
            throw new RangeError(`el proyecto supera ${MAX_PROJECT_DIRECTORIES} directorios`);
          }
          visit(childDirectory, filePath, depth + 1);
        } finally {
          fs.closeSync(childDirectory);
        }
      }
    } finally {
      directory.closeSync();
    }
  }

  try {
    descriptorPath(rootFd);
    visit(rootFd, "", 0);
    for (const assetPath of assetPaths) {
      validatePath(assetPath);
      canAdd(assetPath);
      const remaining = MAX_TOTAL_INPUT_BYTES - totalBytes;
      const limit = Math.min(MAX_MODULE_BYTES, remaining);
      const bytes = readFromRoot(rootFd, assetPath, limit, `archivo ${assetPath}`);
      totalBytes += bytes.byteLength;
      files.push({ path: assetPath, bytes });
    }
    validateProjectFiles(files);
    return {
      rootPath,
      files,
      readFile(filePath, maxBytes, description) {
        if (closed) throw new Error("el proyecto ya está cerrado");
        return readFromRoot(rootFd, filePath, maxBytes, description);
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}