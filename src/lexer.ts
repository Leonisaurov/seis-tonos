export type TokKind = "name" | "number" | "string" | "keyword" | "op" | "eof";

export interface Token {
  kind: TokKind;
  value: string;
  line: number;
}

const KEYWORDS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true",
  "until", "while",
]);

const OPS = [
  "...", "..", "==", "~=", "<=", ">=", "//", "::",
  "+", "-", "*", "/", "%", "^", "#", "<", ">", "=", "(", ")", "{", "}",
  "[", "]", ";", ":", ",", ".",
];

export class LuaError extends Error {
  line: number;
  constructor(message: string, line: number) {
    super(`line ${line}: ${message}`);
    this.line = line;
  }
}

export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;

  const peek = (n = 0) => src[i + n];

  while (i < src.length) {
    const c = src[i];

    if (c === "\n") { line++; i++; continue; }
    if (c === " " || c === "\t" || c === "\r") { i++; continue; }

    // comments
    if (c === "-" && peek(1) === "-") {
      i += 2;
      if (peek() === "[") {
        const open = /^\[(=*)\[/.exec(src.slice(i));
        if (open) {
          const close = "]" + open[1] + "]";
          const end = src.indexOf(close, i + open[0].length);
          if (end < 0) throw new LuaError("unfinished long comment", line);
          line += (src.slice(i, end).match(/\n/g) || []).length;
          i = end + close.length;
          continue;
        }
      }
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }

    // long strings
    if (c === "[") {
      const open = /^\[(=*)\[/.exec(src.slice(i));
      if (open) {
        const close = "]" + open[1] + "]";
        const start = i + open[0].length;
        const end = src.indexOf(close, start);
        if (end < 0) throw new LuaError("unfinished long string", line);
        let text = src.slice(start, end);
        if (text.startsWith("\n")) text = text.slice(1);
        tokens.push({ kind: "string", value: text, line });
        line += (text.match(/\n/g) || []).length;
        i = end + close.length;
        continue;
      }
    }

    // strings
    if (c === '"' || c === "'") {
      const quote = c;
      let out = "";
      i++;
      while (true) {
        if (i >= src.length) throw new LuaError("unfinished string", line);
        const ch = src[i];
        if (ch === quote) { i++; break; }
        if (ch === "\n") throw new LuaError("newline in string", line);
        if (ch === "\\") {
          const n = src[i + 1];
          i += 2;
          if (n === "n") out += "\n";
          else if (n === "t") out += "\t";
          else if (n === "r") out += "\r";
          else if (n === "\\") out += "\\";
          else if (n === '"') out += '"';
          else if (n === "'") out += "'";
          else if (n === "\n") { line++; out += "\n"; }
          else out += n ?? "";
          continue;
        }
        out += ch;
        i++;
      }
      tokens.push({ kind: "string", value: out, line });
      continue;
    }

    // numbers
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(peek(1) ?? ""))) {
      let raw = "";
      while (i < src.length && /[0-9a-fA-FxX.]/.test(src[i])) {
        if (src[i] === "." && src[i + 1] === ".") break;
        raw += src[i];
        i++;
      }
      if (/e/i.test(src[i] ?? "") && /[+-]/.test(peek(1) ?? "")) {
        raw += src[i] + src[i + 1];
        i += 2;
        while (i < src.length && /[0-9]/.test(src[i])) { raw += src[i]; i++; }
      }
      tokens.push({ kind: "number", value: raw, line });
      continue;
    }

    // names / keywords
    if (/[A-Za-z_\u00C0-\uFFFF]/.test(c)) {
      let name = "";
      while (i < src.length && /[A-Za-z0-9_\u00C0-\uFFFF]/.test(src[i])) {
        name += src[i];
        i++;
      }
      tokens.push({ kind: KEYWORDS.has(name) ? "keyword" : "name", value: name, line });
      continue;
    }

    // operators
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new LuaError(`unexpected character ${JSON.stringify(c)}`, line);
    tokens.push({ kind: "op", value: op, line });
    i += op.length;
  }

  tokens.push({ kind: "eof", value: "<eof>", line });
  return tokens;
}
