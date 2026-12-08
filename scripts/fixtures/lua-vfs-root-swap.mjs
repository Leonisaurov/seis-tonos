import fs from "node:fs";
import path from "node:path";

const root = process.env.SEIS_TONOS_TEST_ROOT;
if (!root) throw new Error("SEIS_TONOS_TEST_ROOT es obligatorio para este fixture");

const resolvedRoot = path.resolve(root);
const originalRealpathSync = fs.realpathSync.bind(fs);
const originalOpenSync = fs.openSync.bind(fs);
let swapped = false;

function swapRoot() {
  if (swapped) return;
  fs.renameSync(root, `${root}.original`);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, "secret.txt"), "replacement");
  swapped = true;
}

fs.realpathSync = function (pathname, ...args) {
  const resolved = originalRealpathSync(pathname, ...args);
  if (!swapped && typeof pathname === "string" && path.resolve(pathname) === resolvedRoot) {
    swapRoot();
  }
  return resolved;
};

fs.openSync = function (pathname, flags, ...args) {
  const fd = originalOpenSync(pathname, flags, ...args);
  if (!swapped && pathname === "." && typeof flags === "number" && (flags & fs.constants.O_DIRECTORY) !== 0) {
    swapRoot();
  }
  return fd;
};