import { tokenize, LuaError } from "./lexer.ts";
import type { Token } from "./lexer.ts";

export type Expr =
  | { k: "number"; v: number }
  | { k: "string"; v: string }
  | { k: "bool"; v: boolean }
  | { k: "nil" }
  | { k: "vararg" }
  | { k: "var"; name: string }
  | { k: "index"; obj: Expr; key: Expr }
  | { k: "call"; fn: Expr; args: Expr[] }
  | { k: "method"; obj: Expr; name: string; args: Expr[] }
  | { k: "bin"; op: string; l: Expr; r: Expr }
  | { k: "un"; op: string; e: Expr }
  | { k: "and"; l: Expr; r: Expr }
  | { k: "or"; l: Expr; r: Expr }
  | {
      k: "table";
      items: { key: Expr | null; value: Expr }[];
    }
  | { k: "func"; params: string[]; vararg: boolean; body: Stat[]; line: number };

export type Stat =
  | { k: "local"; names: string[]; exprs: Expr[] }
  | { k: "assign"; targets: Expr[]; exprs: Expr[] }
  | { k: "callstat"; e: Expr }
  | { k: "do"; body: Stat[] }
  | { k: "while"; cond: Expr; body: Stat[] }
  | { k: "repeat"; body: Stat[]; cond: Expr }
  | { k: "if"; clauses: { cond: Expr; body: Stat[] }[]; orelse: Stat[] | null }
  | { k: "numfor"; name: string; from: Expr; to: Expr; step: Expr | null; body: Stat[] }
  | { k: "genfor"; names: string[]; exprs: Expr[]; body: Stat[] }
  | { k: "funcstat"; target: Expr; method: string | null; fn: Expr }
  | { k: "return"; exprs: Expr[] }
  | { k: "break" };

const BINPREC: Record<string, [number, number]> = {
  or: [1, 1], and: [2, 2],
  "<": [3, 3], ">": [3, 3], "<=": [3, 3], ">=": [3, 3], "~=": [3, 3], "==": [3, 3],
  "..": [5, 4],
  "+": [6, 6], "-": [6, 6],
  "*": [7, 7], "/": [7, 7], "//": [7, 7], "%": [7, 7],
  "^": [10, 9],
};
const UNARY_PREC = 8;

export class Parser {
  private toks: Token[];
  private p = 0;
  line = 1;

  constructor(src: string) {
    this.toks = tokenize(src);
  }

  private get tok(): Token { return this.toks[this.p++]; }
  private peek(n = 0): Token { return this.toks[Math.min(this.p + n, this.toks.length - 1)]; }
  private is(v: string): boolean {
    const t = this.peek();
    return (t.kind === "op" || t.kind === "keyword") && t.value === v;
  }
  private accept(v: string): boolean {
    if (this.is(v)) { this.p++; return true; }
    return false;
  }
  private expect(v: string): Token {
    if (!this.is(v)) {
      const t = this.peek();
      throw new LuaError(`expected '${v}' near '${t.value}'`, t.line);
    }
    return this.tok;
  }
  private name(): string {
    const t = this.peek();
    if (t.kind !== "name") throw new LuaError(`expected name near '${t.value}'`, t.line);
    this.p++;
    return t.value;
  }

  parseChunk(): Stat[] {
    const body = this.block();
    if (this.peek().kind !== "eof") {
      throw new LuaError(`unexpected '${this.peek().value}'`, this.peek().line);
    }
    return body;
  }

  private block(): Stat[] {
    const body: Stat[] = [];
    while (true) {
      const t = this.peek();
      if (t.kind === "eof") break;
      if (t.kind === "keyword" && ["end", "else", "elseif", "until"].includes(t.value)) break;
      const s = this.statement();
      body.push(s);
      if (s.k === "return") break;
    }
    return body;
  }

  private statement(): Stat {
    const t = this.peek();

    if (t.kind === "keyword") {
      switch (t.value) {
        case "break": this.p++; return { k: "break" };
        case "do": {
          this.p++;
          const body = this.block();
          this.expect("end");
          return { k: "do", body };
        }
        case "while": {
          this.p++;
          const cond = this.expr();
          this.expect("do");
          const body = this.block();
          this.expect("end");
          return { k: "while", cond, body };
        }
        case "repeat": {
          this.p++;
          const body = this.block();
          this.expect("until");
          const cond = this.expr();
          return { k: "repeat", body, cond };
        }
        case "if": {
          this.p++;
          const clauses = [];
          let orelse: Stat[] | null = null;
          const cond = this.expr();
          this.expect("then");
          clauses.push({ cond, body: this.block() });
          while (this.is("elseif")) {
            this.p++;
            const c = this.expr();
            this.expect("then");
            clauses.push({ cond: c, body: this.block() });
          }
          if (this.accept("else")) orelse = this.block();
          this.expect("end");
          return { k: "if", clauses, orelse };
        }
        case "for": {
          this.p++;
          const first = this.name();
          if (this.accept("=")) {
            const from = this.expr();
            this.expect(",");
            const to = this.expr();
            const step = this.accept(",") ? this.expr() : null;
            this.expect("do");
            const body = this.block();
            this.expect("end");
            return { k: "numfor", name: first, from, to, step, body };
          }
          const names = [first];
          while (this.accept(",")) names.push(this.name());
          this.expect("in");
          const exprs = this.exprList();
          this.expect("do");
          const body = this.block();
          this.expect("end");
          return { k: "genfor", names, exprs, body };
        }
        case "function": {
          this.p++;
          let target: Expr = { k: "var", name: this.name() };
          let method: string | null = null;
          while (this.is(".") || this.is(":")) {
            if (this.accept(":")) {
              method = this.name();
              target = { k: "index", obj: target, key: { k: "string", v: method } };
              break;
            }
            this.p++;
            const n = this.name();
            target = { k: "index", obj: target, key: { k: "string", v: n } };
          }
          const fn = this.funcBody(method !== null);
          return { k: "funcstat", target, method, fn };
        }
        case "local": {
          this.p++;
          if (this.accept("function")) {
            const n = this.name();
            const fn = this.funcBody(false);
            return { k: "local", names: [n], exprs: [fn] };
          }
          const names = [this.name()];
          while (this.accept(",")) names.push(this.name());
          const exprs = this.accept("=") ? this.exprList() : [];
          return { k: "local", names, exprs };
        }
        case "return": {
          this.p++;
          const t2 = this.peek();
          let exprs: Expr[] = [];
          if (!(t2.kind === "eof" || (t2.kind === "keyword" && ["end", "else", "elseif", "until"].includes(t2.value)) || (t2.kind === "op" && t2.value === ";"))) {
            exprs = this.exprList();
          }
          this.accept(";");
          return { k: "return", exprs };
        }
      }
    }

    // expression statement: assignment or call
    const first = this.suffixedExpr();
    if (this.is("=") || this.is(",")) {
      const targets = [first];
      while (this.accept(",")) targets.push(this.suffixedExpr());
      this.expect("=");
      const exprs = this.exprList();
      for (const tgt of targets) {
        if (tgt.k !== "var" && tgt.k !== "index") {
          throw new LuaError("cannot assign to this expression", this.peek().line);
        }
      }
      return { k: "assign", targets, exprs };
    }
    if (first.k !== "call" && first.k !== "method") {
      throw new LuaError("statement is not a call or assignment", this.peek().line);
    }
    return { k: "callstat", e: first };
  }

  private exprList(): Expr[] {
    const out = [this.expr()];
    while (this.accept(",")) out.push(this.expr());
    return out;
  }

  expr(): Expr { return this.subExpr(0); }

  private subExpr(limit: number): Expr {
    let left: Expr;
    const t = this.peek();
    if ((t.kind === "op" && t.value === "-") || (t.kind === "keyword" && t.value === "not") || (t.kind === "op" && t.value === "#")) {
      this.p++;
      const operand = this.subExpr(UNARY_PREC);
      left = { k: "un", op: t.value, e: operand };
    } else {
      left = this.simpleExpr();
    }

    while (true) {
      const opTok = this.peek();
      const op = (opTok.kind === "op" || opTok.kind === "keyword") ? opTok.value : "";
      const prec = BINPREC[op];
      if (!prec || prec[0] <= limit) break;
      this.p++;
      const right = this.subExpr(prec[1]);
      if (op === "and") left = { k: "and", l: left, r: right };
      else if (op === "or") left = { k: "or", l: left, r: right };
      else left = { k: "bin", op, l: left, r: right };
    }
    return left;
  }

  private simpleExpr(): Expr {
    const t = this.peek();
    if (t.kind === "number") { this.p++; return { k: "number", v: parseNumber(t.value) }; }
    if (t.kind === "string") { this.p++; return { k: "string", v: t.value }; }
    if (t.kind === "keyword") {
      if (t.value === "nil") { this.p++; return { k: "nil" }; }
      if (t.value === "true") { this.p++; return { k: "bool", v: true }; }
      if (t.value === "false") { this.p++; return { k: "bool", v: false }; }
      if (t.value === "function") { this.p++; return this.funcBody(false); }
    }
    if (t.kind === "op" && t.value === "...") { this.p++; return { k: "vararg" }; }
    if (t.kind === "op" && t.value === "{") return this.table();
    return this.suffixedExpr();
  }

  private table(): Expr {
    this.expect("{");
    const items: { key: Expr | null; value: Expr }[] = [];
    while (!this.is("}")) {
      if (this.is("[")) {
        this.p++;
        const key = this.expr();
        this.expect("]");
        this.expect("=");
        items.push({ key, value: this.expr() });
      } else if (this.peek().kind === "name" && this.peek(1).kind === "op" && this.peek(1).value === "=") {
        const key: Expr = { k: "string", v: this.name() };
        this.expect("=");
        items.push({ key, value: this.expr() });
      } else {
        items.push({ key: null, value: this.expr() });
      }
      if (!this.accept(",") && !this.accept(";")) break;
    }
    this.expect("}");
    return { k: "table", items };
  }

  private funcBody(isMethod: boolean): Expr {
    const line = this.peek().line;
    this.expect("(");
    const params = isMethod ? ["self"] : [];
    let vararg = false;
    if (!this.is(")")) {
      while (true) {
        if (this.is("...")) { this.p++; vararg = true; break; }
        params.push(this.name());
        if (!this.accept(",")) break;
      }
    }
    this.expect(")");
    const body = this.block();
    this.expect("end");
    return { k: "func", params, vararg, body, line };
  }

  private suffixedExpr(): Expr {
    let e = this.primary();
    while (true) {
      if (this.accept(".")) {
        e = { k: "index", obj: e, key: { k: "string", v: this.name() } };
      } else if (this.accept("[")) {
        const key = this.expr();
        this.expect("]");
        e = { k: "index", obj: e, key };
      } else if (this.accept(":")) {
        const name = this.name();
        const args = this.callArgs();
        e = { k: "method", obj: e, name, args };
      } else {
        const t = this.peek();
        const startsCall = (t.kind === "op" && (t.value === "(" || t.value === "{")) || t.kind === "string";
        if (!startsCall) break;
        e = { k: "call", fn: e, args: this.callArgs() };
      }
    }
    return e;
  }

  private callArgs(): Expr[] {
    const t = this.peek();
    if (t.kind === "string") { this.p++; return [{ k: "string", v: t.value }]; }
    if (this.is("{")) return [this.table()];
    this.expect("(");
    const args = this.is(")") ? [] : this.exprList();
    this.expect(")");
    return args;
  }

  private primary(): Expr {
    const t = this.peek();
    if (t.kind === "name") { this.p++; return { k: "var", name: t.value }; }
    if (this.is("(")) {
      this.p++;
      const e = this.expr();
      this.expect(")");
      return e;
    }
    throw new LuaError(`unexpected '${t.value}' in expression`, t.line);
  }
}

function parseNumber(raw: string): number {
  if (/^0[xX]/.test(raw)) return parseInt(raw, 16);
  return Number(raw);
}

export function parse(src: string): Stat[] {
  return new Parser(src).parseChunk();
}
