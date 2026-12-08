import fs from "node:fs";
import path from "node:path";
import { bytesToString } from "../src/stdlib.ts";

function dentroDe(raiz, archivo) {
  const relativo = path.relative(raiz, archivo);
  return relativo === "" ||
    (relativo !== ".." && !relativo.startsWith(`..${path.sep}`) && !path.isAbsolute(relativo));
}

export function creaVfs(raiz, sistema = fs, directorioRaiz = raiz) {
  const fdDir = process.platform === "linux" ? "/proc/self/fd" : "/dev/fd";
  const { O_RDONLY, O_WRONLY, O_CREAT, O_TRUNC, O_DIRECTORY, O_NOFOLLOW } = sistema.constants;
  if (process.platform === "win32" || O_DIRECTORY === undefined || O_NOFOLLOW === undefined || !sistema.existsSync(fdDir)) {
    throw new Error("la VFS confinada del ejecutor requiere descriptores POSIX con O_DIRECTORY/O_NOFOLLOW");
  }

  const dirFlags = O_RDONLY | O_DIRECTORY | O_NOFOLLOW;
  let rootFd = sistema.openSync(directorioRaiz, dirFlags);
  const fdPath = (fd, nombre) => path.join(fdDir, String(fd), nombre);
  const cierraDescriptor = (fd) => {
    try {
      sistema.closeSync(fd);
    } catch {}
  };

  function abrePadre(nombre) {
    if (rootFd === null || typeof nombre !== "string" || nombre.includes("\0")) return null;
    const destino = path.resolve(raiz, nombre);
    if (!dentroDe(raiz, destino)) return null;
    const relativo = path.relative(raiz, destino);
    if (!relativo) return null;
    const partes = relativo.split(path.sep);
    let fd = rootFd;
    let siguiente;
    try {
      for (let i = 0; i < partes.length - 1; i++) {
        siguiente = sistema.openSync(fdPath(fd, partes[i]), dirFlags);
        if (fd !== rootFd) sistema.closeSync(fd);
        fd = siguiente;
        siguiente = undefined;
      }
      return { fd, archivo: fdPath(fd, partes[partes.length - 1]) };
    } catch {
      if (siguiente !== undefined && siguiente !== fd) cierraDescriptor(siguiente);
      if (fd !== rootFd) cierraDescriptor(fd);
      return null;
    }
  }

  function cierraPadre(padre) {
    if (padre.fd !== rootFd) cierraDescriptor(padre.fd);
  }

  return {
    readFile(nombre) {
      const padre = abrePadre(nombre);
      if (!padre) return null;
      let fd;
      try {
        fd = sistema.openSync(padre.archivo, O_RDONLY | O_NOFOLLOW);
        return bytesToString(sistema.readFileSync(fd));
      } catch {
        return null;
      } finally {
        if (fd !== undefined) cierraDescriptor(fd);
        cierraPadre(padre);
      }
    },
    writeFile(nombre, contenido) {
      const padre = abrePadre(nombre);
      if (!padre) throw new Error(`ruta fuera del directorio de trabajo: ${nombre}`);
      let fd;
      try {
        fd = sistema.openSync(padre.archivo, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0o666);
        sistema.writeFileSync(fd, Buffer.from(contenido, "latin1"));
      } finally {
        if (fd !== undefined) cierraDescriptor(fd);
        cierraPadre(padre);
      }
    },
    removeFile(nombre) {
      const padre = abrePadre(nombre);
      if (!padre) return false;
      try {
        sistema.unlinkSync(padre.archivo);
        return true;
      } catch {
        return false;
      } finally {
        cierraPadre(padre);
      }
    },
    renameFile(origen, destino) {
      const desde = abrePadre(origen);
      if (!desde) return false;
      const hasta = abrePadre(destino);
      if (!hasta) {
        cierraPadre(desde);
        return false;
      }
      try {
        sistema.renameSync(desde.archivo, hasta.archivo);
        return true;
      } catch {
        return false;
      } finally {
        cierraPadre(desde);
        cierraPadre(hasta);
      }
    },
    close() {
      if (rootFd === null) return;
      const fd = rootFd;
      rootFd = null;
      cierraDescriptor(fd);
    },
  };
}