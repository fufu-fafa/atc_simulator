// Turns the simulation's TypeScript into Luau for the Roblox version. It uses the types TypeScript has worked out, since Luau
// differs from JavaScript in ways that depend on them: 0 and '' are true, arrays start at 1, and a method is not a property.
// It knows the part of the language that packages/sim uses, and stops with a message at anything else.
import { API, SymbolFlags as S, TypeFlags as T } from 'typescript/sync';
import { SyntaxKind as K } from 'typescript/ast';

const KEYWORDS = new Set('and break do else elseif end false for function if in local nil not or repeat return then true until while'.split(' '));
/** Names the output uses itself, so that a variable may not have them. */
const TAKEN = new Set([...KEYWORDS, 'math', 'maths', 'table', 'string', 'bit32', 'rt', 'self', 'continue', 'typeof', 'require', 'script', 'ipairs', 'setmetatable', 'tostring']);
/** How tightly Luau's operators bind. */
const P = { or: 1, and: 2, cmp: 3, cat: 4, add: 5, mul: 6, un: 7, pow: 8, atom: 9 };
const name = n => TAKEN.has(n) ? `${n}_` : n;
const dot = n => KEYWORDS.has(n) ? `["${n}"]` : `.${n}`;
const quote = s => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;
/** Can it be written down twice without doing something twice? */
const simple = s => /^[A-Za-z_]\w*(\.[A-Za-z_]\w*|\[(\d+|"[^"]*"|[A-Za-z_][\w.]*( [+-] \d+)?)\])*$/.test(s);
const list = v => v ? Array.from(v) : [];
const ARRAY = new Set('push pop shift unshift splice slice concat indexOf includes find findIndex filter map some every reduce forEach flatMap flat join reverse sort at keys entries fill'.split(' '));
/** Properties that may hold null and are still asked for with `in`, so null has to stay visible: it becomes false. */
const NULL_KEYS = new Set(['hold']);

export function openProject(root) {
  const api = new API({ cwd: root }), snapshot = api.createSnapshot({ openProjects: [`${root}/tsconfig.json`] }), [project] = snapshot.getProjects();
  return { program: project.program, checker: project.checker, close: () => api.close() };
}

const infos = new Map();
class Converter {
  constructor(sf, checker, modules, natives) { this.sf = sf; this.text = sf.text; this.checker = checker; this.modules = modules; this.natives = natives; this.out = []; this.depth = 0; this.regexes = []; this.count = 0; this.types = new Map(); this.symbols = new Map(); this.hoisted = [new Set()]; this.labels = []; this.loops = []; this.base = null; }
  fail(n, why) { const line = this.text.slice(0, n.pos).split('\n').length; throw new Error(`${this.sf.fileName}:${line}: ${why}: ${this.text.slice(n.pos, n.end).trim().slice(0, 160)}`); }

  // Types.
  type(n) { let t = this.types.get(n); if (!t) this.types.set(n, t = this.checker.getTypeAtLocation(n)); return t; }
  symbol(n) { if (!this.symbols.has(n)) this.symbols.set(n, this.checker.getSymbolAtLocation(n)); return this.symbols.get(n); }
  info(t) {
    let i = infos.get(t.id); if (i) return i; i = { nul: false, bool: false, num: false, str: false, arr: false, map: false, set: false, re: false, fn: false, obj: false, any: false }; infos.set(t.id, i); const f = t.flags;
    if (f & T.Union) { for (const u of t.getTypes()) { const v = this.info(u); for (const k in v) if (v[k]) i[k] = true; } }
    else if (f & (T.Undefined | T.Null | T.Void)) i.nul = true; else if (f & (T.Boolean | T.BooleanLiteral)) i.bool = true; else if (f & (T.Number | T.NumberLiteral)) i.num = true;
    else if (f & (T.String | T.StringLiteral | T.TemplateLiteral | T.StringMapping)) i.str = true; else if (f & T.Never) { /* nothing */ } else if (f & T.Intersection) i.obj = true;
    else if (f & T.Object) {
      const kind = this.checker.isArrayType(t) || this.checker.isTupleType(t) ? 'Array' : t.getSymbol()?.name;
      if (/^(Readonly)?Array$|^(Float64|Int16)Array$|^RegExp(Exec|Match)Array$|Iterator$|^IterableIterator$/.test(kind)) i.arr = true; else if (/^(Readonly)?Map$/.test(kind)) i.map = true; else if (/^((Readonly)?Set|WeakSet)$/.test(kind)) i.set = true; else if (kind === 'RegExp') i.re = true;
      else i[t.getCallSignatures().length ? 'fn' : 'obj'] = true;
    } else i.any = true;
    return i;
  }
  of(n) { return this.info(this.type(n)); }
  /** Do the elements of this array include null? Then the output holds false in its place, since nil would end the array. */
  holes(t) { const parts = t.flags & T.Union ? t.getTypes() : [t]; return parts.some(p => { if (!this.info(p).arr) return false; const e = p.getNumberIndexType?.(); if (!e) return false; const i = this.info(e); return i.nul && !i.bool && !i.any; }); }
  isGetter(n) { const s = this.symbol(n); return !!s && !!(s.flags & S.GetAccessor); }
  isMethod(n) { const s = this.symbol(n); return !!s && !!(s.flags & S.Method); }

  // Output.
  line(s) { this.out.push(s ? '\t'.repeat(this.depth) + s : ''); }
  temp(p = 'v') { return `_${p}${++this.count}`; }
  /** Runs something that writes lines, and gives those back instead. */
  capture(run, depth = this.depth) { const was = [this.out, this.depth]; this.out = []; this.depth = depth; run(); const got = this.out; [this.out, this.depth] = was; return got; }
  start(n) { let i = n.pos; for (;;) { const c = this.text[i]; if (/\s/.test(c)) i++; else if (this.text.startsWith('//', i)) i = this.text.indexOf('\n', i); else if (this.text.startsWith('/*', i)) i = this.text.indexOf('*/', i) + 2; else return i; } }
  comments(n) {
    let lead = this.text.slice(n.pos, this.start(n)); const behind = /^[ \t]*\/\/([^\n]*)/.exec(lead); if (behind && n.pos && this.out.length) { this.out[this.out.length - 1] += ` -- ${behind[1].trim()}`; lead = lead.slice(behind[0].length); }
    for (const m of lead.matchAll(/\/\/([^\n]*)|\/\*\*?([\s\S]*?)\*\//g)) for (const l of (m[1] ?? m[2]).split('\n')) { const s = l.replace(/^\s*\*?\s?/, '').trimEnd(); if (s) this.line(`-- ${s.trim()}`); }
  }

  // Expressions. ex() gives the text and how tightly it binds; expr() adds brackets where the place needs them.
  expr(n, min = 0) { const [s, p] = this.ex(n); return p < min ? `(${s})` : s; }
  /** For something that is called or indexed. */
  prefix(n) { const [s, p] = this.ex(n); return p < P.atom || /^["{]|^function\b/.test(s) ? `(${s})` : s; }
  /** The same without turning a false that stands for null back into nil, where that makes no difference. */
  raw(n, min = 0) { const s = this.strip(n); if (s.kind === K.ElementAccessExpression && !this.chained(s)) { const [t, p] = this.element(s); return p < min ? `(${t})` : t; } return this.expr(n, min); }
  strip(n) { while ([K.ParenthesizedExpression, K.AsExpression, K.NonNullExpression].includes(n.kind)) n = n.expression; return n; }
  isNull(n) { n = this.strip(n); return n.kind === K.NullKeyword || n.kind === K.Identifier && n.text === 'undefined'; }
  chained(n) { for (let v = n; v && [K.PropertyAccessExpression, K.ElementAccessExpression, K.CallExpression, K.NonNullExpression].includes(v.kind); v = v.expression) if (v.questionDotToken) return true; return false; }

  /** As a condition: 0, '' and null count as false. */
  cond(n, min = 0) { const [s, p] = this.cnd(n); return p < min ? `(${s})` : s; }
  cnd(n) {
    if (n.kind === K.ParenthesizedExpression) return this.cnd(n.expression);
    if (n.kind === K.PrefixUnaryExpression && n.operator === K.ExclamationToken) return [`not ${this.cond(n.operand, P.un)}`, P.un];
    if (n.kind === K.ConditionalExpression) return [`if ${this.cond(n.condition)} then ${this.cond(n.whenTrue)} else ${this.cond(n.whenFalse)}`, 0];
    if (n.kind === K.BinaryExpression) {
      const op = n.operatorToken.kind; if (op === K.AmpersandAmpersandToken) return [`${this.cond(n.left, P.and)} and ${this.cond(n.right, P.and)}`, P.and]; if (op === K.BarBarToken) return [`${this.cond(n.left, P.or)} or ${this.cond(n.right, P.or)}`, P.or];
      const test = this.nullTest(n, true); if (test) return test;
    }
    return this.truth(n);
  }
  truth(n) {
    const i = this.of(n); if (!i.num && !i.str && !i.any) { const s = this.raw(n); return [s, this.strip(n).kind === K.ElementAccessExpression ? P.atom : this.ex(n)[1]]; }
    // A number or text that was read from a list or an object may be missing, whatever its type says, and nil is not 0.
    const s = this.raw(n, P.cat), zero = i.num && !i.str ? '0' : i.str && !i.num ? '""' : null;
    if (zero && this.sure(this.strip(n))) return [`${s} ~= ${zero}`, P.cmp]; if (zero && !i.any && simple(s)) return [`${s} and ${s} ~= ${zero}`, P.and]; return [`rt.truthy(${this.raw(n)})`, P.atom];
  }
  /** Something worked out here, which is always there: a length, a sum, a text. */
  sure(n) {
    if (n.kind === K.PropertyAccessExpression) return !this.chained(n) && ['length', 'size'].includes(n.name.text); if (n.kind === K.BinaryExpression) return [K.PlusToken, K.MinusToken, K.AsteriskToken, K.SlashToken, K.PercentToken, K.AmpersandToken].includes(n.operatorToken.kind);
    return [K.NumericLiteral, K.StringLiteral, K.TemplateExpression].includes(n.kind);
  }
  /** x === null and the like. For anything but a boolean, nil and false both mean null. */
  nullTest(n, asCondition) {
    const op = n.operatorToken.kind, is = op === K.EqualsEqualsEqualsToken || op === K.EqualsEqualsToken, not = op === K.ExclamationEqualsEqualsToken || op === K.ExclamationEqualsToken; if (!is && !not) return null;
    const x = this.isNull(n.right) ? n.left : this.isNull(n.left) ? n.right : null; if (!x) return null; const i = this.of(x), t = this.type(x), parts = t.flags & T.Union ? t.getTypes() : [t];
    // Not looked up yet (undefined) and known to be none (null) are different things: a map keeps null as false.
    const both = this.strip(x === n.left ? n.right : n.left).kind === K.Identifier && parts.some(v => v.flags & T.Null) && parts.some(v => v.flags & T.Undefined);
    if (i.bool || i.any || both) return [`${this.raw(x, P.cat)} ${is ? '==' : '~='} nil`, P.cmp]; if (is) return [`not ${this.raw(x, P.un)}`, P.un]; return asCondition ? [this.raw(x), this.ex(x)[1]] : [`not not ${this.raw(x, P.un)}`, P.un];
  }

  ex(n) {
    switch (n.kind) {
      case K.NumericLiteral: return [n.text.replace(/_/g, ''), P.atom];
      case K.StringLiteral: case K.NoSubstitutionTemplateLiteral: return [quote(n.text), P.atom];
      case K.TrueKeyword: return ['true', P.atom]; case K.FalseKeyword: return ['false', P.atom]; case K.NullKeyword: return ['nil', P.atom]; case K.ThisKeyword: return ['self', P.atom];
      case K.Identifier: return n.text === 'undefined' ? ['nil', P.atom] : n.text === 'Infinity' ? ['math.huge', P.atom] : n.text === 'Boolean' ? ['rt.truthy', P.atom] : [name(n.text), P.atom];
      case K.ParenthesizedExpression: case K.AsExpression: case K.NonNullExpression: case K.SatisfiesExpression: return this.ex(n.expression);
      case K.TemplateExpression: return this.template(n);
      case K.PrefixUnaryExpression: return this.unary(n);
      case K.PostfixUnaryExpression: { const x = this.expr(n.operand), v = this.temp('n'); return [`(function() local ${v} = ${x}; ${x} = ${v} ${n.operator === K.PlusPlusToken ? '+' : '-'} 1; return ${v} end)()`, P.atom]; }
      case K.BinaryExpression: return this.binary(n);
      case K.ConditionalExpression: return [`if ${this.cond(n.condition)} then ${this.expr(n.whenTrue)} else ${this.expr(n.whenFalse)}`, 0];
      case K.PropertyAccessExpression: if (this.chained(n)) return this.chain(n); return this.property(n, () => this.prefix(n.expression));
      case K.ElementAccessExpression: { if (this.chained(n)) return this.chain(n); const e = this.element(n); return this.holes(this.type(n.expression)) ? [`${e[0]} or nil`, P.or] : e; }
      case K.CallExpression: if (this.chained(n)) return this.chain(n); return this.call(n);
      case K.NewExpression: return this.create(n);
      case K.ArrayLiteralExpression: return [this.array(n), P.atom];
      case K.ObjectLiteralExpression: return [this.object(n), P.atom];
      case K.ArrowFunction: case K.FunctionExpression: return [this.fn(n), P.atom];
      case K.RegularExpressionLiteral: { const m = /^\/(.*)\/([a-z]*)$/s.exec(n.text), made = `rt.re(${quote(m[1])}, ${quote(m[2])})`; let k = this.regexes.indexOf(made); if (k < 0) k = this.regexes.push(made) - 1; return [`RE${k + 1}`, P.atom]; }
      case K.TypeOfExpression: return [`typeof(${this.expr(n.expression)})`, P.atom];
      default: this.fail(n, `cannot convert ${K[n.kind]}`);
    }
  }
  unary(n) {
    if (n.operator === K.ExclamationToken) return this.cnd(n); if (n.operator === K.MinusToken) return [`-${this.expr(n.operand, P.pow)}`, P.un]; if (n.operator === K.PlusToken) return [`rt.num(${this.expr(n.operand)})`, P.atom];
    const x = this.expr(n.operand); return [`(function() ${x} ${n.operator === K.PlusPlusToken ? '+=' : '-='} 1; return ${x} end)()`, P.atom];
  }
  /** As part of a text. */
  words(n) { const i = this.of(n); if (i.arr) return `rt.join(${this.expr(n)}, ",")`; if ((i.str || i.num) && !i.nul && !i.bool && !i.obj && !i.any) return this.expr(n, P.add); return `tostring(${this.expr(n)})`; }
  template(n) { const parts = []; if (n.head.text) parts.push(quote(n.head.text)); for (const s of list(n.templateSpans)) { parts.push(this.words(s.expression)); if (s.literal.text) parts.push(quote(s.literal.text)); } if (parts.length === 1) return [`tostring(${parts[0]})`, P.atom]; return [parts.join(' .. '), P.cat]; }

  binary(n) {
    const op = n.operatorToken.kind, { left: l, right: r } = n;
    const of = (s, p, tight = p) => [`${this.expr(l, p)} ${s} ${this.expr(r, tight)}`, p];
    switch (op) {
      case K.EqualsEqualsEqualsToken: case K.EqualsEqualsToken: case K.ExclamationEqualsEqualsToken: case K.ExclamationEqualsToken: { const t = this.nullTest(n, false); if (t) return t; return of(op === K.EqualsEqualsEqualsToken || op === K.EqualsEqualsToken ? '==' : '~=', P.cmp, P.cat); }
      case K.LessThanToken: case K.GreaterThanToken: case K.LessThanEqualsToken: case K.GreaterThanEqualsToken: {
        // Compared with something that is not there: false in JavaScript, an error in Luau.
        const sign = { [K.LessThanToken]: '<', [K.GreaterThanToken]: '>', [K.LessThanEqualsToken]: '<=', [K.GreaterThanEqualsToken]: '>=' }[op]; if (this.of(l).nul || this.of(r).nul) { const more = sign[0] === '>'; return [`rt.${sign.length > 1 ? 'atMost' : 'below'}(${this.expr(more ? r : l)}, ${this.expr(more ? l : r)})`, P.atom]; } return of(sign, P.cmp, P.cat);
      }
      case K.PlusToken: if (this.of(l).str || this.of(r).str) return [`${this.words(l)} .. ${this.words(r)}`, P.cat]; return of('+', P.add, P.mul);
      case K.MinusToken: return of('-', P.add, P.mul); case K.AsteriskToken: return of('*', P.mul, P.un); case K.SlashToken: return of('/', P.mul, P.un);
      case K.AsteriskAsteriskToken: return r.kind === K.NumericLiteral && r.text === '2' ? [`${this.expr(l, P.atom)} ^ 2`, P.pow] : [`${this.maths()}.pow(${this.expr(l)}, ${this.expr(r)})`, P.atom]; case K.PercentToken: return [`math.fmod(${this.expr(l)}, ${this.expr(r)})`, P.atom];
      case K.AmpersandToken: return [`bit32.band(${this.expr(l)}, ${this.expr(r)})`, P.atom]; case K.BarToken: return [`bit32.bor(${this.expr(l)}, ${this.expr(r)})`, P.atom]; case K.CaretToken: return [`bit32.bxor(${this.expr(l)}, ${this.expr(r)})`, P.atom];
      case K.GreaterThanGreaterThanToken: case K.GreaterThanGreaterThanGreaterThanToken: return [`bit32.rshift(${this.expr(l)}, ${this.expr(r)})`, P.atom]; case K.LessThanLessThanToken: return [`bit32.lshift(${this.expr(l)}, ${this.expr(r)})`, P.atom];
      case K.InKeyword: return [l.kind === K.StringLiteral ? `${this.prefix(r)}${dot(l.text)} ~= nil` : `${this.prefix(r)}[${this.expr(l)}] ~= nil`, P.cmp];
      case K.InstanceOfKeyword: return [`rt.instanceof(${this.expr(l)}, ${this.expr(r)})`, P.atom];
      case K.AmpersandAmpersandToken: {
        if (this.onlyBool(n)) return [`${this.cond(l, P.and)} and ${this.expr(r, P.and)}`, P.and]; const i = this.of(l); if (!i.num && !i.str && !i.any) return [`${this.cond(l, P.and)} and ${this.expr(r, P.and)}`, P.and];
        return [`if ${this.cond(l)} then ${this.expr(r)} else nil`, 0];
      }
      case K.BarBarToken: {
        if (this.onlyBool(n)) return [`${this.expr(l, P.or)} or ${this.expr(r, P.or)}`, P.or]; const i = this.of(l), a = this.raw(l, P.or); if (!i.num && !i.str && !i.any) return [`${a} or ${this.expr(r, P.or)}`, P.or];
        const b = this.expr(r); if (simple(a)) return [`if ${this.cond(l)} then ${a} else ${b}`, 0]; if (simple(b) || /^-?[\d.]+$|^"[^"]*"$/.test(b) || this.sum(r)) return [`rt.either(${this.raw(l)}, ${b})`, P.atom]; const v = this.temp(); return [`(function() local ${v} = ${this.raw(l)}; return if rt.truthy(${v}) then ${v} else ${b} end)()`, P.atom];
      }
      case K.QuestionQuestionToken: { const i = this.of(l), a = this.raw(l, P.or); if (!i.bool && !i.any) return [`${a} or ${this.expr(r, P.or)}`, P.or]; if (simple(a)) return [`if ${a} ~= nil then ${a} else ${this.expr(r)}`, 0]; const v = this.temp(); return [`(function() local ${v} = ${this.raw(l)}; return if ${v} ~= nil then ${v} else ${this.expr(r)} end)()`, P.atom]; }
      case K.CommaToken: return [`(function() ${this.inline(l)}; return ${this.expr(r)} end)()`, P.atom];
      default: if (n.operatorToken.kind >= K.FirstAssignment && n.operatorToken.kind <= K.LastAssignment) return [`(function() ${this.inline(n)}; return ${this.expr(l)} end)()`, P.atom];
        this.fail(n, `cannot convert ${K[op]}`);
    }
  }
  /** Only adds up numbers that are at hand. */
  sum(n) { n = this.strip(n); return n.kind === K.NumericLiteral || n.kind === K.Identifier || n.kind === K.PropertyAccessExpression && !this.chained(n) && !this.isGetter(n.name) && this.sum(n.expression) || n.kind === K.ElementAccessExpression && !this.chained(n) && this.sum(n.expression) && this.sum(n.argumentExpression) || n.kind === K.BinaryExpression && [K.PlusToken, K.MinusToken, K.AsteriskToken, K.SlashToken].includes(n.operatorToken.kind) && this.of(n).num && this.sum(n.left) && this.sum(n.right); }
  onlyBool(n) { const i = this.of(n); return i.bool && !i.nul && !i.num && !i.str && !i.obj && !i.arr && !i.map && !i.set && !i.any; }
  /** A statement in the middle of a line. */
  inline(n) { return this.capture(() => this.effect(n), 0).join('; ').replace(/;? *\n */g, ' '); }

  /** A property of something whose text is given. */
  property(n, object) {
    const key = n.name.text, from = n.expression;
    if (from.kind === K.Identifier && from.text === 'Math' && key === 'PI') return ['math.pi', P.atom];
    if (from.kind === K.SuperKeyword) this.fail(n, 'super without a call');
    const i = this.info(this.nonNull(from)); if (key === 'length' && (i.arr || i.str) && !i.obj) return [`#${object()}`, P.un];
    if (this.isGetter(n.name)) return [`${object()}:get_${key}()`, P.atom];
    return [`${object()}${dot(key)}`, P.atom];
  }
  nonNull(n) { const t = this.type(n); return this.info(t).nul ? this.checker.getNonNullableType(t) : t; }
  /**
   * The place in a list, which starts at 1 here. An index may be missing where it is the first or the last of a list that can be empty, or where
   * TypeScript was only told that it is there (`x!`). It is then made place 0, where there is never anything, as JavaScript finds nothing at `undefined`.
   */
  index(n) {
    let told = n; while (told.kind === K.ParenthesizedExpression) told = told.expression;
    const s = this.strip(n), end = s.kind === K.ElementAccessExpression && (s.argumentExpression.kind === K.NumericLiteral || /\.length - \d+$/.test(s.argumentExpression.getText()));
    if (end || told.kind === K.NonNullExpression && this.info(this.type(told.expression)).nul) return `(${this.expr(n, P.or)} or -1) + 1`;
    if (s.kind === K.NumericLiteral) return String(Number(s.text) + 1);
    const e = this.expr(n, P.add), m = /^(.*) - 1$/.exec(e); if (m && this.strip(n).kind === K.BinaryExpression && !/^.* [+-] [^()]*$/.test(m[1])) return m[1]; return `${e} + 1`;
  }
  element(n, object = () => this.prefix(n.expression)) {
    const i = this.info(this.nonNull(n.expression)), at = n.argumentExpression; if (i.arr) return [`${object()}[${this.index(at)}]`, P.atom];
    if (i.str) { const k = this.index(at); return [`string.sub(${object()}, ${k}, ${k})`, P.atom]; } return [`${object()}[${this.expr(at)}]`, P.atom];
  }
  /** a?.b.c(d)?.e: every question mark guards all that follows. */
  chain(n) {
    const links = []; let v = n; while (this.chained(v)) { if (v.kind !== K.NonNullExpression) links.unshift(v); v = v.expression; }
    const go = (s, k, checked = false) => {
      const guards = []; for (; k < links.length; k++, checked = false) {
        const l = links[k], call = l.kind === K.CallExpression, asks = l.questionDotToken && !checked;
        // A method and its call belong together.
        if (!call && links[k + 1]?.kind === K.CallExpression && this.strip(links[k + 1].expression) === l) { const c = links[k + 1]; if (asks) { if (!simple(s)) { const t = this.temp('o'); return [...guards, `rt.opt(${s}, function(${t}) return ${wrap(go(t, k, true))} end)`]; } if (!guards.includes(s)) guards.push(s); } s = this.method(c, l, s)[0]; k++; continue; }
        if (asks) { if (!simple(s)) { const t = this.temp('o'); return [...guards, `rt.opt(${s}, function(${t}) return ${wrap(go(t, k, true))} end)`]; } if (!guards.includes(s)) guards.push(s); }
        if (call) s = `${s}(${this.args(l)})`; else if (l.kind === K.PropertyAccessExpression) { const [t, p] = this.property(l, () => s); s = p < P.atom ? `(${t})` : t; } else s = this.element(l, () => s)[0];
      } return [...guards, s];
    }, wrap = parts => parts.join(' and ');
    const parts = go(this.prefix(v), 0); return [wrap(parts), parts.length > 1 ? P.and : P.atom];
  }

  // Calls.
  args(n) { const a = list(n.arguments), k = a.findIndex(v => v.kind === K.SpreadElement); if (k < 0) return a.map(v => this.expr(v)).join(', '); if (k === a.length - 1) return [...a.slice(0, k).map(v => this.expr(v)), `table.unpack(${this.expr(a[k].expression)})`].join(', '); return `table.unpack(${this.joined(a)})`; }
  /** Several values and spread lists as one array. */
  joined(parts, holes = false) {
    const out = []; let some = []; const flush = () => { if (some.length) out.push(`{ ${some.join(', ')} }`); some = []; };
    for (const v of parts) if (v.kind === K.SpreadElement) { flush(); out.push(this.items(v.expression)); } else some.push(holes ? `${this.raw(v, P.or)} or false` : this.expr(v)); flush(); return out.length === 1 ? parts.length === 1 && parts[0].kind === K.SpreadElement && !this.fresh(parts[0].expression) ? `rt.copy(${out[0]})` : out[0] : `rt.concat(${out.join(', ')})`;
  }
  /** Is this list made here, so that nobody else has it? */
  fresh(n) { const i = this.info(this.nonNull(n)), s = this.strip(n); return i.set || i.map || s.kind === K.CallExpression && s.expression.kind === K.PropertyAccessExpression && ['map', 'filter', 'flatMap', 'slice', 'keys', 'values', 'entries'].includes(s.expression.name.text); }
  /** Anything that can be looped over, as an array. */
  items(n) { const i = this.info(this.nonNull(n)), s = this.expr(n); if (i.set) return `${this.prefix(n)}:values()`; if (i.map) return `${this.prefix(n)}:entries()`; return s; }
  call(n) {
    const f = this.strip(n.expression);
    if (f.kind === K.SuperKeyword) return [`${this.base}.constructor(self${n.arguments.length ? ', ' : ''}${this.args(n)})`, P.atom];
    if (f.kind === K.PropertyAccessExpression) return this.method(n, f, null);
    if (f.kind === K.Identifier) { if (f.text === 'String') return [`tostring(${this.args(n)})`, P.atom]; if (f.text === 'Number') return [`rt.num(${this.args(n)})`, P.atom]; }
    return [`${this.prefix(f)}(${this.args(n)})`, P.atom];
  }
  /** object: the text of what the method is called on, where that has been worked out already. */
  method(n, f, object) {
    const key = f.name.text, on = f.expression, a = list(n.arguments), arg = i => this.expr(a[i]);
    if (on.kind === K.SuperKeyword) return [`${this.base}.${key}(self${a.length ? ', ' : ''}${this.args(n)})`, P.atom];
    if (!object && on.kind === K.Identifier) {
      if (on.text === 'Math') return this.math(key, n, a);
      if (on.text === 'Object') { if (key === 'create') return [`setmetatable({}, ${this.expr(a[0].expression)})`, P.atom]; return [`rt.${key}(${this.args(n)})`, P.atom]; }
      if (on.text === 'Array' || on.text === 'Float64Array') { if (key === 'isArray') return [`rt.isArray(${arg(0)})`, P.atom]; return [`rt.from(${this.args(n)})`, P.atom]; }
      if (on.text === 'Number') { if (key === 'isInteger') return [`${this.expr(a[0], P.mul)} % 1 == 0`, P.cmp]; return [`rt.${key}(${this.args(n)})`, P.atom]; }
      if (on.text === 'JSON' && key === 'stringify' && a.length === 1) return [`rt.json(${arg(0)})`, P.atom];
      if (/^(JSON|console|window|document|performance|localStorage|Date|Symbol|Promise|Reflect|Intl|globalThis)$/.test(on.text)) this.fail(n, `there is no ${on.text}.${key} in Luau`);
    }
    const i = this.info(this.nonNull(on)), o = object ?? (() => this.prefix(on))(), plain = object ?? this.expr(on);
    if (i.arr) {
      if (!ARRAY.has(key)) this.fail(n, `no array method ${key}`);
      if (key === 'includes' && on.kind === K.ArrayLiteralExpression && simple(arg(0)) && list(on.elements).every(e => e.kind === K.StringLiteral)) return [list(on.elements).map(e => `${arg(0)} == ${quote(e.text)}`).join(' or '), P.or]; if (key === 'pop') return [`table.remove(${plain})`, P.atom]; if (key === 'at' && a[0].kind === K.PrefixUnaryExpression && a[0].operand.text === '1' && simple(o)) return [`${o}[#${o}]`, P.atom];
      if (key === 'fill' && on.kind === K.NewExpression) return [`table.create(${this.expr(on.arguments[0])}, ${this.isNull(a[0]) ? 'false' : arg(0)})`, P.atom];
      const nulls = this.holes(this.type(on)); if (key === 'push') { if (a.length === 1 && a[0].kind === K.SpreadElement) return [`rt.pushAll(${plain}, ${this.items(a[0].expression)})`, P.atom]; return [`rt.push(${plain}, ${a.map(v => nulls ? `${this.raw(v, P.or)} or false` : this.expr(v)).join(', ')})`, P.atom]; }
      if ((key === 'map' || key === 'flatMap') && this.holes(this.type(n))) return [`rt.${key}Null(${plain}, ${this.args(n)})`, P.atom];
      if (key === 'find' && nulls) return [`rt.find(${plain}, ${this.args(n)}) or nil`, P.or]; return [`rt.${key}(${plain}${a.length ? ', ' : ''}${this.args(n)})`, P.atom];
    }
    if (i.str && !i.obj) { if (key === 'toUpperCase') return [`string.upper(${plain})`, P.atom]; if (key === 'toLowerCase') return [`string.lower(${plain})`, P.atom]; return [`rt.str.${key}(${plain}${a.length ? ', ' : ''}${this.args(n)})`, P.atom]; }
    if (i.num) return [`rt.${key}(${plain}${key === 'toFixed' ? `, ${arg(0)}` : ''})`, P.atom];
    if (i.map || i.set || i.re || this.isMethod(f.name)) return [`${o}:${key}(${this.args(n)})`, P.atom];
    return [`${o}${dot(key)}(${this.args(n)})`, P.atom];
  }
  /** Sine and the like come from a library of the system in Luau, and their last digit depends on it. Those in maths.luau are the same everywhere. */
  maths() { this.usesMaths = true; return 'maths'; }
  math(key, n, a) {
    if (/^(sin|cos|tan|asin|acos|atan2|exp|log)$/.test(key)) return [`${this.maths()}.${key}(${this.args(n)})`, P.atom]; if (/^(atan|sinh|cosh|tanh|cbrt|pow|log2|log10|expm1|log1p)$/.test(key)) this.fail(n, `there is no Math.${key} in maths.luau yet`);
    if ((key === 'max' || key === 'min') && a.some(v => v.kind === K.SpreadElement)) return [`rt.${key}(${this.joined(a)})`, P.atom];
    if (key === 'round') return [`math.floor(${this.expr(a[0], P.add)} + 0.5)`, P.atom]; if (key === 'hypot' || key === 'imul') return [`rt.${key}(${this.args(n)})`, P.atom]; return [`math.${key}(${this.args(n)})`, P.atom];
  }
  create(n) {
    const c = n.expression.text, a = list(n.arguments);
    if (c === 'Map' || c === 'Set' || c === 'WeakSet') return [`rt.${c === 'WeakSet' ? 'Set' : c}.new(${a.length ? this.items(a[0]) : ''})`, P.atom]; if (c === 'RegExp') return [`rt.re(${this.args(n)}, "")`, P.atom]; if (/^(Float64|Int16)Array$|^Array$/.test(c)) return [`table.create(${this.args(n)}, 0)`, P.atom];
    return [`${name(c)}.new(${this.args(n)})`, P.atom];
  }
  array(n) { const e = list(n.elements); if (!e.length) return '{}'; const holes = this.holes(this.type(n)) || e.some(v => v.kind !== K.SpreadElement && this.nullable(v)); return this.joined(e, holes); }
  nullable(v) { const i = this.of(v); return i.nul && !i.bool && !i.any; }
  object(n) {
    const parts = []; let some = [], drops = []; const flush = () => { if (drops.length) parts.push(`rt.drop(${drops.map(quote).join(', ')})`); if (some.length) parts.push(`{ ${some.join(', ')} }`); some = []; drops = []; }, spread = list(n.properties).some(p => p.kind === K.SpreadAssignment);
    for (const p of list(n.properties)) {
      if (p.kind === K.SpreadAssignment) { flush(); parts.push(`${this.raw(p.expression, P.or)}${this.of(p.expression).nul || this.of(p.expression).bool ? ' or false' : ''}`); continue; }
      if (p.kind !== K.PropertyAssignment && p.kind !== K.ShorthandPropertyAssignment) this.fail(p, 'cannot convert this kind of property');
      const computed = p.name.kind === K.ComputedPropertyName, key = computed ? null : p.name.text, value = p.kind === K.ShorthandPropertyAssignment ? p.name : p.initializer, may = this.of(value).nul;
      if (spread && may) drops.push(key); let v = this.expr(value); if (NULL_KEYS.has(key) && may) v = `${this.raw(value, P.or)} or false`;
      some.push(computed ? `[${this.expr(p.name.expression)}] = ${v}` : /^[A-Za-z_]\w*$/.test(key) && !KEYWORDS.has(key) ? `${key} = ${v}` : `[${quote(key)}] = ${v}`);
    }
    flush(); if (!parts.length) return '{}'; return spread ? `rt.spread(${parts.join(', ')})` : parts[0];
  }

  // Functions.
  /** The parameters, and the lines that take them apart and fill in what was left out. */
  params(n) {
    const names = [], first = []; for (const p of list(n.parameters)) {
      if (p.name.kind === K.Identifier) { const v = name(p.name.text); if (p.dotDotDotToken) { names.push('...'); first.push(`local ${v} = { ... }`); continue; } names.push(v); if (p.initializer) first.push(`if ${v} == nil then ${v} = ${this.expr(p.initializer)} end`); }
      else { const v = this.temp('p'); names.push(v); first.push(...this.capture(() => this.unpack(p.name, v, this.type(p)), 0)); }
    } return { names, first };
  }
  fn(n, self = false) {
    const { names, first } = this.params(n); if (self) names.unshift('self'); const loops = this.loops; this.loops = [];
    const lines = this.capture(() => { this.depth++; for (const l of first) this.line(l); if (n.body.kind === K.Block) this.block(n.body); else if (this.isEffect(n.body)) { this.effect(n.body); } else this.line(`return ${this.expr(n.body)}`); this.depth--; });
    this.loops = loops; if (lines.length === 1 && lines[0].length < 160 && !lines[0].includes('--')) return `function(${names.join(', ')}) ${lines[0].trim()} end`; return `function(${names.join(', ')})\n${lines.join('\n')}\n${'\t'.repeat(this.depth)}end`;
  }
  /** Does this only do something, with no value anyone could want? */
  isEffect(n) { const i = this.of(n); return i.nul && !i.bool && !i.num && !i.str && !i.obj && !i.arr && !i.map && !i.set && !i.any && !i.fn && n.kind !== K.NullKeyword && !(n.kind === K.Identifier); }

  // Statements.
  block(n) { this.statements(list(n.statements)); }
  statements(all) {
    // A function may be used above the place where it is written: such names are declared first.
    const mine = new Set(), names = all.map(s => this.declared(s)); all.forEach((s, i) => { if (names[i].some(v => all.slice(0, i).some(e => this.mentions(e, v))) || s.kind === K.VariableStatement && this.lateIn(s)) for (const v of names[i]) mine.add(v); }); this.hoisted.push(mine);
    if (mine.size) this.line(`local ${[...mine].map(name).join(', ')}`);
    for (const s of all) { this.statement(s); if ([K.ReturnStatement, K.BreakStatement, K.ContinueStatement].includes(s.kind)) break; } this.hoisted.pop();
  }
  declared(s) { if (s.kind === K.FunctionDeclaration || s.kind === K.ClassDeclaration) return [s.name.text]; if (s.kind !== K.VariableStatement) return []; const out = [], add = b => { if (b.kind === K.Identifier) out.push(b.text); else for (const e of list(b.elements)) if (e.name) add(e.name); }; for (const d of list(s.declarationList.declarations)) add(d.name); return out; }
  mentions(n, text) { let hit = false; const go = v => { if (hit) return; if (v.kind === K.Identifier && v.text === text && !(v.parent?.kind === K.PropertyAccessExpression && v.parent.name === v) && !(v.parent?.kind === K.PropertyAssignment && v.parent.name === v)) hit = true; else if (v.kind !== K.TypeReference && v.kind !== K.InterfaceDeclaration && v.kind !== K.TypeAliasDeclaration) v.forEachChild(go); }; go(n); return hit; }
  /** Does one name in this declaration use another that comes later in it, or an object itself, in one of its functions? */
  lateIn(s) { const d = list(s.declarationList.declarations); return d.some((v, i) => v.initializer && d.slice(v.initializer.kind === K.ObjectLiteralExpression ? i : i + 1).some(w => w.name.kind === K.Identifier && this.mentions(v.initializer, w.name.text))); }
  local(v) { return this.hoisted[this.hoisted.length - 1].has(v) ? '' : 'local '; }

  statement(n) {
    switch (n.kind) {
      case K.InterfaceDeclaration: case K.TypeAliasDeclaration: case K.EmptyStatement: case K.ImportDeclaration: case K.ExportDeclaration: return;
      case K.VariableStatement: this.comments(n); this.variables(n.declarationList); return;
      case K.FunctionDeclaration: { this.comments(n); const v = n.name.text; if (!n.body) return; const f = this.fn(n); this.line(`${this.local(v)}function ${name(v)}${f.slice('function'.length)}`); return; }
      case K.ClassDeclaration: this.comments(n); this.klass(n); return;
      case K.ExpressionStatement: this.comments(n); this.effect(n.expression); if (this.afterSuper?.at === n) this.afterSuper.fill(); return;
      case K.ReturnStatement: this.comments(n); if (n.expression && this.isEffect(n.expression)) { this.effect(n.expression); this.line('return'); } else this.line(n.expression ? `return ${this.expr(n.expression)}` : 'return'); return;
      case K.IfStatement: this.comments(n); this.when(n); return;
      case K.Block: this.line('do'); this.body(n); this.line('end'); return;
      case K.ForOfStatement: this.comments(n); this.forOf(n); return;
      case K.ForStatement: this.comments(n); this.forLoop(n); return;
      case K.WhileStatement: this.comments(n); this.line(`while ${this.cond(n.expression)} do`); this.loop(n.statement); this.line('end'); return;
      case K.DoStatement: this.comments(n); this.line('repeat'); this.loop(n.statement); this.line(`until not ${this.cond(n.expression, P.un)}`); return;
      case K.LabeledStatement: this.comments(n); this.labels.push(n.label.text); this.statement(n.statement); this.labels.pop(); return;
      case K.BreakStatement: this.line('break'); return;
      case K.ContinueStatement: this.next(n); return;
      default: this.fail(n, `cannot convert ${K[n.kind]}`);
    }
  }
  body(n) { this.depth++; if (n.kind === K.Block) this.block(n); else this.statements([n]); this.depth--; }
  loop(n, label = null) { this.loops.push({ label, flag: null }); this.body(n); this.loops.pop(); }
  /** continue, perhaps of a loop further out: then a flag tells the loops in between to stop. */
  next(n) {
    if (!n.label) { this.line('continue'); return; } const k = this.loops.findIndex(l => l.label === n.label.text), inner = this.loops.slice(k + 1); if (!inner.length) { this.line('continue'); return; }
    const flag = this.loops[k].flag ??= this.temp('next'); this.line(`${flag} = true`); this.line('break'); for (const l of inner) l.stops = flag;
  }
  /** After an inner loop: go on with the outer one if it was told to. */
  after(inner, outerIsTarget) { if (inner.stops) { this.line(`if ${inner.stops} then`); this.line(outerIsTarget ? '\tcontinue' : '\tbreak'); this.line('end'); } }
  when(n) {
    this.line(`if ${this.cond(n.expression)} then`); this.body(n.thenStatement); let e = n.elseStatement; while (e?.kind === K.IfStatement) { this.line(`elseif ${this.cond(e.expression)} then`); this.body(e.thenStatement); e = e.elseStatement; } if (e) { this.line('else'); this.body(e); } this.line('end');
  }
  forOf(n) {
    const i = this.info(this.nonNull(n.expression)), d = n.initializer.declarations[0].name, label = this.label(n), source = this.expr(n.expression), nulls = i.arr && this.holes(this.type(n.expression)), entry = { label, flag: null };
    let head, first = [];
    if (i.map && d.kind === K.ArrayBindingPattern) { const e = list(d.elements), v = e.map(b => b.kind === K.OmittedExpression ? '_' : b.name.kind === K.Identifier ? name(b.name.text) : this.temp('e')); head = `for ${v.join(', ')} in ${this.prefix(n.expression)}:iter() do`; first = e.flatMap((b, k) => b.name && b.name.kind !== K.Identifier ? this.capture(() => this.unpack(b.name, v[k], this.type(b)), 0) : []); }
    else { const v = d.kind === K.Identifier ? name(d.text) : this.temp('e'); head = i.set || i.map ? `for ${v} in ${this.prefix(n.expression)}:iter() do` : `for _, ${v} in ipairs(${source}) do`; if (nulls) first.push(`${v} = ${v} or nil`); if (d.kind !== K.Identifier) first.push(...this.capture(() => this.unpack(d, v, this.type(d)), 0)); if (nulls) first = first.map(l => l === `${v} = ${v} or nil` ? `local ${v} = ${v} or nil` : l); }
    this.enter(entry, head, first, n.statement);
  }
  label(n) { return n.parent?.kind === K.LabeledStatement ? n.parent.label.text : null; }
  enter(entry, head, first, body, tail = []) {
    this.loops.push(entry); const lines = this.capture(() => { this.depth++; for (const l of first) this.line(l); if (body.kind === K.Block) this.block(body); else this.statements([body]); for (const l of tail) this.line(l); this.depth--; }); this.loops.pop();
    this.line(head); if (entry.flag) this.line(`\tlocal ${entry.flag} = false`); this.out.push(...lines); this.line('end'); const outer = this.loops[this.loops.length - 1]; if (entry.stops && outer) this.after(entry, outer.flag === entry.stops);
  }
  /** Is this name, or what it is counted up to, changed in the loop? */
  changed(body, text) { let hit = false; const go = v => { if (hit) return; if ((v.kind === K.BinaryExpression && v.operatorToken.kind >= K.FirstAssignment && v.operatorToken.kind <= K.LastAssignment && this.text.slice(this.start(v.left), v.left.end) === text) || ((v.kind === K.PrefixUnaryExpression || v.kind === K.PostfixUnaryExpression) && (v.operator === K.PlusPlusToken || v.operator === K.MinusMinusToken) && this.text.slice(this.start(v.operand), v.operand.end) === text)) hit = true; else v.forEachChild(go); }; go(body); return hit; }
  grows(body, text) { let hit = false; const go = v => { if (hit) return; if (v.kind === K.CallExpression && v.expression.kind === K.PropertyAccessExpression && /^(push|pop|shift|unshift|splice)$/.test(v.expression.name.text) && this.text.slice(this.start(v.expression.expression), v.expression.expression.end) === text) hit = true; else v.forEachChild(go); }; go(body); return hit; }
  forLoop(n) {
    const d = n.initializer?.declarations, first = d?.[0], c = n.condition, step = n.incrementor, entry = { label: this.label(n), flag: null };
    if (d?.length === 1 && first.name.kind === K.Identifier && first.initializer && c?.kind === K.BinaryExpression && c.left.kind === K.Identifier && c.left.text === first.name.text && step && !this.changed(n.statement, first.name.text)) {
      const op = c.operatorToken.kind, v = name(first.name.text), up = step.kind === K.PostfixUnaryExpression && step.operator === K.PlusPlusToken, down = step.kind === K.PostfixUnaryExpression && step.operator === K.MinusMinusToken, by = step.kind === K.BinaryExpression && step.operatorToken.kind === K.PlusEqualsToken && step.right.kind === K.NumericLiteral ? step.right.text : null;
      const right = this.text.slice(this.start(c.right), c.right.end), names = right.match(/[A-Za-z_][\w.]*/g) ?? [], still = names.every(s => !this.changed(n.statement, s) && !this.grows(n.statement, s.replace(/\.length$/, '')) && !this.changed(n.statement, s.split('.')[0])), whole = c.right.kind === K.NumericLiteral && Number.isInteger(Number(c.right.text)) || /\.length( [+-] \d+)?$/.test(right) || this.whole(c.right);
      const less = op === K.LessThanToken, most = op === K.LessThanEqualsToken, more = op === K.GreaterThanEqualsToken;
      if (still && (up || by && Number.isInteger(Number(by))) && (most || less && whole)) { const e = this.expr(c.right, P.add), to = most ? this.expr(c.right) : /^\d+$/.test(e) ? String(Number(e) - 1) : `${e} - 1`; this.enter(entry, `for ${v} = ${this.expr(first.initializer)}, ${to}${by ? `, ${by}` : ''} do`, [], n.statement); return; }
      if (still && down && more) { this.enter(entry, `for ${v} = ${this.expr(first.initializer)}, ${this.expr(c.right)}, -1 do`, [], n.statement); return; }
    }
    // Any other loop: the step runs before every round but the first, so that `continue` cannot skip it.
    this.line('do'); this.depth++; if (n.initializer) this.variables(n.initializer); const again = step && this.contains(n.statement, K.ContinueStatement) ? this.temp('again') : null; if (again) this.line(`local ${again} = false`);
    const head = c && !again ? `while ${this.cond(c)} do` : 'while true do', lead = []; if (again) { lead.push(`if ${again} then`, ...this.capture(() => { this.depth = 1; this.effect(step); }, 0), 'end', `${again} = true`); if (c) lead.push(`if not ${this.cond(c, P.un)} then`, '\tbreak', 'end'); }
    this.enter(entry, head, lead, n.statement, step && !again ? this.capture(() => this.effect(step), 0) : []); this.depth--; this.line('end');
  }
  /** Is this surely a whole number? */
  whole(n) { const s = this.strip(n); if (s.kind === K.NumericLiteral) return Number.isInteger(Number(s.text)); if (s.kind === K.Identifier || s.kind === K.PropertyAccessExpression) return /^(n|K|cells|flights|tries|end|w\.cells|spec\.cells|shift\.flights|d\.flights|s\.flights)$/.test(this.text.slice(this.start(s), s.end)); return false; }
  contains(n, kind) { let hit = false; const go = v => { if (v.kind === kind) hit = true; else if (!hit && v.kind !== K.ArrowFunction) v.forEachChild(go); }; go(n); return hit; }

  variables(d) {
    for (const v of list(d.declarations)) {
      if (v.name.kind !== K.Identifier) { const t = this.temp(), e = this.expr(v.initializer); if (simple(e)) { this.unpack(v.name, e, this.type(v.initializer)); continue; } this.line(`local ${t} = ${e}`); this.unpack(v.name, t, this.type(v.initializer)); continue; }
      const s = v.name.text, native = this.natives?.[s]; if (native && this.hoisted.length === 2) { this.line(`${this.local(s)}${name(s)} = ${native}`); continue; }
      if (!v.initializer) { if (this.local(s)) this.line(`local ${name(s)}`); continue; }
      if (v.initializer.kind === K.ArrowFunction || v.initializer.kind === K.FunctionExpression) { this.line(`${this.local(s)}function ${name(s)}${this.fn(v.initializer).slice('function'.length)}`); continue; }
      this.line(`${this.local(s)}${name(s)} = ${this.expr(v.initializer)}`);
    }
  }
  /** const { a, b: c } = x and const [a, b] = x. */
  unpack(p, from, type, declare = true) {
    const e = list(p.elements), put = (b, value) => {
      if (b.name.kind === K.Identifier) { const v = name(b.name.text); this.line(`${declare ? this.local(b.name.text) : ''}${v} = ${value}`); if (b.initializer) this.line(`if ${v} == nil then ${v} = ${this.expr(b.initializer)} end`); return; }
      const t = this.temp(); this.line(`local ${t} = ${value}`); this.unpack(b.name, t, this.type(b));
    };
    if (p.kind === K.ArrayBindingPattern) { const nulls = this.holes(type); e.forEach((b, i) => { if (b.kind === K.OmittedExpression) return; if (b.dotDotDotToken) { put(b, `rt.slice(${from}, ${i})`); return; } put(b, `${from}[${i + 1}]${nulls ? ' or nil' : ''}`); }); return; }
    for (const b of e) { const key = (b.propertyName ?? b.name).text, s = type.getProperty(key); put(b, s && s.flags & S.GetAccessor ? `${from}:get_${key}()` : `${from}${dot(key)}`); }
  }

  // Expressions that stand alone.
  effect(n) {
    if (n.kind === K.ParenthesizedExpression) { this.effect(n.expression); return; }
    if (n.kind === K.BinaryExpression) {
      const op = n.operatorToken.kind, { left: l, right: r } = n;
      if (op === K.EqualsToken) { this.assign(l, r); return; }
      const sign = { [K.PlusEqualsToken]: '+=', [K.MinusEqualsToken]: '-=', [K.AsteriskEqualsToken]: '*=', [K.SlashEqualsToken]: '/=' }[op];
      if (sign) { this.line(`${this.target(l)} ${op === K.PlusEqualsToken && this.of(l).str ? '..=' : sign} ${this.expr(r)}`); return; }
      if (op === K.BarBarEqualsToken) { this.line(`if not ${this.cond(l, P.un)} then ${this.target(l)} = ${this.expr(r)} end`); return; }
      if (op === K.QuestionQuestionEqualsToken) { this.line(`if ${this.target(l)} == nil then ${this.target(l)} = ${this.expr(r)} end`); return; }
      if (op === K.AmpersandAmpersandToken || op === K.BarBarToken) { this.line(`if ${op === K.BarBarToken ? 'not ' : ''}${this.cond(l, op === K.BarBarToken ? P.un : 0)} then`); this.depth++; this.effect(r); this.depth--; this.line('end'); return; }
      if (op === K.CommaToken) { this.effect(l); this.effect(r); return; }
    }
    if (n.kind === K.ConditionalExpression) { this.line(`if ${this.cond(n.condition)} then`); this.depth++; this.effect(n.whenTrue); this.depth--; this.line('else'); this.depth++; this.effect(n.whenFalse); this.depth--; this.line('end'); return; }
    if (n.kind === K.PostfixUnaryExpression || n.kind === K.PrefixUnaryExpression && (n.operator === K.PlusPlusToken || n.operator === K.MinusMinusToken)) { this.line(`${this.target(n.operand)} ${n.operator === K.PlusPlusToken ? '+=' : '-='} 1`); return; }
    if (n.kind === K.CallExpression && !this.chained(n)) {
      const f = this.strip(n.expression); if (f.kind === K.PropertyAccessExpression && f.name.text === 'push' && n.arguments.length === 1 && n.arguments[0].kind !== K.SpreadElement && this.info(this.nonNull(f.expression)).arr && !this.holes(this.type(f.expression))) { this.line(`table.insert(${this.expr(f.expression)}, ${this.expr(n.arguments[0])})`); return; }
      const s = this.expr(n); this.line(/^\(/.test(s) ? `;${s}` : / or nil$/.test(s) ? `local _ = ${s}` : s); return;
    }
    this.line(`local _ = ${this.expr(n)}`);
  }
  target(n) { n = this.strip(n); if (n.kind === K.ElementAccessExpression) return this.element(n)[0]; return this.expr(n); }
  assign(l, r) {
    l = this.strip(l); if (l.kind === K.PropertyAccessExpression && l.name.text === 'length') this.fail(l, 'a list cannot be cut short by its length in Luau');
    // a = b = c: the value goes to the last one first.
    const targets = [l]; while (r.kind === K.BinaryExpression && r.operatorToken.kind === K.EqualsToken) { targets.push(this.strip(r.left)); r = r.right; }
    if (targets.length > 1) { let v = this.expr(r); if (!/^-?[\d.]+$|^nil$|^true$|^false$/.test(v)) { const t = this.temp(); this.line(`local ${t} = ${v}`); v = t; } for (const t of targets.reverse()) this.line(`${this.target(t)} = ${v}`); return; }
    if (l.kind === K.ObjectLiteralExpression) { const t = this.temp(); this.line(`local ${t} = ${this.expr(r)}`); for (const p of list(l.properties)) this.line(`${name(p.name.text)} = ${t}${dot(p.name.text)}`); return; }
    if (l.kind === K.ArrayLiteralExpression) { const t = this.temp(); this.line(`local ${t} = ${this.expr(r)}`); list(l.elements).forEach((e, i) => this.line(`${this.target(e)} = ${t}[${i + 1}]`)); return; }
    const nulls = l.kind === K.ElementAccessExpression && this.holes(this.type(l.expression)); this.line(`${this.target(l)} = ${nulls ? this.isNull(r) ? 'false' : `${this.raw(r, P.or)} or false` : this.expr(r)}`);
  }

  klass(n) {
    const c = n.name.text, was = this.base, members = list(n.members), has = (m, k) => list(m.modifiers).some(v => v.kind === k), known = list(n.heritageClauses).filter(h => h.token === K.ExtendsKeyword).map(h => h.types[0].expression.text)[0] ?? null; this.base = known;
    this.line(`${this.local(c)}${c} = ${known ? `setmetatable({}, { __index = ${known} })` : '{}'}`); this.line(`${c}.__index = ${c}`);
    this.line(`function ${c}.new(...)`); this.line(`\tlocal self = setmetatable({}, ${c})`); this.line('\tself:constructor(...)'); this.line('\treturn self'); this.line('end');
    const make = members.find(m => m.kind === K.Constructor && m.body), fields = members.filter(m => m.kind === K.PropertyDeclaration && !has(m, K.AbstractKeyword) && !has(m, K.DeclareKeyword));
    if (make || fields.length || known) {
      const { names, first } = make ? this.params(make) : { names: known ? ['...'] : [], first: [] }; if (make) this.comments(make); this.line(`function ${c}.constructor(self${names.length ? ', ' : ''}${names.join(', ')})`); this.depth++; for (const l of first) this.line(l);
      const body = make ? list(make.body.statements) : [], parentCall = body.find(s => s.kind === K.ExpressionStatement && s.expression.kind === K.CallExpression && s.expression.expression.kind === K.SuperKeyword);
      // The class's own fields are filled in once the parent's constructor is done, as in JavaScript.
      const fill = () => { for (const f of fields) { this.comments(f); if (f.initializer) this.line(`self${dot(f.name.text)} = ${this.expr(f.initializer)}`); } if (make) for (const p of list(make.parameters)) if (list(p.modifiers).length) this.line(`self${dot(p.name.text)} = ${name(p.name.text)}`); };
      if (parentCall) this.afterSuper = { at: parentCall, fill }; else { if (known) this.line(`${known}.constructor(self, ...)`); fill(); }
      this.statements(body); this.depth--; this.line('end');
    } else this.line(`function ${c}.constructor() end`);
    for (const m of members) {
      if (m.kind !== K.MethodDeclaration && m.kind !== K.GetAccessor || !m.body) continue; this.comments(m); const f = this.fn(m, true); this.line(`function ${c}.${m.kind === K.GetAccessor ? 'get_' : ''}${m.name.text}${f.slice('function'.length)}`);
    }
    this.base = was;
  }

  /** The whole file, as a ModuleScript. */
  convert(header) {
    const all = list(this.sf.statements), exports = [], imports = [];
    for (const s of all) {
      if (s.kind === K.ImportDeclaration) {
        const from = s.moduleSpecifier.text, clause = s.importClause; if (!clause || clause.phaseModifier === K.TypeKeyword || clause.isTypeOnly) continue; const module = this.modules(from); if (clause.name) { imports.push(`local ${name(clause.name.text)} = require(${module})`); continue; }
        const used = list(clause.namedBindings?.elements).filter(e => !e.isTypeOnly && this.usedAsValue(e.name.text, all)); if (used.length) imports.push({ module, names: used.map(e => [name(e.name.text), (e.propertyName ?? e.name).text]) });
      }
      if (list(s.modifiers).some(m => m.kind === K.ExportKeyword)) exports.push(...this.declared(s));
    }
    this.statements(all);
    const top = [header, '--!nocheck', '--!optimize 2', ...this.native ? ['--!native'] : [], '', 'local rt = require(script.Parent.rt)', ...this.usesMaths ? ['local maths = require(script.Parent.maths)'] : []]; for (const i of imports) { if (typeof i === 'string') { top.push(i); continue; } const m = this.temp('m'); top.push(`local ${m} = require(${i.module})`); for (let k = 0; k < i.names.length; k += 8) { const some = i.names.slice(k, k + 8); top.push(`local ${some.map(v => v[0]).join(', ')} = ${some.map(v => `${m}${dot(v[1])}`).join(', ')}`); } }
    return [...top, ...this.regexes.map((r, k) => `local RE${k + 1} = ${r}`), '', ...this.out, '', 'return {', ...exports.map(e => `\t${KEYWORDS.has(e) ? `["${e}"]` : e} = ${name(e)},`), '}', ''].join('\n');
  }
  usedAsValue(text, all) { return all.some(s => s.kind !== K.ImportDeclaration && this.valueUse(s, text)); }
  valueUse(n, text) { let hit = false; const types = new Set([K.TypeReference, K.InterfaceDeclaration, K.TypeAliasDeclaration, K.TypeQuery, K.TypeLiteral, K.ArrayType, K.UnionType, K.FunctionType, K.TupleType]); const go = v => { if (hit || types.has(v.kind)) return; if (v.kind === K.Identifier && v.text === text && !(v.parent?.kind === K.PropertyAccessExpression && v.parent.name === v) && !(v.parent?.kind === K.PropertyAssignment && v.parent.name === v)) hit = true; else v.forEachChild(go); }; go(n); return hit; }
}

/** natives: names whose code is written by hand elsewhere. modules turns the name in an import into Luau. native: let Roblox turn it into machine code, for what is worked out thousands of times a second. Gives the text of the file. */
export function convert({ program, checker }, path, modules, header, natives, native = false) { const sf = program.getSourceFile(path); if (!sf) throw new Error(`${path} is not part of the project`); const c = new Converter(sf, checker, modules, natives); c.native = native; return c.convert(header); }
