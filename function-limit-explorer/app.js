/* ==========================================================================
   Function & Limit Explorer — Application Logic
   Safe custom expression parser (zero eval/new Function), adaptive plotter,
   numerical + exact preset engines, and 6 interactive pedagogy tabs.
   ========================================================================== */

'use strict';

(function () {
  // =========================================================================
  // 1. SAFE EXPRESSION PARSER & EVALUATOR (No eval / No new Function)
  // =========================================================================

  const FUNCTIONS = {
    sqrt: (v) => (v < 0 ? { val: NaN, reason: 'square root of a negative number' } : { val: Math.sqrt(v) }),
    cbrt: (v) => ({ val: Math.cbrt(v) }),
    exp: (v) => ({ val: Math.exp(v) }),
    log: (v) => (v <= 0 ? { val: NaN, reason: 'logarithm of a non-positive number' } : { val: Math.log(v) }),
    ln: (v) => (v <= 0 ? { val: NaN, reason: 'natural log of a non-positive number' } : { val: Math.log(v) }),
    log10: (v) => (v <= 0 ? { val: NaN, reason: 'log₁₀ of a non-positive number' } : { val: Math.log10(v) }),
    sin: (v) => ({ val: Math.sin(v) }),
    cos: (v) => ({ val: Math.cos(v) }),
    tan: (v) => {
      const c = Math.cos(v);
      if (Math.abs(c) < 1e-11) return { val: NaN, reason: 'tan(x) undefined at odd multiples of π/2' };
      return { val: Math.sin(v) / c };
    },
    asin: (v) => (v < -1 || v > 1 ? { val: NaN, reason: 'arcsin input outside [-1, 1]' } : { val: Math.asin(v) }),
    acos: (v) => (v < -1 || v > 1 ? { val: NaN, reason: 'arccos input outside [-1, 1]' } : { val: Math.acos(v) }),
    atan: (v) => ({ val: Math.atan(v) }),
    abs: (v) => ({ val: Math.abs(v) }),
    floor: (v) => ({ val: Math.floor(v) }),
    ceil: (v) => ({ val: Math.ceil(v) }),
    sign: (v) => ({ val: Math.sign(v) }),
    sgn: (v) => ({ val: Math.sign(v) }),
  };

  const CONSTANTS = {
    pi: Math.PI,
    e: Math.E,
    inf: Infinity,
  };

  function tokenize(src) {
    const tokens = [];
    let i = 0;
    const s = src.replace(/−/g, '-').replace(/·/g, '*').replace(/×/g, '*').replace(/π/g, 'pi').replace(/≤/g, '<=').replace(/≥/g, '>=');

    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      // Number
      if (/[0-9.]/.test(ch)) {
        let numStr = '';
        let hasDot = false;
        while (i < s.length && /[0-9.]/.test(s[i])) {
          if (s[i] === '.') {
            if (hasDot) break;
            hasDot = true;
          }
          numStr += s[i++];
        }
        // Scientific notation e.g. 1e-4
        if (i < s.length && (s[i] === 'e' || s[i] === 'E') && i + 1 < s.length && /[0-9+-]/.test(s[i + 1])) {
          const next2 = s[i + 1];
          if (/[0-9]/.test(next2) || (i + 2 < s.length && /[0-9]/.test(s[i + 2]))) {
            numStr += s[i++];
            if (s[i] === '+' || s[i] === '-') numStr += s[i++];
            while (i < s.length && /[0-9]/.test(s[i])) numStr += s[i++];
          }
        }
        const val = parseFloat(numStr);
        if (Number.isNaN(val)) throw new Error(`Invalid number "${numStr}"`);
        tokens.push({ type: 'num', value: val });
        continue;
      }
      // Identifier (function, constant, or variable)
      if (/[a-zA-Z_]/.test(ch)) {
        let id = '';
        while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) id += s[i++];
        const low = id.toLowerCase();
        // Split implicit multiplication on short identifiers like "kx" or "px" if not a known func/const
        if (FUNCTIONS[low]) {
          tokens.push({ type: 'func', value: low });
        } else if (low in CONSTANTS) {
          tokens.push({ type: 'num', value: CONSTANTS[low] });
        } else if (low === 'x' || low === 'k' || low === 'p' || low === 'q') {
          tokens.push({ type: 'var', value: low });
        } else if (low === 'nan') {
          tokens.push({ type: 'num', value: NaN });
        } else if (low.length === 2 && /^[kpq]x$/.test(low)) {
          tokens.push({ type: 'var', value: low[0] });
          tokens.push({ type: 'op', value: '*' });
          tokens.push({ type: 'var', value: 'x' });
        } else {
          throw new Error(`Unknown identifier "${id}". Supported: x, pi, e, sqrt, exp, log, ln, sin, cos, tan, abs, floor, sign.`);
        }
        continue;
      }
      // Two-char operators
      const two = s.slice(i, i + 2);
      if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) {
        tokens.push({ type: 'op', value: two });
        i += 2;
        continue;
      }
      // Single-char operators & punctuation
      if ('+-*/^()?:<>|'.includes(ch)) {
        if (ch === '|') {
          tokens.push({ type: 'bar', value: '|' });
        } else if (ch === '(' || ch === ')') {
          tokens.push({ type: ch, value: ch });
        } else {
          tokens.push({ type: 'op', value: ch });
        }
        i++;
        continue;
      }
      throw new Error(`Unexpected character "${ch}"`);
    }

    // Convert |expr| bars into abs(expr) if balanced
    const converted = [];
    let openBar = false;
    for (let j = 0; j < tokens.length; j++) {
      if (tokens[j].type === 'bar') {
        if (!openBar) {
          converted.push({ type: 'func', value: 'abs' });
          converted.push({ type: '(', value: '(' });
          openBar = true;
        } else {
          converted.push({ type: ')', value: ')' });
          openBar = false;
        }
      } else {
        converted.push(tokens[j]);
      }
    }
    if (openBar) throw new Error('Unclosed vertical bar |...|');

    // Insert implicit multiplication tokens where appropriate
    const out = [];
    for (let j = 0; j < converted.length; j++) {
      const cur = converted[j];
      if (j > 0) {
        const prev = converted[j - 1];
        const prevIsVal = prev.type === 'num' || prev.type === 'var' || prev.type === ')';
        const curStartsVal = cur.type === 'num' || cur.type === 'var' || cur.type === 'func' || cur.type === '(';
        if (prevIsVal && curStartsVal) {
          out.push({ type: 'op', value: '*' });
        }
      }
      out.push(cur);
    }
    return out;
  }

  function parseExpression(src) {
    const trimmed = (src || '').trim();
    if (!trimmed) throw new Error('Please enter an expression for f(x).');
    const tokens = tokenize(trimmed);
    let pos = 0;

    function peek() {
      return tokens[pos] || null;
    }
    function consume() {
      return tokens[pos++];
    }

    function parseTernary() {
      const cond = parseOr();
      if (peek() && peek().type === 'op' && peek().value === '?') {
        consume();
        const thenExpr = parseTernary();
        if (!peek() || peek().type !== 'op' || peek().value !== ':') {
          throw new Error('Expected ":" in piecewise ternary expression');
        }
        consume();
        const elseExpr = parseTernary();
        return { kind: 'ternary', cond, thenExpr, elseExpr };
      }
      return cond;
    }

    function parseOr() {
      let left = parseAnd();
      while (peek() && peek().type === 'op' && peek().value === '||') {
        consume();
        left = { kind: 'bin', op: '||', left, right: parseAnd() };
      }
      return left;
    }

    function parseAnd() {
      let left = parseComp();
      while (peek() && peek().type === 'op' && peek().value === '&&') {
        consume();
        left = { kind: 'bin', op: '&&', left, right: parseComp() };
      }
      return left;
    }

    function parseComp() {
      let left = parseAdd();
      while (peek() && peek().type === 'op' && ['<', '<=', '>', '>=', '==', '!='].includes(peek().value)) {
        const op = consume().value;
        left = { kind: 'bin', op, left, right: parseAdd() };
      }
      return left;
    }

    function parseAdd() {
      let left = parseMul();
      while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        left = { kind: 'bin', op, left, right: parseMul() };
      }
      return left;
    }

    function parseMul() {
      let left = parseUnary();
      while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        left = { kind: 'bin', op, left, right: parseUnary() };
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        return { kind: 'unary', op, arg: parseUnary() };
      }
      return parsePower();
    }

    function parsePower() {
      let base = parsePrimary();
      if (peek() && peek().type === 'op' && peek().value === '^') {
        consume();
        const exp = parseUnary(); // right-associative, allows x^-2
        return { kind: 'bin', op: '^', left: base, right: exp };
      }
      return base;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression');
      if (tok.type === 'num') {
        consume();
        return { kind: 'num', value: tok.value };
      }
      if (tok.type === 'var') {
        consume();
        return { kind: 'var', name: tok.value };
      }
      if (tok.type === 'func') {
        const fn = consume().value;
        if (peek() && peek().type === '(') {
          consume();
          const arg = parseTernary();
          if (!peek() || peek().type !== ')') throw new Error(`Missing ")" after ${fn}(...)`);
          consume();
          return { kind: 'call', fn, arg };
        }
        // Allow "sin x" or "tan x" without parens
        const arg = parseUnary();
        return { kind: 'call', fn, arg };
      }
      if (tok.type === '(') {
        consume();
        const inner = parseTernary();
        if (!peek() || peek().type !== ')') throw new Error('Missing closing ")"');
        consume();
        return inner;
      }
      throw new Error(`Unexpected token "${tok.value}"`);
    }

    const ast = parseTernary();
    if (pos < tokens.length) {
      throw new Error(`Unexpected token "${tokens[pos].value}"`);
    }
    return ast;
  }

  // Real-valued power supporting rational odd-denominator roots like x^(1/3), x^(2/3)
  function safePow(base, exp) {
    if (Number.isNaN(base) || Number.isNaN(exp)) return { val: NaN };
    if (base === 0 && exp < 0) return { val: NaN, reason: 'division by zero (0 to negative power)' };
    if (base === 0 && exp === 0) return { val: NaN, reason: 'indeterminate 0^0' };
    if (base > 0) return { val: Math.pow(base, exp) };
    if (base === 0) return { val: 0 };
    // base < 0: check if exp is integer or simple rational with odd denominator
    if (Math.abs(exp - Math.round(exp)) < 1e-12) {
      return { val: Math.pow(base, Math.round(exp)) };
    }
    const oddDenoms = [3, 5, 7, 9];
    for (const q of oddDenoms) {
      const p = Math.round(exp * q);
      if (Math.abs(exp - p / q) < 1e-10) {
        const mag = Math.pow(Math.abs(base), p / q);
        return { val: p % 2 === 0 ? mag : -mag };
      }
    }
    return { val: NaN, reason: 'fractional power of a negative number' };
  }

  function evalAstDetailed(node, vars) {
    switch (node.kind) {
      case 'num':
        return { val: node.value };
      case 'var':
        return { val: vars[node.name] !== undefined ? vars[node.name] : NaN };
      case 'unary': {
        const r = evalAstDetailed(node.arg, vars);
        if (Number.isNaN(r.val)) return r;
        return { val: node.op === '-' ? -r.val : r.val };
      }
      case 'call': {
        const a = evalAstDetailed(node.arg, vars);
        if (Number.isNaN(a.val)) return a;
        return FUNCTIONS[node.fn](a.val);
      }
      case 'ternary': {
        const c = evalAstDetailed(node.cond, vars);
        if (Number.isNaN(c.val)) return c;
        return c.val ? evalAstDetailed(node.thenExpr, vars) : evalAstDetailed(node.elseExpr, vars);
      }
      case 'bin': {
        const L = evalAstDetailed(node.left, vars);
        if (node.op === '&&') return { val: L.val ? (evalAstDetailed(node.right, vars).val ? 1 : 0) : 0 };
        if (node.op === '||') return { val: L.val ? 1 : (evalAstDetailed(node.right, vars).val ? 1 : 0) };
        if (Number.isNaN(L.val)) return L;
        const R = evalAstDetailed(node.right, vars);
        if (Number.isNaN(R.val)) return R;
        switch (node.op) {
          case '+': return { val: L.val + R.val };
          case '-': return { val: L.val - R.val };
          case '*': return { val: L.val * R.val };
          case '/':
            if (Math.abs(R.val) < 1e-14) return { val: NaN, reason: 'division by zero' };
            return { val: L.val / R.val };
          case '^': return safePow(L.val, R.val);
          case '<': return { val: L.val < R.val ? 1 : 0 };
          case '<=': return { val: L.val <= R.val ? 1 : 0 };
          case '>': return { val: L.val > R.val ? 1 : 0 };
          case '>=': return { val: L.val >= R.val ? 1 : 0 };
          case '==': return { val: Math.abs(L.val - R.val) < 1e-12 ? 1 : 0 };
          case '!=': return { val: Math.abs(L.val - R.val) >= 1e-12 ? 1 : 0 };
        }
      }
    }
    return { val: NaN };
  }

  function compileFunction(expr, extraVars = {}) {
    const ast = parseExpression(expr);
    const fn = (x, override = null) => {
      const vars = override ? { ...extraVars, ...override, x } : { ...extraVars, x };
      const r = evalAstDetailed(ast, vars);
      return Number.isFinite(r.val) ? r.val : NaN;
    };
    const fnDetailed = (x, override = null) => {
      const vars = override ? { ...extraVars, ...override, x } : { ...extraVars, x };
      const r = evalAstDetailed(ast, vars);
      if (!Number.isFinite(r.val)) {
        return { val: NaN, reason: r.reason || 'undefined or infinite output' };
      }
      return { val: r.val, reason: null };
    };
    return { ast, fn, fnDetailed };
  }

  // =========================================================================
  // 2. EXACT PRESETS DATABASE (Overrides numerical estimates at canonical a)
  // =========================================================================

  const PRESETS = [
    {
      id: 'hole-line',
      label: '(x² − 1)/(x − 1) — Removable hole at x = 1',
      expr: '(x^2 - 1)/(x - 1)',
      a: 1, xmin: -4, xmax: 5,
      tabs: ['domain', 'limit', 'continuity', 'diff'],
      domain: { tex: '(-\\infty, 1) \\cup (1, \\infty)', words: 'All real numbers except x = 1 (division by zero).', excludedPts: [{ x: 1, reason: 'division by zero (x − 1 = 0)' }] },
      exactAt: {
        a: 1,
        limit: { left: 2, right: 2, value: 2, exists: true, reason: 'Left and right limits both approach 2.' },
        continuity: { defined: false, fa: NaN, limExists: true, L: 2, type: 'removable', summary: 'Removable discontinuity at x = 1 (hole at (1, 2)).' },
        diff: { differentiable: false, left: 1, right: 1, verdict: 'Not differentiable (not continuous)', detail: 'f(1) is undefined, so f is not continuous at x = 1, hence not differentiable there.' }
      }
    },
    {
      id: 'inv-x-minus-1',
      label: '1/(x − 1) — Vertical asymptote at x = 1',
      expr: '1/(x - 1)',
      a: 1, xmin: -4, xmax: 6,
      tabs: ['domain', 'limit', 'continuity'],
      domain: { tex: '(-\\infty, 1) \\cup (1, \\infty)', words: 'All real numbers except x = 1 (division by zero).', excludedPts: [{ x: 1, reason: 'division by zero (x − 1 = 0)' }] },
      exactAt: {
        a: 1,
        limit: { left: -Infinity, right: Infinity, value: NaN, exists: false, reason: 'Grows without bound: → −∞ from the left, → +∞ from the right.' },
        continuity: { defined: false, fa: NaN, limExists: false, L: NaN, type: 'infinite', summary: 'Infinite discontinuity (vertical asymptote) at x = 1.' },
        diff: { differentiable: false, left: NaN, right: NaN, verdict: 'Not differentiable (not continuous)', detail: 'Vertical asymptote at x = 1.' }
      }
    },
    {
      id: 'sqrt-semicircle',
      label: 'sqrt(4 − x²) — Closed domain [−2, 2]',
      expr: 'sqrt(4 - x^2)',
      a: 0, xmin: -4, xmax: 4,
      tabs: ['domain'],
      domain: { tex: '[-2, 2]', words: 'All real numbers with −2 ≤ x ≤ 2 (inside of sqrt must be ≥ 0).', excludedPts: [] },
      exactAt: {
        a: 0,
        limit: { left: 2, right: 2, value: 2, exists: true, reason: 'Continuous at x = 0, limit equals f(0) = 2.' },
        continuity: { defined: true, fa: 2, limExists: true, L: 2, type: 'continuous', summary: 'Continuous at x = 0.' },
        diff: { differentiable: true, value: 0, left: 0, right: 0, verdict: "Differentiable: f'(0) = 0", detail: 'Horizontal tangent at the top of the semicircle.' }
      }
    },
    {
      id: 'log-shift',
      label: 'log(x − 2) — Domain (2, ∞)',
      expr: 'log(x - 2)',
      a: 3, xmin: -2, xmax: 8,
      tabs: ['domain'],
      domain: { tex: '(2, \\infty)', words: 'All real numbers x > 2 (argument of log must be strictly positive).', excludedPts: [{ x: 2, reason: 'log(0) is undefined' }] },
      exactAt: {
        a: 3,
        limit: { left: 0, right: 0, value: 0, exists: true, reason: 'Continuous at x = 3.' },
        continuity: { defined: true, fa: 0, limExists: true, L: 0, type: 'continuous', summary: 'Continuous at x = 3.' },
        diff: { differentiable: true, value: 1, left: 1, right: 1, verdict: "Differentiable: f'(3) = 1", detail: "f'(x) = 1/(x − 2), so f'(3) = 1." }
      }
    },
    {
      id: 'sqrt-over-x-3',
      label: 'sqrt(x)/(x − 3) — Domain [0, 3) ∪ (3, ∞)',
      expr: 'sqrt(x)/(x - 3)',
      a: 3, xmin: -2, xmax: 8,
      tabs: ['domain'],
      domain: { tex: '[0, 3) \\cup (3, \\infty)', words: 'x ≥ 0 (for sqrt) and x ≠ 3 (division by zero).', excludedPts: [{ x: 3, reason: 'division by zero (x − 3 = 0)' }] },
      exactAt: {
        a: 3,
        limit: { left: -Infinity, right: Infinity, value: NaN, exists: false, reason: 'Grows without bound (±∞) at x = 3.' },
        continuity: { defined: false, fa: NaN, limExists: false, L: NaN, type: 'infinite', summary: 'Infinite discontinuity at x = 3.' },
        diff: { differentiable: false, left: NaN, right: NaN, verdict: 'Not differentiable (not continuous)', detail: 'Vertical asymptote at x = 3.' }
      }
    },
    {
      id: 'tan-x',
      label: 'tan(x) — Periodic vertical asymptotes',
      expr: 'tan(x)',
      a: 0, xmin: -5, xmax: 5,
      tabs: ['domain'],
      domain: { tex: '\\mathbb{R} \\setminus \\left\\{\\frac{(2n+1)\\pi}{2} : n \\in \\mathbb{Z}\\right\\}', words: 'All real numbers except odd multiples of π/2 (cos x = 0).', excludedPts: [{ x: -1.5 * Math.PI, reason: 'tan at −3π/2' }, { x: -0.5 * Math.PI, reason: 'tan at −π/2' }, { x: 0.5 * Math.PI, reason: 'tan at π/2' }, { x: 1.5 * Math.PI, reason: 'tan at 3π/2' }] },
      exactAt: {
        a: 0,
        limit: { left: 0, right: 0, value: 0, exists: true, reason: 'Continuous at x = 0.' },
        continuity: { defined: true, fa: 0, limExists: true, L: 0, type: 'continuous', summary: 'Continuous at x = 0.' },
        diff: { differentiable: true, value: 1, left: 1, right: 1, verdict: "Differentiable: f'(0) = 1", detail: "f'(x) = sec²(x), so f'(0) = 1." }
      }
    },
    {
      id: 'inv-sqrt-x2-9',
      label: '1/sqrt(x² − 9) — Domain (−∞, −3) ∪ (3, ∞)',
      expr: '1/sqrt(x^2 - 9)',
      a: 4, xmin: -7, xmax: 7,
      tabs: ['domain'],
      domain: { tex: '(-\\infty, -3) \\cup (3, \\infty)', words: 'Need x² − 9 > 0, so |x| > 3.', excludedPts: [{ x: -3, reason: 'division by zero' }, { x: 3, reason: 'division by zero' }] },
      exactAt: {
        a: 4,
        limit: { left: 1 / Math.sqrt(7), right: 1 / Math.sqrt(7), value: 1 / Math.sqrt(7), exists: true, reason: 'Continuous at x = 4.' },
        continuity: { defined: true, fa: 1 / Math.sqrt(7), limExists: true, L: 1 / Math.sqrt(7), type: 'continuous', summary: 'Continuous at x = 4.' },
        diff: { differentiable: true, value: -4 / Math.pow(7, 1.5), left: -4 / Math.pow(7, 1.5), right: -4 / Math.pow(7, 1.5), verdict: "Differentiable: f'(4) ≈ −0.216", detail: 'Smooth on (3, ∞).' }
      }
    },
    {
      id: 'sinc',
      label: 'sin(x)/x — Famous limit = 1 at x = 0',
      expr: 'sin(x)/x',
      a: 0, xmin: -8, xmax: 8,
      tabs: ['limit', 'continuity'],
      domain: { tex: '(-\\infty, 0) \\cup (0, \\infty)', words: 'All real numbers except x = 0 (0/0 indeterminate).', excludedPts: [{ x: 0, reason: 'division by zero' }] },
      exactAt: {
        a: 0,
        limit: { left: 1, right: 1, value: 1, exists: true, reason: 'Classic trigonometric limit: sin(x)/x → 1 as x → 0.' },
        continuity: { defined: false, fa: NaN, limExists: true, L: 1, type: 'removable', summary: 'Removable discontinuity at x = 0 (hole at (0, 1)).' },
        diff: { differentiable: false, left: 0, right: 0, verdict: 'Not differentiable (not continuous)', detail: 'f(0) is undefined; if repaired with f(0) = 1, then f\'(0) = 0.' }
      }
    },
    {
      id: 'one-minus-cos',
      label: '(1 − cos x)/x² — Limit = 1/2 at x = 0',
      expr: '(1 - cos(x))/x^2',
      a: 0, xmin: -6, xmax: 6,
      tabs: ['limit'],
      domain: { tex: '(-\\infty, 0) \\cup (0, \\infty)', words: 'All real numbers except x = 0.', excludedPts: [{ x: 0, reason: 'division by zero' }] },
      exactAt: {
        a: 0,
        limit: { left: 0.5, right: 0.5, value: 0.5, exists: true, reason: 'Both sides approach 1/2 = 0.5.' },
        continuity: { defined: false, fa: NaN, limExists: true, L: 0.5, type: 'removable', summary: 'Removable discontinuity at x = 0 (hole at (0, 0.5)).' },
        diff: { differentiable: false, left: 0, right: 0, verdict: 'Not differentiable (not continuous)', detail: 'Undefined at x = 0.' }
      }
    },
    {
      id: 'abs-x-over-x',
      label: '|x|/x — Jump discontinuity at x = 0',
      expr: 'abs(x)/x',
      a: 0, xmin: -4, xmax: 4,
      tabs: ['limit', 'continuity'],
      domain: { tex: '(-\\infty, 0) \\cup (0, \\infty)', words: 'All real numbers except x = 0.', excludedPts: [{ x: 0, reason: 'division by zero' }] },
      exactAt: {
        a: 0,
        limit: { left: -1, right: 1, value: NaN, exists: false, reason: 'Left limit (−1) ≠ Right limit (+1).' },
        continuity: { defined: false, fa: NaN, limExists: false, L: NaN, type: 'jump', jumpSize: 2, summary: 'Jump discontinuity at x = 0 (jump size = 2).' },
        diff: { differentiable: false, left: NaN, right: NaN, verdict: 'Not differentiable (not continuous)', detail: 'Jump discontinuity at x = 0.' }
      }
    },
    {
      id: 'inv-x2',
      label: '1/x² — Grows to +∞ at x = 0',
      expr: '1/x^2',
      a: 0, xmin: -4, xmax: 4,
      tabs: ['limit', 'continuity'],
      domain: { tex: '(-\\infty, 0) \\cup (0, \\infty)', words: 'All real numbers except x = 0.', excludedPts: [{ x: 0, reason: 'division by zero' }] },
      exactAt: {
        a: 0,
        limit: { left: Infinity, right: Infinity, value: Infinity, exists: false, reason: 'Grows without bound (→ +∞) from both sides; finite limit does not exist.' },
        continuity: { defined: false, fa: NaN, limExists: false, L: NaN, type: 'infinite', summary: 'Infinite discontinuity at x = 0 (both sides → +∞).' },
        diff: { differentiable: false, left: NaN, right: NaN, verdict: 'Not differentiable (not continuous)', detail: 'Vertical asymptote at x = 0.' }
      }
    },
    {
      id: 'inv-x',
      label: '1/x — Opposite infinities at x = 0',
      expr: '1/x',
      a: 0, xmin: -4, xmax: 4,
      tabs: ['limit', 'continuity'],
      domain: { tex: '(-\\infty, 0) \\cup (0, \\infty)', words: 'All real numbers except x = 0.', excludedPts: [{ x: 0, reason: 'division by zero' }] },
      exactAt: {
        a: 0,
        limit: { left: -Infinity, right: Infinity, value: NaN, exists: false, reason: 'Grows without bound: → −∞ from left, → +∞ from right.' },
        continuity: { defined: false, fa: NaN, limExists: false, L: NaN, type: 'infinite', summary: 'Infinite discontinuity at x = 0.' },
        diff: { differentiable: false, left: NaN, right: NaN, verdict: 'Not differentiable (not continuous)', detail: 'Vertical asymptote at x = 0.' }
      }
    },
    {
      id: 'sin-inv-x',
      label: 'sin(1/x) — Oscillatory discontinuity at x = 0',
      expr: 'sin(1/x)',
      a: 0, xmin: -2, xmax: 2,
      tabs: ['limit', 'continuity'],
      domain: { tex: '(-\\infty, 0) \\cup (0, \\infty)', words: 'All real numbers except x = 0.', excludedPts: [{ x: 0, reason: 'division by zero in 1/x' }] },
      exactAt: {
        a: 0,
        limit: { left: 'osc', right: 'osc', value: NaN, exists: false, reason: 'Oscillates infinitely often between −1 and +1 near x = 0.' },
        continuity: { defined: false, fa: NaN, limExists: false, L: NaN, type: 'oscillatory', summary: 'Oscillatory discontinuity at x = 0.' },
        diff: { differentiable: false, left: NaN, right: NaN, verdict: 'Not differentiable (not continuous)', detail: 'Oscillates wildly near x = 0.' }
      }
    },
    {
      id: 'x-sin-inv-x',
      label: 'x·sin(1/x) — Squeeze Theorem (limit = 0, not differentiable)',
      expr: 'x==0 ? 0 : x*sin(1/x)',
      a: 0, xmin: -1.5, xmax: 1.5,
      squeeze: true,
      tabs: ['limit', 'continuity', 'diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'Defined for all real x (extended with f(0) = 0).', excludedPts: [] },
      exactAt: {
        a: 0,
        limit: { left: 0, right: 0, value: 0, exists: true, reason: 'By the Squeeze Theorem: −|x| ≤ x·sin(1/x) ≤ |x|, and both bounds → 0.' },
        continuity: { defined: true, fa: 0, limExists: true, L: 0, type: 'continuous', summary: 'Continuous at x = 0 (with f(0) = 0).' },
        diff: { differentiable: false, left: 'osc', right: 'osc', verdict: 'Not differentiable (oscillating slope)', detail: 'Continuous at 0, but [f(h)−f(0)]/h = sin(1/h) oscillates between −1 and 1 as h → 0.' }
      }
    },
    {
      id: 'floor-x',
      label: 'floor(x) — Step function (jumps at every integer)',
      expr: 'floor(x)',
      a: 2, xmin: -2, xmax: 5,
      tabs: ['limit', 'continuity', 'diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ.', excludedPts: [] },
      exactAt: {
        a: 2,
        limit: { left: 1, right: 2, value: NaN, exists: false, reason: 'Left limit (1) ≠ Right limit (2) at integer x = 2.' },
        continuity: { defined: true, fa: 2, limExists: false, L: NaN, type: 'jump', jumpSize: 1, summary: 'Jump discontinuity at x = 2 (jump size = 1).' },
        diff: { differentiable: false, left: Infinity, right: 0, verdict: 'Not differentiable (not continuous)', detail: 'Jump discontinuity at integer x = 2.' }
      }
    },
    {
      id: 'euler-limit',
      label: '(1 + x)^(1/x) — Limit → e ≈ 2.71828 at x = 0',
      expr: '(1 + x)^(1/x)',
      a: 0, xmin: -0.95, xmax: 4,
      tabs: ['limit'],
      domain: { tex: '(-1, 0) \\cup (0, \\infty)', words: 'x > −1 and x ≠ 0 (1/x undefined at 0).', excludedPts: [{ x: 0, reason: 'division by zero in 1/x' }] },
      exactAt: {
        a: 0,
        limit: { left: Math.E, right: Math.E, value: Math.E, exists: true, reason: 'Classic definition of Euler\'s number e ≈ 2.7182818.' },
        continuity: { defined: false, fa: NaN, limExists: true, L: Math.E, type: 'removable', summary: 'Removable discontinuity at x = 0 (hole at (0, e)).' },
        diff: { differentiable: false, left: -Math.E / 2, right: -Math.E / 2, verdict: 'Not differentiable (not continuous)', detail: 'Undefined at x = 0.' }
      }
    },
    {
      id: 'x-squared',
      label: 'x² — Smooth parabola at x = 1',
      expr: 'x^2',
      a: 1, xmin: -4, xmax: 4,
      tabs: ['domain', 'diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ.', excludedPts: [] },
      exactAt: {
        a: 1,
        limit: { left: 1, right: 1, value: 1, exists: true, reason: 'Polynomial: continuous everywhere.' },
        continuity: { defined: true, fa: 1, limExists: true, L: 1, type: 'continuous', summary: 'Continuous at x = 1.' },
        diff: { differentiable: true, value: 2, left: 2, right: 2, verdict: "Differentiable: f'(1) = 2", detail: 'Smooth curve; zooming in reveals a straight line of slope 2.' }
      }
    },
    {
      id: 'abs-x',
      label: '|x| — Sharp corner at x = 0',
      expr: 'abs(x)',
      a: 0, xmin: -4, xmax: 4,
      tabs: ['continuity', 'diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ.', excludedPts: [] },
      exactAt: {
        a: 0,
        limit: { left: 0, right: 0, value: 0, exists: true, reason: 'Both sides approach 0.' },
        continuity: { defined: true, fa: 0, limExists: true, L: 0, type: 'continuous', summary: 'Continuous at x = 0.' },
        diff: { differentiable: false, left: -1, right: 1, verdict: 'Corner (not differentiable)', detail: "Left slope f'₋(0) = −1 ≠ right slope f'₊(0) = +1. Zooming in never straightens a corner." }
      }
    },
    {
      id: 'two-corners',
      label: '|x − 1| + |x + 1| — Flat bottom with two corners',
      expr: 'abs(x - 1) + abs(x + 1)',
      a: 1, xmin: -4, xmax: 4,
      tabs: ['diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ.', excludedPts: [] },
      exactAt: {
        a: 1,
        limit: { left: 2, right: 2, value: 2, exists: true, reason: 'Continuous everywhere.' },
        continuity: { defined: true, fa: 2, limExists: true, L: 2, type: 'continuous', summary: 'Continuous at x = 1.' },
        diff: { differentiable: false, left: 0, right: 2, verdict: 'Corner (not differentiable)', detail: "Left slope is 0, right slope is 2 at x = 1 (also a corner at x = −1)." }
      }
    },
    {
      id: 'cusp-2-3',
      label: 'x^(2/3) — Cusp at x = 0',
      expr: 'x^(2/3)',
      a: 0, xmin: -4, xmax: 4,
      tabs: ['diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ (cube root is real for all x).', excludedPts: [] },
      exactAt: {
        a: 0,
        limit: { left: 0, right: 0, value: 0, exists: true, reason: 'Continuous at x = 0.' },
        continuity: { defined: true, fa: 0, limExists: true, L: 0, type: 'continuous', summary: 'Continuous at x = 0.' },
        diff: { differentiable: false, left: -Infinity, right: Infinity, verdict: 'Cusp (not differentiable)', detail: "Left slope → −∞ and right slope → +∞. Zooming in stays infinitely sharp." }
      }
    },
    {
      id: 'vert-tan-1-3',
      label: 'x^(1/3) — Vertical tangent at x = 0',
      expr: 'x^(1/3)',
      a: 0, xmin: -4, xmax: 4,
      tabs: ['diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ.', excludedPts: [] },
      exactAt: {
        a: 0,
        limit: { left: 0, right: 0, value: 0, exists: true, reason: 'Continuous at x = 0.' },
        continuity: { defined: true, fa: 0, limExists: true, L: 0, type: 'continuous', summary: 'Continuous at x = 0.' },
        diff: { differentiable: false, left: Infinity, right: Infinity, verdict: 'Vertical tangent (not differentiable)', detail: "Both one-sided slopes → +∞, so the tangent line is vertical (x = 0)." }
      }
    },
    {
      id: 'sqrt-abs-x',
      label: 'sqrt(|x|) — Cusp at x = 0',
      expr: 'sqrt(abs(x))',
      a: 0, xmin: -4, xmax: 4,
      tabs: ['diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ.', excludedPts: [] },
      exactAt: {
        a: 0,
        limit: { left: 0, right: 0, value: 0, exists: true, reason: 'Continuous at x = 0.' },
        continuity: { defined: true, fa: 0, limExists: true, L: 0, type: 'continuous', summary: 'Continuous at x = 0.' },
        diff: { differentiable: false, left: -Infinity, right: Infinity, verdict: 'Cusp (not differentiable)', detail: "Left slope → −∞ and right slope → +∞ at x = 0." }
      }
    },
    {
      id: 'x2-sin-inv-x',
      label: 'x²·sin(1/x) — Differentiable at 0, but f\' discontinuous!',
      expr: 'x==0 ? 0 : x^2*sin(1/x)',
      a: 0, xmin: -1, xmax: 1,
      tabs: ['diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ (with f(0) = 0).', excludedPts: [] },
      exactAt: {
        a: 0,
        limit: { left: 0, right: 0, value: 0, exists: true, reason: 'Squeezed between −x² and x².' },
        continuity: { defined: true, fa: 0, limExists: true, L: 0, type: 'continuous', summary: 'Continuous at x = 0.' },
        diff: { differentiable: true, value: 0, left: 0, right: 0, verdict: "Differentiable: f'(0) = 0 (f' not continuous)", detail: "[f(h)−0]/h = h·sin(1/h) → 0, so f'(0) = 0! Yet f'(x) = 2x sin(1/x) − cos(1/x) has no limit at 0." }
      }
    },
    {
      id: 'piecewise-demo',
      label: 'Piecewise: x < 1 ? x² : 3 − x (Jump at x = 1)',
      expr: 'x < 1 ? x^2 : 3 - x',
      a: 1, xmin: -3, xmax: 5,
      tabs: ['limit', 'continuity', 'diff'],
      domain: { tex: '(-\\infty, \\infty)', words: 'All real numbers ℝ.', excludedPts: [] },
      exactAt: {
        a: 1,
        limit: { left: 1, right: 2, value: NaN, exists: false, reason: 'Left piece approaches 1, right piece approaches 2.' },
        continuity: { defined: true, fa: 2, limExists: false, L: NaN, type: 'jump', jumpSize: 1, summary: 'Jump discontinuity at x = 1 (jump size = 1).' },
        diff: { differentiable: false, left: 2, right: -1, verdict: 'Not differentiable (not continuous)', detail: 'Jump discontinuity at x = 1.' }
      }
    }
  ];

  // =========================================================================
  // 3. NUMERICAL ANALYSIS ENGINES (Limits, Domain, Continuity, Derivatives)
  // =========================================================================

  function fmtNum(v, digits = 4) {
    if (v === 'osc') return 'Oscillates';
    if (v === Infinity) return '+∞';
    if (v === -Infinity) return '−∞';
    if (!Number.isFinite(v)) return 'Undefined';
    if (Math.abs(v) < 1e-10) return '0';
    if (Math.abs(v - Math.E) < 1e-4) return `e ≈ ${v.toFixed(4)}`;
    if (Math.abs(v - Math.round(v)) < 1e-7) return String(Math.round(v));
    return Number(v.toFixed(digits)).toString();
  }

  function renderTex(el, tex) {
    if (!el) return;
    if (window.katex) {
      try {
        window.katex.render(tex, el, { throwOnError: false, displayMode: false });
        return;
      } catch (_) {}
    }
    el.textContent = tex;
  }

  // Numerical one-sided limit using h = 10^-1 ... 10^-6 with oscillation & cancellation guard
  function estimateOneSidedLimit(fn, a, dir) {
    const hs = [1e-1, 3e-2, 1e-2, 3e-3, 1e-3, 3e-4, 1e-4, 3e-5, 1e-5, 1e-6];
    const vals = [];
    for (const h of hs) {
      const y = fn(a + dir * h);
      vals.push(y);
    }
    const finite = vals.filter(Number.isFinite);
    if (finite.length < 3) return { status: 'dne', value: NaN };

    // Check blow-up
    const tail = finite.slice(-4);
    const absTail = tail.map(Math.abs);
    if (absTail[absTail.length - 1] > 1e3 && absTail[absTail.length - 1] > absTail[0] * 3) {
      const allPos = tail.every((v) => v > 0);
      const allNeg = tail.every((v) => v < 0);
      if (allPos) return { status: 'inf', value: Infinity };
      if (allNeg) return { status: 'inf', value: -Infinity };
    }

    // Check oscillation by dense probing in [a + dir*1e-4, a + dir*0.08]
    const probe = [];
    for (let i = 1; i <= 40; i++) {
      const h = 0.08 / i;
      const y = fn(a + dir * h);
      if (Number.isFinite(y)) probe.push(y);
    }
    if (probe.length > 10) {
      let signFlips = 0;
      let pMin = Infinity, pMax = -Infinity;
      for (let i = 0; i < probe.length; i++) {
        pMin = Math.min(pMin, probe[i]);
        pMax = Math.max(pMax, probe[i]);
        if (i >= 2) {
          const d1 = probe[i - 1] - probe[i - 2];
          const d2 = probe[i] - probe[i - 1];
          if (d1 * d2 < -1e-6) signFlips++;
        }
      }
      if (signFlips >= 8 && (pMax - pMin) > 0.25 && Math.abs(pMax) < 50) {
        return { status: 'osc', value: 'osc' };
      }
    }

    // Stop shrinking h if catastrophic cancellation increases diff
    let best = finite[finite.length - 1];
    let bestDiff = Infinity;
    for (let i = 2; i < finite.length; i++) {
      const d = Math.abs(finite[i] - finite[i - 1]);
      if (d < bestDiff) {
        bestDiff = d;
        best = finite[i];
      } else if (d > bestDiff * 10 && bestDiff < 1e-4) {
        break; // cancellation started
      }
    }
    if (bestDiff > 0.15) {
      return { status: 'osc', value: 'osc' };
    }
    return { status: 'finite', value: best };
  }

  function analyzeLimit(compiled, a, activePreset) {
    if (activePreset && activePreset.exactAt && Math.abs(a - activePreset.exactAt.a) < 1e-6) {
      return { ...activePreset.exactAt.limit, isExact: true };
    }
    const L = estimateOneSidedLimit(compiled.fn, a, -1);
    const R = estimateOneSidedLimit(compiled.fn, a, +1);

    if (L.status === 'osc' || R.status === 'osc') {
      return { left: L.value, right: R.value, value: NaN, exists: false, reason: 'Oscillates without settling to a single value (numerical estimate).', isExact: false };
    }
    if (L.status === 'inf' || R.status === 'inf') {
      return {
        left: L.value, right: R.value,
        value: L.value === R.value ? L.value : NaN,
        exists: false,
        reason: 'Grows without bound (→ ±∞); finite limit does not exist (numerical estimate).',
        isExact: false
      };
    }
    if (L.status === 'finite' && R.status === 'finite') {
      if (Math.abs(L.value - R.value) < 1e-2) {
        const avg = (L.value + R.value) / 2;
        return { left: L.value, right: R.value, value: avg, exists: true, reason: 'Left and right limits agree (numerical estimate).', isExact: false };
      }
      return { left: L.value, right: R.value, value: NaN, exists: false, reason: 'Left limit ≠ Right limit (numerical estimate).', isExact: false };
    }
    return { left: L.value, right: R.value, value: NaN, exists: false, reason: 'Function is not defined on both sides of a (numerical estimate).', isExact: false };
  }

  function analyzeContinuity(compiled, a, limInfo, activePreset) {
    if (activePreset && activePreset.exactAt && Math.abs(a - activePreset.exactAt.a) < 1e-6) {
      return { ...activePreset.exactAt.continuity, isExact: true };
    }
    const fa = compiled.fn(a);
    const defined = Number.isFinite(fa);
    const limExists = limInfo.exists && Number.isFinite(limInfo.value);

    if (defined && limExists && Math.abs(fa - limInfo.value) < 1e-2) {
      return { defined, fa, limExists, L: limInfo.value, type: 'continuous', summary: `Continuous at x = ${fmtNum(a, 3)} (numerical estimate).`, isExact: false };
    }
    if (limExists) {
      return { defined, fa, limExists, L: limInfo.value, type: 'removable', summary: `Removable discontinuity at x = ${fmtNum(a, 3)}: limit is ${fmtNum(limInfo.value, 3)}.`, isExact: false };
    }
    if (limInfo.left === 'osc' || limInfo.right === 'osc') {
      return { defined, fa, limExists: false, L: NaN, type: 'oscillatory', summary: `Oscillatory discontinuity at x = ${fmtNum(a, 3)}.`, isExact: false };
    }
    if (!Number.isFinite(limInfo.left) && typeof limInfo.left === 'number' && Math.abs(limInfo.left) === Infinity ||
        !Number.isFinite(limInfo.right) && typeof limInfo.right === 'number' && Math.abs(limInfo.right) === Infinity) {
      return { defined, fa, limExists: false, L: NaN, type: 'infinite', summary: `Infinite discontinuity at x = ${fmtNum(a, 3)}.`, isExact: false };
    }
    if (Number.isFinite(limInfo.left) && Number.isFinite(limInfo.right)) {
      const jumpSize = Math.abs(limInfo.right - limInfo.left);
      return { defined, fa, limExists: false, L: NaN, type: 'jump', jumpSize, summary: `Jump discontinuity at x = ${fmtNum(a, 3)} (jump size ≈ ${fmtNum(jumpSize, 3)}).`, isExact: false };
    }
    return { defined, fa, limExists: false, L: NaN, type: 'discontinuous', summary: `Discontinuous at x = ${fmtNum(a, 3)}.`, isExact: false };
  }

  function analyzeDifferentiability(compiled, a, contInfo, activePreset) {
    if (activePreset && activePreset.exactAt && Math.abs(a - activePreset.exactAt.a) < 1e-6) {
      return { ...activePreset.exactAt.diff, isExact: true };
    }
    if (contInfo.type !== 'continuous') {
      return {
        differentiable: false, left: NaN, right: NaN,
        verdict: 'Not differentiable (not continuous)',
        detail: 'Since f is not continuous at x = a, it cannot be differentiable there.',
        isExact: false
      };
    }
    const fa = compiled.fn(a);
    const dq = (h) => (compiled.fn(a + h) - fa) / h;
    const L = estimateOneSidedLimit((x) => dq(x - a), a, -1);
    const R = estimateOneSidedLimit((x) => dq(x - a), a, +1);

    if (L.status === 'osc' || R.status === 'osc') {
      return { differentiable: false, left: 'osc', right: 'osc', verdict: 'Not differentiable (oscillating slope)', detail: 'Difference quotient oscillates as h → 0 (numerical estimate).', isExact: false };
    }
    if (L.status === 'inf' && R.status === 'inf') {
      if (L.value === R.value) {
        return { differentiable: false, left: L.value, right: R.value, verdict: 'Vertical tangent (not differentiable)', detail: 'Both one-sided slopes diverge to the same infinity.', isExact: false };
      }
      return { differentiable: false, left: L.value, right: R.value, verdict: 'Cusp (not differentiable)', detail: 'One-sided slopes diverge to opposite infinities.', isExact: false };
    }
    if (L.status === 'finite' && R.status === 'finite') {
      if (Math.abs(L.value - R.value) < 5e-2) {
        const val = (L.value + R.value) / 2;
        return { differentiable: true, value: val, left: L.value, right: R.value, verdict: `Differentiable: f'(${fmtNum(a, 2)}) ≈ ${fmtNum(val, 4)}`, detail: 'Left and right derivatives match (numerical estimate).', isExact: false };
      }
      return { differentiable: false, left: L.value, right: R.value, verdict: 'Corner (not differentiable)', detail: `Left slope (${fmtNum(L.value, 3)}) ≠ right slope (${fmtNum(R.value, 3)}).`, isExact: false };
    }
    return { differentiable: false, left: L.value, right: R.value, verdict: 'Not differentiable', detail: 'One-sided derivative does not exist finitely (numerical estimate).', isExact: false };
  }

  // Estimate domain on [xmin, xmax] with bisection endpoint refinement
  function estimateDomain(compiled, xmin, xmax, activePreset) {
    if (activePreset && activePreset.domain) {
      return { ...activePreset.domain, isExact: true };
    }
    const N = 1200;
    const step = (xmax - xmin) / N;
    const def = [];
    for (let i = 0; i <= N; i++) {
      const x = xmin + i * step;
      def.push(Number.isFinite(compiled.fn(x)));
    }
    // Bisection helper
    function bisectEdge(xA, xB, aDef) {
      let lo = xA, hi = xB;
      for (let k = 0; k < 28; k++) {
        const mid = 0.5 * (lo + hi);
        const mDef = Number.isFinite(compiled.fn(mid));
        if (mDef === aDef) lo = mid;
        else hi = mid;
      }
      return 0.5 * (lo + hi);
    }

    const intervals = [];
    const excludedPts = [];
    let inInt = def[0];
    let start = xmin;

    for (let i = 1; i <= N; i++) {
      if (def[i] && !inInt) {
        start = bisectEdge(xmin + (i - 1) * step, xmin + i * step, false);
        inInt = true;
      } else if (!def[i] && inInt) {
        const end = bisectEdge(xmin + (i - 1) * step, xmin + i * step, true);
        intervals.push([start, end]);
        inInt = false;
      }
    }
    if (inInt) intervals.push([start, xmax]);

    // Also check isolated point exclusions (like 1/(x-1) or (x^2-1)/(x-1)) by probing integer/half-integer & sign-flips
    const merged = [];
    for (const iv of intervals) {
      if (merged.length && Math.abs(iv[0] - merged[merged.length - 1][1]) < step * 1.6) {
        const mid = 0.5 * (iv[0] + merged[merged.length - 1][1]);
        const det = compiled.fnDetailed(mid);
        if (!Number.isFinite(det.val)) {
          excludedPts.push({ x: mid, reason: det.reason || 'undefined point' });
          merged.push(iv);
        } else {
          merged[merged.length - 1][1] = iv[1];
        }
      } else {
        merged.push(iv);
      }
    }

    if (merged.length === 0) {
      return { tex: '\\varnothing', words: 'No real values found in the current view window (estimated).', excludedPts, isExact: false };
    }
    const fmtEnd = (v, isLeft) => {
      if (isLeft && Math.abs(v - xmin) < step) return '-\\infty';
      if (!isLeft && Math.abs(v - xmax) < step) return '\\infty';
      return fmtNum(v, 2);
    };
    const parts = merged.map(([l, r]) => {
      const lInf = Math.abs(l - xmin) < step;
      const rInf = Math.abs(r - xmax) < step;
      const lOpen = lInf || !Number.isFinite(compiled.fn(l));
      const rOpen = rInf || !Number.isFinite(compiled.fn(r));
      return `${lOpen ? '(' : '['}${fmtEnd(l, true)},\\, ${fmtEnd(r, false)}${rOpen ? ')' : ']'}`;
    });
    return {
      tex: parts.join(' \\cup '),
      words: `Estimated over [${xmin}, ${xmax}] via dense sampling and bisection refinement.`,
      excludedPts,
      isExact: false
    };
  }

  // =========================================================================
  // 4. ADAPTIVE SAMPLING & DISCONTINUITY-SAFE CURVE BUILDER
  // =========================================================================

  function sampleCurve(compiled, xmin, xmax, focusA, clipLimit = null, restrict = null) {
    const xs = [];
    const baseN = 800;
    const dx = (xmax - xmin) / baseN;
    for (let i = 0; i <= baseN; i++) xs.push(xmin + i * dx);

    // Adaptive cluster near focusA
    if (Number.isFinite(focusA) && focusA >= xmin && focusA <= xmax) {
      const span = (xmax - xmin) * 0.08;
      for (let k = 1; k <= 30; k++) {
        const d = span * Math.pow(0.75, k);
        if (focusA - d >= xmin) xs.push(focusA - d);
        if (focusA + d <= xmax) xs.push(focusA + d);
      }
    }
    xs.sort((u, v) => u - v);

    // Evaluate
    const rawY = xs.map((x) => {
      if (restrict && (x < restrict[0] || x > restrict[1])) return NaN;
      return compiled.fn(x);
    });

    // Compute robust y-clip threshold if not given
    const finiteAbs = rawY.filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b);
    let clip = clipLimit;
    if (!clip) {
      if (finiteAbs.length === 0) clip = 10;
      else {
        const p95 = finiteAbs[Math.floor(finiteAbs.length * 0.95)] || 5;
        clip = Math.max(8, Math.min(30, p95 * 2.8));
      }
    }

    let wasClipped = false;
    const plotX = [];
    const plotY = [];
    const discontinuities = [];

    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      let y = rawY[i];
      if (!Number.isFinite(y)) {
        plotX.push(x);
        plotY.push(null);
        continue;
      }
      if (Math.abs(y) > clip) {
        wasClipped = true;
        plotX.push(x);
        plotY.push(null);
        continue;
      }
      if (plotY.length > 0 && plotY[plotY.length - 1] !== null) {
        const prevY = plotY[plotY.length - 1];
        const prevX = plotX[plotX.length - 1];
        const stepX = Math.max(1e-9, x - prevX);
        const jumpY = Math.abs(y - prevY);
        const slope = jumpY / stepX;
        // Break line on jump discontinuities or vertical asymptotes
        const midY = compiled.fn(0.5 * (prevX + x));
        const midBad = !Number.isFinite(midY) || Math.abs(midY) > clip;
        const isJump = jumpY > 0.35 && slope > 40 && (midBad || Math.abs(midY - 0.5 * (prevY + y)) > jumpY * 0.35);
        if (isJump || (jumpY > clip * 0.65 && prevY * y < 0)) {
          plotX.push(null);
          plotY.push(null);
          discontinuities.push(0.5 * (prevX + x));
        }
      }
      plotX.push(x);
      plotY.push(y);
    }

    // Deduplicate discontinuities
    const uniqueDisc = [];
    for (const d of discontinuities) {
      if (!uniqueDisc.length || Math.abs(d - uniqueDisc[uniqueDisc.length - 1]) > (xmax - xmin) * 0.015) {
        uniqueDisc.push(d);
      }
    }

    // Compute nice yRange
    const validY = plotY.filter((v) => v !== null && Number.isFinite(v));
    let yMin = -5, yMax = 5;
    if (validY.length > 0) {
      const minV = Math.min(...validY);
      const maxV = Math.max(...validY);
      const pad = Math.max(1, (maxV - minV) * 0.18);
      yMin = minV - pad;
      yMax = maxV + pad;
    }

    return { plotX, plotY, wasClipped, clip, yRange: [yMin, yMax], discontinuities: uniqueDisc };
  }

  // =========================================================================
  // 5. APPLICATION STATE & PLOTLY THEME HELPERS
  // =========================================================================

  const state = {
    expr: '(x^2 - 1)/(x - 1)',
    compiled: null,
    activePreset: PRESETS[0],
    a: 1,
    xmin: -4,
    xmax: 5,
    tab: 'domain',
    dark: false,
    presentation: false,
    // Domain shrink
    shrinkEnabled: false,
    shrinkP: -4,
    shrinkQ: 5,
    // Limit tab
    eps: 0.5,
    delta: 0.4,
    edEnabled: true,
    misplacedDot: false,
    limitAnimId: null,
    limitZoomRange: null,
    // Continuity tab
    repairY: 0,
    paramKEnabled: false,
    paramK: 1,
    ivtEnabled: false,
    ivtN: 0,
    pencilAnimId: null,
    // Diff tab
    diffH: 1.0,
    diffZoomLevel: 0, // 0=1x, 1=10x, 2=100x, 3=1000x
    showDerivGraph: true,
    diffParamEnabled: false,
    diffP: 1.0,
    diffQ: 0.0,
    diffAnimId: null,
    // Build tab
    buildStory: 0,
    buildStep: 0,
    // Challenge tab
    chRound: [],
    chIdx: 0,
    chScore: 0,
    chStreak: 0,
    chBest: 0,
    chTimerOn: false,
    chSeconds: 60,
    chTimerId: null,
    chAnswered: false,
    chClickedPts: [],
    chSliderVal: 0.5,
  };

  function getThemeColors() {
    if (state.dark) {
      return {
        paper: '#171e2e',
        plot: '#111827',
        grid: '#2c3755',
        zero: '#475569',
        text: '#e6eaf2',
        curve: '#a78bfa',
        blue: '#60a5fa',
        red: '#f87171',
        green: '#4ade80',
        amber: '#fbbf24',
      };
    }
    return {
      paper: '#ffffff',
      plot: '#ffffff',
      grid: '#e9ecef',
      zero: '#94a3b8',
      text: '#212529',
      curve: '#6741d9',
      blue: '#2563eb',
      red: '#dc2626',
      green: '#16a34a',
      amber: '#d97706',
    };
  }

  function baseLayout(xRange, yRange, shapes = [], annotations = []) {
    const c = getThemeColors();
    return {
      paper_bgcolor: c.paper,
      plot_bgcolor: c.plot,
      font: { color: c.text, family: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' },
      margin: { l: 48, r: 20, t: 18, b: 40 },
      xaxis: {
        range: xRange,
        gridcolor: c.grid,
        zerolinecolor: c.zero,
        zerolinewidth: 1.5,
        title: 'x'
      },
      yaxis: {
        range: yRange,
        gridcolor: c.grid,
        zerolinecolor: c.zero,
        zerolinewidth: 1.5,
        title: 'y'
      },
      showlegend: false,
      hovermode: 'closest',
      shapes,
      annotations
    };
  }

  function verticalALineShape(aVal, yRange) {
    const c = getThemeColors();
    return {
      type: 'line',
      x0: aVal, x1: aVal,
      y0: yRange[0], y1: yRange[1],
      line: { color: c.amber, width: 2.5, dash: 'dash' },
      editable: true
    };
  }

  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // Bind draggable vertical amber line on any Plotly plot
  function bindDraggableLine(plotId) {
    const el = document.getElementById(plotId);
    if (!el || el._dragBound) return;
    el._dragBound = true;
    el.on('plotly_relayout', (ev) => {
      if (ev && ev['shapes[0].x0'] !== undefined) {
        const newA = Number(ev['shapes[0].x0']);
        if (Number.isFinite(newA) && Math.abs(newA - state.a) > 1e-4) {
          setPointA(Number(newA.toFixed(2)));
        }
      }
    });
  }

  // =========================================================================
  // 6. TAB 1 — DOMAIN
  // =========================================================================

  function renderDomainTab() {
    if (!window.Plotly || !state.compiled) return;
    const c = getThemeColors();
    const restrict = state.shrinkEnabled ? [Math.min(state.shrinkP, state.shrinkQ), Math.max(state.shrinkP, state.shrinkQ)] : null;
    const sampled = sampleCurve(state.compiled, state.xmin, state.xmax, state.a, null, restrict);

    document.getElementById('domain-clip-note').classList.toggle('visible', sampled.wasClipped);

    const dom = estimateDomain(state.compiled, state.xmin, state.xmax, state.activePreset);
    const badge = document.getElementById('domain-badge');
    badge.textContent = dom.isExact ? 'Exact' : 'Estimated';
    badge.className = `badge ${dom.isExact ? 'badge-exact' : 'badge-est'}`;
    renderTex(document.getElementById('domain-interval-tex'), dom.tex);
    document.getElementById('domain-words').textContent = dom.words;

    const traces = [];
    // If shrunk, draw full ghost curve faintly
    if (restrict) {
      const ghost = sampleCurve(state.compiled, state.xmin, state.xmax, state.a, sampled.clip, null);
      traces.push({
        x: ghost.plotX, y: ghost.plotY, mode: 'lines',
        line: { color: c.zero, width: 1.5, dash: 'dot' }, hoverinfo: 'skip'
      });
    }
    traces.push({
      x: sampled.plotX, y: sampled.plotY, mode: 'lines',
      line: { color: c.curve, width: 3 }, name: 'f(x)'
    });

    // Open circles at removable holes / excluded points
    const holeX = [], holeY = [];
    for (const ep of (dom.excludedPts || [])) {
      if (ep.x >= state.xmin && ep.x <= state.xmax) {
        const lVal = estimateOneSidedLimit(state.compiled.fn, ep.x, -1);
        const rVal = estimateOneSidedLimit(state.compiled.fn, ep.x, 1);
        if (lVal.status === 'finite' && rVal.status === 'finite' && Math.abs(lVal.value - rVal.value) < 0.1) {
          holeX.push(ep.x);
          holeY.push(0.5 * (lVal.value + rVal.value));
        }
      }
    }
    if (holeX.length) {
      traces.push({
        x: holeX, y: holeY, mode: 'markers',
        marker: { symbol: 'circle-open', size: 11, color: c.curve, line: { width: 3, color: c.curve } },
        hovertemplate: 'Hole at (%{x:.2f}, %{y:.2f})<extra></extra>'
      });
    }

    const shapes = [verticalALineShape(state.a, sampled.yRange)];
    if (restrict) {
      shapes.push({
        type: 'rect', x0: restrict[0], x1: restrict[1],
        y0: sampled.yRange[0], y1: sampled.yRange[1],
        fillcolor: 'rgba(22, 163, 74, 0.08)', line: { color: c.green, width: 1.5, dash: 'dot' },
        editable: false
      });
    }

    const layout = baseLayout([state.xmin, state.xmax], sampled.yRange, shapes);
    Plotly.react('plot-domain', traces, layout, { responsive: true, edits: { shapePosition: true }, displaylogo: false });
    bindDraggableLine('plot-domain');

    drawDomainStrip(dom);

    // One-to-one check when shrunk
    const shrinkStatus = document.getElementById('shrink-status');
    if (restrict) {
      const mono = checkMonotonicOn(state.compiled.fn, restrict[0], restrict[1]);
      shrinkStatus.innerHTML = mono
        ? `<span style="color:var(--ok-green);font-weight:700;">✓ On [${restrict[0].toFixed(1)}, ${restrict[1].toFixed(1)}], f appears monotonic (one-to-one)!</span>`
        : `Clipped to [${restrict[0].toFixed(1)}, ${restrict[1].toFixed(1)}] (not monotonic on this interval).`;
    } else {
      shrinkStatus.textContent = '';
    }
  }

  function checkMonotonicOn(fn, p, q) {
    if (q - p < 0.05) return false;
    let inc = true, dec = true;
    let prev = NaN;
    for (let i = 0; i <= 80; i++) {
      const y = fn(p + (q - p) * (i / 80));
      if (!Number.isFinite(y)) return false;
      if (Number.isFinite(prev)) {
        if (y < prev - 1e-6) inc = false;
        if (y > prev + 1e-6) dec = false;
      }
      prev = y;
    }
    return inc || dec;
  }

  function drawDomainStrip(dom) {
    const canvas = document.getElementById('domain-strip-canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width || 600));
    const h = 36;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const c = getThemeColors();
    ctx.clearRect(0, 0, w, h);

    // Sample pixel by pixel
    for (let px = 0; px < w; px++) {
      const x = state.xmin + (px / (w - 1)) * (state.xmax - state.xmin);
      const y = state.compiled.fn(x);
      ctx.fillStyle = Number.isFinite(y) ? c.green : c.red;
      ctx.fillRect(px, 10, 1.5, 16);
    }

    // Draw open circles for isolated excluded points
    for (const ep of (dom.excludedPts || [])) {
      if (ep.x >= state.xmin && ep.x <= state.xmax) {
        const px = ((ep.x - state.xmin) / (state.xmax - state.xmin)) * w;
        ctx.beginPath();
        ctx.arc(px, 18, 7, 0, Math.PI * 2);
        ctx.fillStyle = c.paper;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = c.red;
        ctx.stroke();
      }
    }

    // Amber marker for current point a
    if (state.a >= state.xmin && state.a <= state.xmax) {
      const pa = ((state.a - state.xmin) / (state.xmax - state.xmin)) * w;
      ctx.fillStyle = c.amber;
      ctx.fillRect(pa - 1.5, 2, 3, h - 4);
    }
  }

  // =========================================================================
  // 7. TAB 2 — LIMIT
  // =========================================================================

  function renderLimitTab(walkerOffset = null, revealRows = 4) {
    if (!window.Plotly || !state.compiled) return;
    const c = getThemeColors();
    const lim = analyzeLimit(state.compiled, state.a, state.activePreset);

    // Badge & readouts
    const badge = document.getElementById('limit-badge');
    badge.textContent = lim.isExact ? 'Exact' : 'Numerical estimate';
    badge.className = `badge ${lim.isExact ? 'badge-exact' : 'badge-est'}`;
    document.getElementById('limit-left-val').textContent = fmtNum(lim.left, 4);
    document.getElementById('limit-right-val').textContent = fmtNum(lim.right, 4);
    document.getElementById('limit-both-val').textContent = lim.exists ? fmtNum(lim.value, 4) : 'Does Not Exist';
    document.getElementById('limit-reason').textContent = lim.reason;

    const squeezeNote = document.getElementById('limit-squeeze-note');
    const isSqueeze = state.activePreset && state.activePreset.squeeze;
    if (isSqueeze) {
      squeezeNote.style.display = 'block';
      squeezeNote.innerHTML = '📐 <strong>Squeeze Theorem:</strong> Dashed curves show y = |x| and y = −|x| pinching x·sin(1/x) to 0.';
    } else {
      squeezeNote.style.display = 'none';
    }

    // Approach table
    const hs = [0.1, 0.01, 0.001, 0.0001];
    const tbody = document.getElementById('limit-table-body');
    tbody.innerHTML = '';
    hs.forEach((h, idx) => {
      const tr = document.createElement('tr');
      if (idx < revealRows) {
        const xl = state.a - h;
        const xr = state.a + h;
        const yl = state.compiled.fn(xl);
        const yr = state.compiled.fn(xr);
        tr.innerHTML = `<td class="col-left">${xl.toFixed(4)}</td><td class="col-left">${fmtNum(yl, 5)}</td><td class="col-right">${xr.toFixed(4)}</td><td class="col-right">${fmtNum(yr, 5)}</td>`;
      } else {
        tr.innerHTML = `<td class="col-left">…</td><td class="col-left">…</td><td class="col-right">…</td><td class="col-right">…</td>`;
      }
      tbody.appendChild(tr);
    });

    // Plot curve
    const xView = state.limitZoomRange ? state.limitZoomRange.x : [state.xmin, state.xmax];
    const sampled = sampleCurve(state.compiled, xView[0], xView[1], state.a);
    const yView = state.limitZoomRange ? state.limitZoomRange.y : sampled.yRange;
    document.getElementById('limit-clip-note').classList.toggle('visible', sampled.wasClipped);

    const traces = [
      { x: sampled.plotX, y: sampled.plotY, mode: 'lines', line: { color: c.curve, width: 3 }, name: 'f(x)' }
    ];

    // Squeeze Theorem envelope y = |x| and y = -|x|
    if (isSqueeze) {
      const sx = [xView[0], 0, xView[1]];
      traces.push({ x: sx, y: sx.map(Math.abs), mode: 'lines', line: { color: c.green, width: 2, dash: 'dash' }, hoverinfo: 'skip' });
      traces.push({ x: sx, y: sx.map((v) => -Math.abs(v)), mode: 'lines', line: { color: c.green, width: 2, dash: 'dash' }, hoverinfo: 'skip' });
    }

    const shapes = [verticalALineShape(state.a, yView)];

    // Epsilon-Delta Game
    const edStatus = document.getElementById('ed-status');
    if (state.edEnabled && lim.exists && Number.isFinite(lim.value)) {
      const L = lim.value;
      const eps = state.eps;
      const delta = state.delta;
      // Horizontal ε band
      shapes.push({
        type: 'rect', x0: xView[0], x1: xView[1], y0: L - eps, y1: L + eps,
        fillcolor: 'rgba(22, 163, 74, 0.12)', line: { color: c.green, width: 1.5, dash: 'dot' }, editable: false
      });
      // Vertical δ band
      shapes.push({
        type: 'rect', x0: state.a - delta, x1: state.a + delta, y0: yView[0], y1: yView[1],
        fillcolor: 'rgba(217, 119, 6, 0.10)', line: { color: c.amber, width: 1.5, dash: 'dot' }, editable: false
      });

      // Check points inside (a - delta, a + delta) \ {a}
      const inX = [], inY = [], outX = [], outY = [];
      let allInside = true;
      const checks = 160;
      for (let i = 0; i <= checks; i++) {
        const x = (state.a - delta) + (2 * delta) * (i / checks);
        if (Math.abs(x - state.a) < 1e-6) continue;
        const y = state.compiled.fn(x);
        if (!Number.isFinite(y) || Math.abs(y - L) > eps) {
          allInside = false;
          if (Number.isFinite(y) && Math.abs(y) <= sampled.clip) {
            outX.push(x); outY.push(y);
          }
        } else {
          inX.push(x); inY.push(y);
        }
      }
      if (inX.length) traces.push({ x: inX, y: inY, mode: 'markers', marker: { color: c.green, size: 5 }, hoverinfo: 'skip' });
      if (outX.length) traces.push({ x: outX, y: outY, mode: 'markers', marker: { color: c.red, size: 6 }, hoverinfo: 'skip' });

      edStatus.className = `status-pill ${allInside ? 'status-ok' : 'status-fail'}`;
      edStatus.textContent = allInside
        ? `✓ This δ = ${delta.toFixed(2)} works for ε = ${eps.toFixed(2)}!`
        : `✗ Curve escapes L ± ε inside a ± δ — try a smaller δ!`;
    } else if (state.edEnabled) {
      edStatus.className = 'status-pill status-warn';
      edStatus.textContent = 'No finite limit L exists here, so no δ can trap f(x) in an ε-band.';
    } else {
      edStatus.className = 'status-pill status-warn';
      edStatus.textContent = 'Enable "Show bands" to play the ε–δ game.';
    }

    // Hole at (a, L) and optional misplaced dot at x = a
    const fa = state.compiled.fn(state.a);
    if (lim.exists && Number.isFinite(lim.value)) {
      if (!Number.isFinite(fa) || state.misplacedDot || Math.abs(fa - lim.value) > 1e-2) {
        traces.push({
          x: [state.a], y: [lim.value], mode: 'markers',
          marker: { symbol: 'circle-open', size: 12, color: c.curve, line: { width: 3, color: c.curve } },
          hovertemplate: `Limit L = ${fmtNum(lim.value, 3)}<extra></extra>`
        });
      }
      if (state.misplacedDot) {
        const fakeY = lim.value + (yView[1] - yView[0]) * 0.22;
        traces.push({
          x: [state.a], y: [fakeY], mode: 'markers',
          marker: { symbol: 'circle', size: 11, color: c.amber, line: { width: 2, color: '#fff' } },
          hovertemplate: `Misplaced f(a) = ${fmtNum(fakeY, 2)} (does NOT change the limit!)<extra></extra>`
        });
      }
    }

    // Approach Walkers + y-axis projection markers
    const off = walkerOffset !== null ? walkerOffset : Math.min(1.2, (xView[1] - xView[0]) * 0.18);
    const xl = state.a - off;
    const xr = state.a + off;
    const yl = state.compiled.fn(xl);
    const yr = state.compiled.fn(xr);
    if (Number.isFinite(yl) && Math.abs(yl) <= sampled.clip) {
      traces.push({ x: [xl], y: [yl], mode: 'markers', marker: { color: c.blue, size: 13, line: { width: 2, color: '#fff' } }, hovertemplate: 'Left walker (%{x:.3f}, %{y:.3f})<extra></extra>' });
      traces.push({ x: [xView[0]], y: [yl], mode: 'markers', marker: { symbol: 'triangle-right', color: c.blue, size: 13 }, hoverinfo: 'skip' });
      shapes.push({ type: 'line', x0: xView[0], x1: xl, y0: yl, y1: yl, line: { color: c.blue, width: 1.5, dash: 'dot' }, editable: false });
    }
    if (Number.isFinite(yr) && Math.abs(yr) <= sampled.clip) {
      traces.push({ x: [xr], y: [yr], mode: 'markers', marker: { color: c.red, size: 13, line: { width: 2, color: '#fff' } }, hovertemplate: 'Right walker (%{x:.3f}, %{y:.3f})<extra></extra>' });
      traces.push({ x: [xView[0]], y: [yr], mode: 'markers', marker: { symbol: 'triangle-right', color: c.red, size: 13 }, hoverinfo: 'skip' });
      shapes.push({ type: 'line', x0: xView[0], x1: xr, y0: yr, y1: yr, line: { color: c.red, width: 1.5, dash: 'dot' }, editable: false });
    }

    const layout = baseLayout(xView, yView, shapes);
    Plotly.react('plot-limit', traces, layout, { responsive: true, edits: { shapePosition: true }, displaylogo: false });
    bindDraggableLine('plot-limit');
  }

  function autoFindDelta() {
    const lim = analyzeLimit(state.compiled, state.a, state.activePreset);
    if (!lim.exists || !Number.isFinite(lim.value)) {
      showToast('No finite limit at this point a.');
      return;
    }
    const L = lim.value;
    const eps = state.eps;
    let d = 2.0;
    while (d > 0.01) {
      let ok = true;
      for (let i = 1; i <= 80; i++) {
        const t = (i / 80) * d;
        const y1 = state.compiled.fn(state.a - t);
        const y2 = state.compiled.fn(state.a + t);
        if (!Number.isFinite(y1) || !Number.isFinite(y2) || Math.abs(y1 - L) > eps || Math.abs(y2 - L) > eps) {
          ok = false;
          break;
        }
      }
      if (ok) break;
      d = Number((d * 0.82).toFixed(2));
    }
    state.delta = Math.max(0.01, d);
    document.getElementById('ed-delta').value = state.delta;
    document.getElementById('ed-delta-val').textContent = state.delta.toFixed(2);
    renderLimitTab();
  }

  function startLimitAnimation() {
    if (state.limitAnimId) {
      cancelAnimationFrame(state.limitAnimId);
      state.limitAnimId = null;
      document.getElementById('btn-limit-animate').textContent = '▶ Animate Walkers';
      return;
    }
    document.getElementById('btn-limit-animate').textContent = '⏹ Stop';
    const speed = parseFloat(document.getElementById('limit-speed').value) || 1;
    const duration = 3600 / speed;
    const startOff = Math.min(1.8, (state.xmax - state.xmin) * 0.25);
    const t0 = performance.now();

    function frame(now) {
      const p = Math.min(1, (now - t0) / duration);
      // Exponentially approach 0
      const off = startOff * Math.pow(0.0005, p);
      const rows = p < 0.25 ? 1 : p < 0.5 ? 2 : p < 0.75 ? 3 : 4;
      renderLimitTab(off, rows);
      if (p < 1) {
        state.limitAnimId = requestAnimationFrame(frame);
      } else {
        state.limitAnimId = null;
        document.getElementById('btn-limit-animate').textContent = '▶ Animate Walkers';
      }
    }
    state.limitAnimId = requestAnimationFrame(frame);
  }

  function animateZoomTowardA() {
    const lim = analyzeLimit(state.compiled, state.a, state.activePreset);
    const centerY = lim.exists && Number.isFinite(lim.value) ? lim.value : (Number.isFinite(state.compiled.fn(state.a)) ? state.compiled.fn(state.a) : 0);
    const startX = state.limitZoomRange ? state.limitZoomRange.x : [state.xmin, state.xmax];
    const halfX = Math.max(0.02, (startX[1] - startX[0]) * 0.14);
    const targetX = [state.a - halfX, state.a + halfX];
    const targetY = [centerY - Math.max(0.15, halfX * 1.4), centerY + Math.max(0.15, halfX * 1.4)];
    const startY = state.limitZoomRange ? state.limitZoomRange.y : [centerY - 4, centerY + 4];
    const t0 = performance.now();
    const dur = 650;

    function step(now) {
      const t = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - t, 3);
      state.limitZoomRange = {
        x: [startX[0] + (targetX[0] - startX[0]) * ease, startX[1] + (targetX[1] - startX[1]) * ease],
        y: [startY[0] + (targetY[0] - startY[0]) * ease, startY[1] + (targetY[1] - startY[1]) * ease]
      };
      renderLimitTab();
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // =========================================================================
  // 8. TAB 3 — CONTINUITY
  // =========================================================================

  function renderContinuityTab(pencilX = null) {
    if (!window.Plotly || !state.compiled) return;
    const c = getThemeColors();

    // If Parameter-Matching (k) mode is active, override compiled function temporarily
    let activeCompiled = state.compiled;
    let activeA = state.a;
    let activePreset = state.activePreset;
    if (state.paramKEnabled) {
      activeCompiled = compileFunction(`x < 2 ? ${state.paramK}*x + 1 : x^2`);
      activeA = 2;
      activePreset = null;
      const joined = Math.abs(state.paramK - 1.5) < 0.04;
      const st = document.getElementById('param-k-status');
      st.innerHTML = joined
        ? `<div class="status-pill status-ok">🎉 Pieces join! Left: 2k + 1 = 4 ⇒ k = 3/2 = 1.5</div>`
        : `Left limit at 2 is <strong>${(2 * state.paramK + 1).toFixed(2)}</strong>, right limit is <strong>4.00</strong>. Solve 2k + 1 = 4.`;
    }

    const lim = analyzeLimit(activeCompiled, activeA, activePreset);
    const cont = analyzeContinuity(activeCompiled, activeA, lim, activePreset);

    // Three-light checklist
    const badge = document.getElementById('cont-badge');
    badge.textContent = cont.isExact ? 'Exact' : 'Numerical estimate';
    badge.className = `badge ${cont.isExact ? 'badge-exact' : 'badge-est'}`;

    const isRepaired = cont.type === 'removable' && !state.paramKEnabled && Math.abs(state.repairY - cont.L) < 0.08;
    const l1 = cont.defined || isRepaired;
    const l2 = cont.limExists;
    const l3 = (l1 && l2 && (isRepaired || Math.abs(cont.fa - cont.L) < 1e-2));

    document.getElementById('light-1').className = `light-bulb ${l1 ? 'green' : 'red'}`;
    document.getElementById('light-1-desc').textContent = isRepaired
      ? `Repaired: f(${fmtNum(activeA, 2)}) = ${fmtNum(cont.L, 3)}`
      : (cont.defined ? `f(${fmtNum(activeA, 2)}) = ${fmtNum(cont.fa, 3)}` : `f(${fmtNum(activeA, 2)}) is undefined.`);

    document.getElementById('light-2').className = `light-bulb ${l2 ? 'green' : 'red'}`;
    document.getElementById('light-2-desc').textContent = l2
      ? `lim f(x) = ${fmtNum(cont.L, 3)}`
      : `Limit does not exist (${lim.reason})`;

    document.getElementById('light-3').className = `light-bulb ${l3 ? 'green' : 'red'}`;
    document.getElementById('light-3-desc').textContent = l3
      ? `Both equal ${fmtNum(cont.L, 3)}!`
      : `Cannot match because ${!l1 ? 'f(a) is missing' : !l2 ? 'the limit does not exist' : 'f(a) ≠ L'}.`;

    const verdictEl = document.getElementById('cont-verdict');
    if (l1 && l2 && l3) {
      verdictEl.className = 'status-pill status-ok';
      verdictEl.textContent = isRepaired ? `🎉 Now continuous: define f(${fmtNum(activeA, 2)}) = ${fmtNum(cont.L, 3)}` : `✓ Continuous at x = ${fmtNum(activeA, 2)}`;
    } else {
      verdictEl.className = 'status-pill status-fail';
      verdictEl.textContent = cont.summary;
    }

    // Repair panel visibility
    const repairPanel = document.getElementById('repair-panel');
    if (cont.type === 'removable' && !state.paramKEnabled && Number.isFinite(cont.L)) {
      repairPanel.style.display = 'block';
      const rSlider = document.getElementById('repair-y-slider');
      rSlider.min = (cont.L - 4).toFixed(1);
      rSlider.max = (cont.L + 4).toFixed(1);
      const rStatus = document.getElementById('repair-status');
      if (isRepaired) {
        rStatus.className = 'status-pill status-ok';
        rStatus.textContent = `🎉 Now continuous: define f(${fmtNum(activeA, 2)}) = ${fmtNum(cont.L, 3)}`;
      } else {
        rStatus.className = 'status-pill status-warn';
        rStatus.textContent = `Dot at y = ${state.repairY.toFixed(2)} — drag vertically onto the hole at L = ${fmtNum(cont.L, 2)}`;
      }
    } else {
      repairPanel.style.display = 'none';
    }

    // Plot
    const sampled = sampleCurve(activeCompiled, state.xmin, state.xmax, activeA);
    document.getElementById('cont-clip-note').classList.toggle('visible', sampled.wasClipped);

    const traces = [
      { x: sampled.plotX, y: sampled.plotY, mode: 'lines', line: { color: c.curve, width: 3 }, name: 'f(x)' }
    ];
    const shapes = [verticalALineShape(activeA, sampled.yRange)];

    // Hole or Solid dot at x = a
    if (cont.type === 'removable' && Number.isFinite(cont.L)) {
      if (isRepaired) {
        traces.push({ x: [activeA], y: [cont.L], mode: 'markers', marker: { symbol: 'circle', size: 12, color: c.green, line: { width: 2, color: '#fff' } } });
      } else {
        traces.push({ x: [activeA], y: [cont.L], mode: 'markers', marker: { symbol: 'circle-open', size: 12, color: c.red, line: { width: 3, color: c.red } } });
        traces.push({ x: [activeA], y: [state.repairY], mode: 'markers', marker: { symbol: 'circle', size: 11, color: c.amber, line: { width: 2, color: '#fff' } } });
      }
    } else if (cont.type === 'jump' && Number.isFinite(lim.left) && Number.isFinite(lim.right)) {
      traces.push({ x: [activeA], y: [lim.left], mode: 'markers', marker: { symbol: 'circle-open', size: 11, color: c.blue, line: { width: 3, color: c.blue } } });
      traces.push({ x: [activeA], y: [lim.right], mode: 'markers', marker: { symbol: 'circle', size: 11, color: c.red, line: { width: 2, color: '#fff' } } });
      // Jump bracket
      shapes.push({ type: 'line', x0: activeA, x1: activeA, y0: lim.left, y1: lim.right, line: { color: c.red, width: 4 }, editable: false });
    } else if (cont.defined && Number.isFinite(cont.fa)) {
      traces.push({ x: [activeA], y: [cont.fa], mode: 'markers', marker: { symbol: 'circle', size: 11, color: c.green, line: { width: 2, color: '#fff' } } });
    }

    // IVT Demo
    if (state.ivtEnabled) {
      const p = state.xmin + (state.xmax - state.xmin) * 0.15;
      const q = state.xmax - (state.xmax - state.xmin) * 0.15;
      const fp = activeCompiled.fn(p);
      const fq = activeCompiled.fn(q);
      const ivtStatus = document.getElementById('ivt-status');
      if (Number.isFinite(fp) && Number.isFinite(fq)) {
        const lo = Math.min(fp, fq), hi = Math.max(fp, fq);
        const N = state.ivtN;
        shapes.push({ type: 'line', x0: state.xmin, x1: state.xmax, y0: N, y1: N, line: { color: c.green, width: 2, dash: 'dash' }, editable: false });
        traces.push({ x: [p, q], y: [fp, fq], mode: 'markers', marker: { size: 10, color: c.blue } });
        if (N >= lo && N <= hi) {
          // Bisection search for c
          let a0 = p, b0 = q;
          const f0 = (x) => activeCompiled.fn(x) - N;
          for (let k = 0; k < 30; k++) {
            const m = 0.5 * (a0 + b0);
            if (f0(a0) * f0(m) <= 0) b0 = m;
            else a0 = m;
          }
          const cRoot = 0.5 * (a0 + b0);
          const fc = activeCompiled.fn(cRoot);
          if (Number.isFinite(fc) && Math.abs(fc - N) < 0.15) {
            traces.push({ x: [cRoot], y: [N], mode: 'markers', marker: { size: 13, color: c.green, symbol: 'star' }, hovertemplate: `IVT point c = ${cRoot.toFixed(3)}<extra></extra>` });
            ivtStatus.innerHTML = `<span style="color:var(--ok-green);font-weight:700;">✓ Found c ≈ ${cRoot.toFixed(3)} where f(c) = ${N.toFixed(2)}!</span>`;
          } else {
            ivtStatus.textContent = 'No continuous crossing found (function may have a discontinuity between p and q).';
          }
        } else {
          ivtStatus.textContent = `Drag N between f(p) = ${fp.toFixed(2)} and f(q) = ${fq.toFixed(2)}.`;
        }
      }
    }

    // Pencil marker if animating
    if (pencilX !== null) {
      const py = activeCompiled.fn(pencilX);
      if (Number.isFinite(py) && Math.abs(py) <= sampled.clip) {
        traces.push({ x: [pencilX], y: [py], mode: 'markers+text', text: ['✏️'], textposition: 'top right', textfont: { size: 18 }, marker: { size: 12, color: c.amber } });
      }
    }

    const layout = baseLayout([state.xmin, state.xmax], sampled.yRange, shapes);
    Plotly.react('plot-continuity', traces, layout, { responsive: true, edits: { shapePosition: true }, displaylogo: false });
    bindDraggableLine('plot-continuity');
  }

  function runPencilTest() {
    if (state.pencilAnimId) {
      cancelAnimationFrame(state.pencilAnimId);
      state.pencilAnimId = null;
      return;
    }
    const popup = document.getElementById('pencil-popup');
    const sampled = sampleCurve(state.compiled, state.xmin, state.xmax, state.a);
    const discs = [...sampled.discontinuities];
    // Include state.a if discontinuous there
    const lim = analyzeLimit(state.compiled, state.a, state.activePreset);
    const cont = analyzeContinuity(state.compiled, state.a, lim, state.activePreset);
    if (cont.type !== 'continuous') discs.push(state.a);

    const t0 = performance.now();
    const dur = 3500;
    let lastLift = -999;

    function frame(now) {
      const p = Math.min(1, (now - t0) / dur);
      const px = state.xmin + p * (state.xmax - state.xmin);
      renderContinuityTab(px);

      for (const d of discs) {
        if (Math.abs(px - d) < (state.xmax - state.xmin) * 0.025 && now - lastLift > 500) {
          lastLift = now;
          popup.classList.add('show');
          setTimeout(() => popup.classList.remove('show'), 750);
        }
      }

      if (p < 1) {
        state.pencilAnimId = requestAnimationFrame(frame);
      } else {
        state.pencilAnimId = null;
        renderContinuityTab(null);
      }
    }
    state.pencilAnimId = requestAnimationFrame(frame);
  }

  // =========================================================================
  // 9. TAB 4 — DIFFERENTIABILITY
  // =========================================================================

  function renderDiffTab() {
    if (!window.Plotly || !state.compiled) return;
    const c = getThemeColors();

    let activeCompiled = state.compiled;
    let activeA = state.a;
    let activePreset = state.activePreset;
    if (state.diffParamEnabled) {
      activeCompiled = compileFunction(`x < 1 ? x^2 : ${state.diffP}*x + (${state.diffQ})`);
      activeA = 1;
      activePreset = null;
      const contOk = Math.abs(state.diffP + state.diffQ - 1) < 0.06;
      const slopeOk = Math.abs(state.diffP - 2) < 0.06;
      const st = document.getElementById('diff-param-status');
      if (contOk && slopeOk) {
        st.innerHTML = `<div class="status-pill status-ok">🎉 Smooth joint! p = 2, q = −1 makes f both continuous and differentiable at x = 1!</div>`;
      } else {
        st.innerHTML = `At x = 1: Height right = ${(state.diffP + state.diffQ).toFixed(2)} (need 1), Slope right = ${state.diffP.toFixed(1)} (need 2).`;
      }
    }

    const lim = analyzeLimit(activeCompiled, activeA, activePreset);
    const cont = analyzeContinuity(activeCompiled, activeA, lim, activePreset);
    const diff = analyzeDifferentiability(activeCompiled, activeA, cont, activePreset);

    // Readouts
    const badge = document.getElementById('diff-badge');
    badge.textContent = diff.isExact ? 'Exact' : 'Numerical estimate';
    badge.className = `badge ${diff.isExact ? 'badge-exact' : 'badge-est'}`;
    document.getElementById('diff-left-val').textContent = fmtNum(diff.left, 4);
    document.getElementById('diff-right-val').textContent = fmtNum(diff.right, 4);
    document.getElementById('diff-verdict').textContent = diff.verdict;
    document.getElementById('diff-verdict-detail').textContent = diff.detail;

    // Microscope zoom
    const zoomFactor = Math.pow(10, state.diffZoomLevel);
    document.getElementById('diff-zoom-badge').textContent = `Zoom ×${zoomFactor}`;
    const fa = activeCompiled.fn(activeA);
    const centerY = Number.isFinite(fa) ? fa : (Number.isFinite(lim.value) ? lim.value : 0);

    let xView = [state.xmin, state.xmax];
    let yView = null;
    if (state.diffZoomLevel > 0) {
      const half = ((state.xmax - state.xmin) * 0.5) / zoomFactor;
      xView = [activeA - half, activeA + half];
      yView = [centerY - half * 1.1, centerY + half * 1.1];
    }

    const sampled = sampleCurve(activeCompiled, xView[0], xView[1], activeA);
    if (!yView) yView = sampled.yRange;
    document.getElementById('diff-clip-note').classList.toggle('visible', sampled.wasClipped);

    const traces = [
      { x: sampled.plotX, y: sampled.plotY, mode: 'lines', line: { color: c.curve, width: 3 }, name: 'f(x)' }
    ];
    const shapes = [verticalALineShape(activeA, yView)];

    // Secant P -> Q
    const h = Math.abs(state.diffH) < 1e-4 ? (state.diffH >= 0 ? 1e-4 : -1e-4) : state.diffH;
    const qx = activeA + h;
    const qy = activeCompiled.fn(qx);
    const slopeEl = document.getElementById('diff-slope-readout');

    if (Number.isFinite(fa) && Number.isFinite(qy)) {
      const slope = (qy - fa) / h;
      const secColor = h > 0 ? c.red : c.blue;
      const sx0 = xView[0], sx1 = xView[1];
      const sy0 = fa + slope * (sx0 - activeA);
      const sy1 = fa + slope * (sx1 - activeA);
      traces.push({ x: [sx0, sx1], y: [sy0, sy1], mode: 'lines', line: { color: secColor, width: 2.5, dash: 'dash' }, name: 'Secant' });
      traces.push({ x: [activeA], y: [fa], mode: 'markers', marker: { size: 11, color: c.amber, line: { width: 2, color: '#fff' } }, hovertemplate: 'P(a, f(a))<extra></extra>' });
      traces.push({ x: [qx], y: [qy], mode: 'markers', marker: { size: 11, color: secColor, line: { width: 2, color: '#fff' } }, hovertemplate: 'Q(a+h, f(a+h))<extra></extra>' });
      renderTex(slopeEl, `\\frac{f(a+h)-f(a)}{h} = ${fmtNum(slope, 4)}`);
    } else {
      slopeEl.textContent = 'Secant undefined at this h (f(a) or f(a+h) undefined).';
    }

    // Tangent line if differentiable
    if (diff.differentiable && Number.isFinite(diff.value) && Number.isFinite(fa)) {
      traces.push({
        x: [xView[0], xView[1]],
        y: [fa + diff.value * (xView[0] - activeA), fa + diff.value * (xView[1] - activeA)],
        mode: 'lines', line: { color: c.green, width: 2 }, hoverinfo: 'skip'
      });
    }

    const layout = baseLayout(xView, yView, shapes);
    Plotly.react('plot-diff', traces, layout, { responsive: true, edits: { shapePosition: true }, displaylogo: false });
    bindDraggableLine('plot-diff');

    // Difference quotient side graph (slope vs h)
    renderDiffQuotientMiniPlot(activeCompiled, activeA, fa);

    // Derivative graph y = f'(x) below
    const derivWrap = document.getElementById('deriv-graph-wrap');
    derivWrap.style.display = state.showDerivGraph ? 'block' : 'none';
    if (state.showDerivGraph) {
      renderDerivativeGraph(activeCompiled, xView, activeA, diff);
    }
  }

  function renderDiffQuotientMiniPlot(compiled, a, fa) {
    const c = getThemeColors();
    const lx = [], ly = [], rx = [], ry = [];
    if (Number.isFinite(fa)) {
      for (let i = 1; i <= 50; i++) {
        const h = (i / 50) * 1.5;
        const sl = (compiled.fn(a - h) - fa) / (-h);
        const sr = (compiled.fn(a + h) - fa) / h;
        if (Number.isFinite(sl) && Math.abs(sl) < 25) { lx.push(-h); ly.push(sl); }
        if (Number.isFinite(sr) && Math.abs(sr) < 25) { rx.push(h); ry.push(sr); }
      }
    }
    const traces = [
      { x: lx, y: ly, mode: 'lines', line: { color: c.blue, width: 2.5 }, name: 'h < 0' },
      { x: rx, y: ry, mode: 'lines', line: { color: c.red, width: 2.5 }, name: 'h > 0' }
    ];
    const layout = {
      paper_bgcolor: c.paper, plot_bgcolor: c.plot,
      font: { color: c.text, size: 11 },
      margin: { l: 42, r: 10, t: 16, b: 30 },
      xaxis: { title: 'h', gridcolor: c.grid, zerolinecolor: c.zero },
      yaxis: { title: 'Slope', gridcolor: c.grid, zerolinecolor: c.zero },
      showlegend: false,
      title: { text: 'Difference quotient vs h (do blue & red meet at h=0?)', font: { size: 11 } }
    };
    Plotly.react('plot-diff-quotient', traces, layout, { responsive: true, displayModeBar: false });
  }

  function renderDerivativeGraph(compiled, xView, a, diff) {
    const c = getThemeColors();
    const N = 450;
    const h = Math.max(1e-4, (xView[1] - xView[0]) * 1e-4);
    const dx = (xView[1] - xView[0]) / N;
    const px = [], py = [];
    const dneX = [];

    for (let i = 0; i <= N; i++) {
      const x = xView[0] + i * dx;
      const yL = compiled.fn(x - h);
      const y0 = compiled.fn(x);
      const yR = compiled.fn(x + h);
      if (!Number.isFinite(yL) || !Number.isFinite(y0) || !Number.isFinite(yR)) {
        px.push(x); py.push(null);
        continue;
      }
      const dL = (y0 - yL) / h;
      const dR = (yR - y0) / h;
      if (Math.abs(dL - dR) > 0.8 || Math.abs(dL) > 25 || Math.abs(dR) > 25) {
        px.push(x); py.push(null);
        dneX.push(x);
      } else {
        const slope = 0.5 * (dL + dR);
        if (py.length && py[py.length - 1] !== null && Math.abs(slope - py[py.length - 1]) > 4) {
          px.push(null); py.push(null);
        }
        px.push(x); py.push(slope);
      }
    }

    const traces = [
      { x: px, y: py, mode: 'lines', line: { color: c.green, width: 2.5 }, name: "f'(x)" }
    ];
    if (!diff.differentiable && a >= xView[0] && a <= xView[1]) {
      traces.push({
        x: [a], y: [0], mode: 'markers',
        marker: { symbol: 'circle-open', size: 10, color: c.red, line: { width: 2.5, color: c.red } },
        hovertemplate: "f'(a) does not exist<extra></extra>"
      });
    }
    const validY = py.filter((v) => v !== null);
    const yMin = validY.length ? Math.min(...validY) - 1 : -5;
    const yMax = validY.length ? Math.max(...validY) + 1 : 5;
    const layout = baseLayout(xView, [Math.max(-20, yMin), Math.min(20, yMax)], [verticalALineShape(a, [Math.max(-20, yMin), Math.min(20, yMax)])]);
    layout.yaxis.title = "f'(x)";
    layout.margin.t = 10;
    Plotly.react('plot-deriv', traces, layout, { responsive: true, displaylogo: false });

    // Linked hover between plot-diff and plot-deriv
    const pDiff = document.getElementById('plot-diff');
    const pDeriv = document.getElementById('plot-deriv');
    if (pDiff && pDeriv && !pDiff._linkedHover) {
      pDiff._linkedHover = true;
      pDiff.on('plotly_hover', (ev) => {
        if (ev.points && ev.points[0]) {
          const hx = ev.points[0].x;
          Plotly.relayout('plot-deriv', { 'shapes[0].x0': hx, 'shapes[0].x1': hx });
        }
      });
      pDeriv.on('plotly_hover', (ev) => {
        if (ev.points && ev.points[0]) {
          const hx = ev.points[0].x;
          Plotly.relayout('plot-diff', { 'shapes[0].x0': hx, 'shapes[0].x1': hx });
        }
      });
    }
  }

  function animateDiffH(dir) {
    if (state.diffAnimId) cancelAnimationFrame(state.diffAnimId);
    const t0 = performance.now();
    const dur = 2400;
    const startH = dir * 1.6;
    function frame(now) {
      const p = Math.min(1, (now - t0) / dur);
      state.diffH = startH * Math.pow(0.004, p);
      document.getElementById('diff-h-slider').value = state.diffH;
      document.getElementById('diff-h-val').textContent = (state.diffH >= 0 ? '+' : '') + state.diffH.toFixed(3);
      renderDiffTab();
      if (p < 1) state.diffAnimId = requestAnimationFrame(frame);
      else state.diffAnimId = null;
    }
    state.diffAnimId = requestAnimationFrame(frame);
  }

  // =========================================================================
  // 10. TAB 5 — BUILD STEP BY STEP (Two Stories)
  // =========================================================================

  const BUILD_STORIES = [
    {
      name: 'Story 1: f(x) = (x² − 1)/(x − 1)',
      steps: [
        {
          title: 'Step 1 — Find the Domain (x ≠ 1)',
          narration: 'Look at the denominator x − 1. At x = 1 we get 0/0, which is undefined! So x = 1 is kicked out of the domain: (−∞, 1) ∪ (1, ∞).',
          extra: '<strong>Domain strip:</strong> Green everywhere except the red open circle at x = 1.',
          render: (c) => ({
            traces: [
              { x: [-3, 0.96, null, 1.04, 4], y: [0, 0, null, 0, 0], mode: 'lines', line: { color: c.green, width: 10 } },
              { x: [1], y: [0], mode: 'markers', marker: { symbol: 'circle-open', size: 15, color: c.red, line: { width: 4, color: c.red } } }
            ],
            xRange: [-3, 4], yRange: [-1.5, 5.5]
          })
        },
        {
          title: 'Step 2 — Plot It: A Line with a Hole at (1, 2)',
          narration: 'For every x ≠ 1, we can factor (x² − 1)/(x − 1) = (x − 1)(x + 1)/(x − 1) = x + 1. So the graph is the straight line y = x + 1 with a single missing pixel (hole) at (1, 2).',
          extra: '<strong>Key insight:</strong> Algebra cancels (x − 1) only when x ≠ 1.',
          render: (c) => ({
            traces: [
              { x: [-3, 0.98, null, 1.02, 4], y: [-2, 1.98, null, 2.02, 5], mode: 'lines', line: { color: c.curve, width: 3.5 } },
              { x: [1], y: [2], mode: 'markers', marker: { symbol: 'circle-open', size: 14, color: c.red, line: { width: 3.5, color: c.red } } }
            ],
            xRange: [-3, 4], yRange: [-2, 5.5]
          })
        },
        {
          title: 'Step 3 — Approach x = 1 from Both Sides',
          narration: 'Send the blue walker from the left (0.9, 0.99, 0.999) and the red walker from the right (1.1, 1.01, 1.001). Both head straight toward y = 2. Therefore lim_{x→1} f(x) = 2!',
          extra: '<strong>Limit = 2</strong> even though f(1) does not exist.',
          render: (c) => ({
            traces: [
              { x: [-3, 0.98, null, 1.02, 4], y: [-2, 1.98, null, 2.02, 5], mode: 'lines', line: { color: c.curve, width: 3 } },
              { x: [1], y: [2], mode: 'markers', marker: { symbol: 'circle-open', size: 14, color: c.curve, line: { width: 3, color: c.curve } } },
              { x: [0.4, 0.75, 0.92], y: [1.4, 1.75, 1.92], mode: 'markers', marker: { size: 11, color: c.blue } },
              { x: [1.6, 1.25, 1.08], y: [2.6, 2.25, 2.08], mode: 'markers', marker: { size: 11, color: c.red } }
            ],
            xRange: [-1, 3], yRange: [0, 4]
          })
        },
        {
          title: 'Step 4 — Continuity Check: Light ① Fails!',
          narration: 'Check our 3 lights at x = 1: ① f(1) defined? RED! ② lim exists? GREEN (L = 2). ③ lim = f(1)? RED. Because the limit exists, this is a removable discontinuity.',
          extra: '🔴 Light ① fails · 🟢 Light ② passes · 🔴 Light ③ fails → <strong>Removable discontinuity</strong>.',
          render: (c) => ({
            traces: [
              { x: [-3, 0.98, null, 1.02, 4], y: [-2, 1.98, null, 2.02, 5], mode: 'lines', line: { color: c.curve, width: 3 } },
              { x: [1], y: [2], mode: 'markers', marker: { symbol: 'circle-open', size: 15, color: c.red, line: { width: 4, color: c.red } } }
            ],
            xRange: [-1, 3], yRange: [0, 4],
            shapes: [verticalALineShape(1, [0, 4])]
          })
        },
        {
          title: 'Step 5 — Repair It: Define f(1) = 2',
          narration: 'Plug the hole by defining f(1) = 2! Now all three lights turn GREEN: f(1) = 2, lim = 2, and they agree. Your pencil glides right through (1, 2) without lifting!',
          extra: '🟢 Light ① · 🟢 Light ② · 🟢 Light ③ → <strong>Now continuous everywhere!</strong>',
          render: (c) => ({
            traces: [
              { x: [-3, 4], y: [-2, 5], mode: 'lines', line: { color: c.green, width: 3.5 } },
              { x: [1], y: [2], mode: 'markers', marker: { symbol: 'circle', size: 14, color: c.green, line: { width: 2, color: '#fff' } } }
            ],
            xRange: [-1, 3], yRange: [0, 4]
          })
        },
        {
          title: 'Step 6 — Differentiability: Zoom In at x = 1',
          narration: 'Zoom in ×100 around (1, 2) on the repaired function. It is a perfectly straight line of slope 1, so f\'(1) = 1!',
          extra: '<strong>Local linearity:</strong> Left slope = 1, Right slope = 1 ⇒ Differentiable with f\'(1) = 1.',
          render: (c) => ({
            traces: [
              { x: [0.95, 1.05], y: [1.95, 2.05], mode: 'lines', line: { color: c.green, width: 4 } },
              { x: [1], y: [2], mode: 'markers', marker: { size: 13, color: c.amber } }
            ],
            xRange: [0.95, 1.05], yRange: [1.95, 2.05]
          })
        }
      ]
    },
    {
      name: 'Story 2: f(x) = |x|',
      steps: [
        {
          title: 'Step 1 — Domain is All Real Numbers',
          narration: 'f(x) = |x| is defined for every real x. There are no holes, no asymptotes, and no excluded points.',
          extra: '<strong>Domain:</strong> (−∞, ∞).',
          render: (c) => ({
            traces: [{ x: [-4, 0, 4], y: [4, 0, 4], mode: 'lines', line: { color: c.curve, width: 3.5 } }],
            xRange: [-4, 4], yRange: [-0.5, 4.5]
          })
        },
        {
          title: 'Step 2 — Continuous at x = 0',
          narration: 'All three continuity lights are GREEN at x = 0: f(0) = 0, lim_{x→0} |x| = 0, and they match. You can draw the V-shape without lifting your pencil!',
          extra: '🟢 f(0) = 0 · 🟢 lim = 0 · 🟢 Continuous at 0.',
          render: (c) => ({
            traces: [
              { x: [-4, 0, 4], y: [4, 0, 4], mode: 'lines', line: { color: c.green, width: 3.5 } },
              { x: [0], y: [0], mode: 'markers', marker: { size: 13, color: c.green } }
            ],
            xRange: [-4, 4], yRange: [-0.5, 4.5]
          })
        },
        {
          title: 'Step 3 — Left Slope is −1, Right Slope is +1',
          narration: 'To the left of 0, f(x) = −x has constant slope −1 (blue). To the right of 0, f(x) = +x has constant slope +1 (red). They never agree!',
          extra: '<strong>Left derivative = −1</strong> (blue) vs <strong>Right derivative = +1</strong> (red).',
          render: (c) => ({
            traces: [
              { x: [-4, 0], y: [4, 0], mode: 'lines', line: { color: c.blue, width: 4 } },
              { x: [0, 4], y: [0, 4], mode: 'lines', line: { color: c.red, width: 4 } },
              { x: [0], y: [0], mode: 'markers', marker: { size: 13, color: c.amber } }
            ],
            xRange: [-3, 3], yRange: [-0.5, 3.5]
          })
        },
        {
          title: 'Step 4 — Zoom In ×1000: Still a Sharp Corner!',
          narration: 'Even zoomed in to [−0.005, 0.005], the corner NEVER straightens into a single line. Therefore f(x) = |x| is continuous at 0, but NOT differentiable at 0!',
          extra: '<strong>Takeaway:</strong> Continuous does <em>not</em> guarantee differentiable.',
          render: (c) => ({
            traces: [
              { x: [-0.005, 0], y: [0.005, 0], mode: 'lines', line: { color: c.blue, width: 4 } },
              { x: [0, 0.005], y: [0, 0.005], mode: 'lines', line: { color: c.red, width: 4 } },
              { x: [0], y: [0], mode: 'markers', marker: { size: 13, color: c.amber } }
            ],
            xRange: [-0.005, 0.005], yRange: [-0.001, 0.0055]
          })
        }
      ]
    }
  ];

  function renderBuildTab() {
    if (!window.Plotly) return;
    const story = BUILD_STORIES[state.buildStory];
    const step = story.steps[state.buildStep];
    const c = getThemeColors();

    // Update story buttons
    document.querySelectorAll('[data-story]').forEach((btn) => {
      const idx = Number(btn.dataset.story);
      btn.className = `btn ${idx === state.buildStory ? 'btn-primary' : 'btn-secondary'}`;
    });

    // Step pills
    const pills = document.getElementById('build-step-pills');
    pills.innerHTML = '';
    story.steps.forEach((_, idx) => {
      const b = document.createElement('button');
      b.className = `step-pill ${idx === state.buildStep ? 'active' : idx < state.buildStep ? 'done' : ''}`;
      b.textContent = String(idx + 1);
      b.addEventListener('click', () => { state.buildStep = idx; renderBuildTab(); });
      pills.appendChild(b);
    });

    document.getElementById('btn-build-prev').disabled = state.buildStep === 0;
    document.getElementById('btn-build-next').disabled = state.buildStep === story.steps.length - 1;
    document.getElementById('build-plot-title').textContent = step.title;
    document.getElementById('build-narration').innerHTML = `<h3>${step.title}</h3><p>${step.narration}</p>`;
    document.getElementById('build-extra-visual').innerHTML = step.extra;

    const data = step.render(c);
    const layout = baseLayout(data.xRange, data.yRange, data.shapes || []);
    Plotly.react('plot-build', data.traces, layout, { responsive: true, displaylogo: false });
  }

  // =========================================================================
  // 11. TAB 6 — CHALLENGE (42-Question Bank, 6 Types, Score Card PNG)
  // =========================================================================

  const QUESTION_BANK = [
    // --- Type 1: Multiple Choice Discontinuity Type (10) ---
    { type: 'disc-type', expr: '(x^2 - 1)/(x - 1)', a: 1, xmin: -3, xmax: 4, answer: 'Removable discontinuity', options: ['Continuous', 'Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity'], explain: 'Both one-sided limits equal 2, but f(1) is undefined — a single missing point (hole).' },
    { type: 'disc-type', expr: 'abs(x)/x', a: 0, xmin: -3, xmax: 3, answer: 'Jump discontinuity', options: ['Continuous', 'Removable discontinuity', 'Jump discontinuity', 'Oscillatory discontinuity'], explain: 'Left limit is −1 and right limit is +1, creating a jump of size 2.' },
    { type: 'disc-type', expr: '1/(x - 1)', a: 1, xmin: -3, xmax: 5, answer: 'Infinite discontinuity', options: ['Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity', 'Oscillatory discontinuity'], explain: 'f(x) blows up to −∞ on the left and +∞ on the right (vertical asymptote).' },
    { type: 'disc-type', expr: 'sin(1/x)', a: 0, xmin: -1.5, xmax: 1.5, answer: 'Oscillatory discontinuity', options: ['Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity', 'Oscillatory discontinuity'], explain: 'sin(1/x) oscillates infinitely often between −1 and +1 near 0.' },
    { type: 'disc-type', expr: 'floor(x)', a: 1, xmin: -2, xmax: 4, answer: 'Jump discontinuity', options: ['Continuous', 'Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity'], explain: 'floor(x) jumps from 0 to 1 at x = 1.' },
    { type: 'disc-type', expr: 'sin(x)/x', a: 0, xmin: -6, xmax: 6, answer: 'Removable discontinuity', options: ['Continuous', 'Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity'], explain: 'lim sin(x)/x = 1 exists, but f(0) is undefined.' },
    { type: 'disc-type', expr: '1/x^2', a: 0, xmin: -3, xmax: 3, answer: 'Infinite discontinuity', options: ['Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity', 'Continuous'], explain: 'Both sides grow to +∞ at x = 0.' },
    { type: 'disc-type', expr: 'x < 1 ? x^2 : 3 - x', a: 1, xmin: -2, xmax: 4, answer: 'Jump discontinuity', options: ['Continuous', 'Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity'], explain: 'Left piece approaches 1 while right piece starts at 2.' },
    { type: 'disc-type', expr: '(x^2 - 4)/(x - 2)', a: 2, xmin: -2, xmax: 5, answer: 'Removable discontinuity', options: ['Continuous', 'Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity'], explain: 'Simplifies to x + 2 for x ≠ 2, leaving a hole at (2, 4).' },
    { type: 'disc-type', expr: 'x^2 + 1', a: 1, xmin: -3, xmax: 3, answer: 'Continuous', options: ['Continuous', 'Removable discontinuity', 'Jump discontinuity', 'Infinite discontinuity'], explain: 'Polynomials are continuous everywhere.' },

    // --- Type 2: Differentiable at marked point? Why? (10) ---
    { type: 'diff-why', expr: 'abs(x)', a: 0, xmin: -3, xmax: 3, answer: 'No — sharp corner (left slope ≠ right slope)', options: ['Yes — smooth tangent line', 'No — sharp corner (left slope ≠ right slope)', 'No — vertical tangent', 'No — not continuous'], explain: "Left slope is −1, right slope is +1." },
    { type: 'diff-why', expr: 'x^(2/3)', a: 0, xmin: -3, xmax: 3, answer: 'No — cusp (slopes → −∞ and +∞)', options: ['Yes — smooth tangent line', 'No — sharp corner (left slope ≠ right slope)', 'No — cusp (slopes → −∞ and +∞)', 'No — not continuous'], explain: 'x^(2/3) forms a sharp cusp at x = 0.' },
    { type: 'diff-why', expr: 'x^(1/3)', a: 0, xmin: -3, xmax: 3, answer: 'No — vertical tangent (slope → +∞)', options: ['Yes — smooth tangent line', 'No — sharp corner', 'No — vertical tangent (slope → +∞)', 'No — not continuous'], explain: 'The tangent line at x = 0 is vertical.' },
    { type: 'diff-why', expr: 'x^2', a: 1, xmin: -3, xmax: 3, answer: 'Yes — smooth tangent with slope 2', options: ['Yes — smooth tangent with slope 2', 'No — sharp corner', 'No — vertical tangent', 'No — not continuous'], explain: "f'(x) = 2x, so f'(1) = 2." },
    { type: 'diff-why', expr: 'floor(x)', a: 2, xmin: -1, xmax: 4, answer: 'No — not continuous at x = 2', options: ['Yes — slope is 0', 'No — sharp corner', 'No — vertical tangent', 'No — not continuous at x = 2'], explain: 'Jump discontinuity at x = 2 prevents differentiability.' },
    { type: 'diff-why', expr: 'abs(x - 1) + abs(x + 1)', a: 1, xmin: -3, xmax: 4, answer: 'No — sharp corner (left slope 0, right slope 2)', options: ['Yes — slope is 1', 'No — sharp corner (left slope 0, right slope 2)', 'No — vertical tangent', 'No — not continuous'], explain: 'The slope jumps from 0 to 2 at x = 1.' },
    { type: 'diff-why', expr: 'sqrt(abs(x))', a: 0, xmin: -3, xmax: 3, answer: 'No — cusp at x = 0', options: ['Yes — slope is 0', 'No — cusp at x = 0', 'No — jump discontinuity', 'No — removable hole'], explain: 'Left derivative → −∞ and right derivative → +∞.' },
    { type: 'diff-why', expr: 'sin(x)', a: 0, xmin: -4, xmax: 4, answer: 'Yes — smooth tangent with slope 1', options: ['Yes — smooth tangent with slope 1', 'No — corner', 'No — vertical tangent', 'No — oscillates'], explain: "f'(x) = cos(x), so f'(0) = 1." },
    { type: 'diff-why', expr: 'x==0 ? 0 : x*sin(1/x)', a: 0, xmin: -1, xmax: 1, answer: 'No — continuous, but difference quotient oscillates', options: ['Yes — slope is 0', 'No — continuous, but difference quotient oscillates', 'No — not continuous', 'No — vertical asymptote'], explain: '[f(h)−0]/h = sin(1/h) oscillates between −1 and 1.' },
    { type: 'diff-why', expr: 'x==0 ? 0 : x^2*sin(1/x)', a: 0, xmin: -1, xmax: 1, answer: 'Yes — differentiable with f\'(0) = 0', options: ['Yes — differentiable with f\'(0) = 0', 'No — not continuous', 'No — cusp', 'No — corner'], explain: '[f(h)−0]/h = h·sin(1/h) → 0 by Squeeze Theorem!' },

    // --- Type 3: Pick the Domain (8) ---
    { type: 'domain-pick', expr: '1/(x - 2)', xmin: -3, xmax: 6, answer: '(-∞, 2) ∪ (2, ∞)', options: ['(-∞, ∞)', '(-∞, 2) ∪ (2, ∞)', '[2, ∞)', '(2, ∞)'], explain: 'Denominator x − 2 cannot be 0.' },
    { type: 'domain-pick', expr: 'sqrt(4 - x^2)', xmin: -4, xmax: 4, answer: '[-2, 2]', options: ['(-2, 2)', '[-2, 2]', '(-∞, -2] ∪ [2, ∞)', '[0, 2]'], explain: 'Need 4 − x² ≥ 0, i.e., −2 ≤ x ≤ 2.' },
    { type: 'domain-pick', expr: 'log(x - 2)', xmin: -1, xmax: 7, answer: '(2, ∞)', options: ['[2, ∞)', '(2, ∞)', '(-∞, 2) ∪ (2, ∞)', '(0, ∞)'], explain: 'Logarithm requires strictly positive input: x − 2 > 0.' },
    { type: 'domain-pick', expr: 'sqrt(x)/(x - 3)', xmin: -1, xmax: 7, answer: '[0, 3) ∪ (3, ∞)', options: ['(0, ∞)', '[0, 3) ∪ (3, ∞)', '(-∞, 3) ∪ (3, ∞)', '[0, ∞)'], explain: 'Need x ≥ 0 for sqrt and x ≠ 3 for denominator.' },
    { type: 'domain-pick', expr: '1/sqrt(x^2 - 9)', xmin: -6, xmax: 6, answer: '(-∞, -3) ∪ (3, ∞)', options: ['[-3, 3]', '(-∞, -3] ∪ [3, ∞)', '(-∞, -3) ∪ (3, ∞)', '(3, ∞)'], explain: 'Need x² − 9 > 0 strictly since it is in the denominator.' },
    { type: 'domain-pick', expr: 'sqrt(x + 1)', xmin: -4, xmax: 5, answer: '[-1, ∞)', options: ['(-1, ∞)', '[-1, ∞)', '[1, ∞)', '(-∞, -1]'], explain: 'x + 1 ≥ 0 gives x ≥ −1.' },
    { type: 'domain-pick', expr: '1/(x^2 + 1)', xmin: -4, xmax: 4, answer: '(-∞, ∞)', options: ['(-∞, ∞)', '(-∞, -1) ∪ (1, ∞)', '(-∞, 0) ∪ (0, ∞)', '[0, ∞)'], explain: 'x² + 1 ≥ 1 is never zero for real x.' },
    { type: 'domain-pick', expr: '(x^2 - 9)/(x + 3)', xmin: -6, xmax: 4, answer: '(-∞, -3) ∪ (-3, ∞)', options: ['(-∞, ∞)', '(-∞, -3) ∪ (-3, ∞)', '(-∞, 3) ∪ (3, ∞)', '[-3, 3]'], explain: 'Even though it simplifies to x − 3, x = −3 is excluded.' },

    // --- Type 4: Find k so f is continuous (5) ---
    { type: 'find-k', prompt: 'f(x) = kx + 1 (x < 2), x² (x ≥ 2)', buildExpr: (k) => `x < 2 ? ${k}*x + 1 : x^2`, a: 2, xmin: -1, xmax: 4, kMin: -1, kMax: 4, answerK: 1.5, tol: 0.12, explain: 'Left limit at 2 is 2k + 1; right limit is 4. Solving 2k + 1 = 4 gives k = 1.5.' },
    { type: 'find-k', prompt: 'f(x) = kx (x < 1), 3 − x (x ≥ 1)', buildExpr: (k) => `x < 1 ? ${k}*x : 3 - x`, a: 1, xmin: -2, xmax: 4, kMin: -1, kMax: 4, answerK: 2.0, tol: 0.12, explain: 'Left limit at 1 is k; right limit is 3 − 1 = 2. So k = 2.' },
    { type: 'find-k', prompt: 'f(x) = x² + k (x < 1), 3x (x ≥ 1)', buildExpr: (k) => `x < 1 ? x^2 + ${k} : 3*x`, a: 1, xmin: -2, xmax: 3, kMin: -1, kMax: 4, answerK: 2.0, tol: 0.12, explain: '1 + k = 3 gives k = 2.' },
    { type: 'find-k', prompt: 'f(x) = 2x + k (x < 0), cos(x) (x ≥ 0)', buildExpr: (k) => `x < 0 ? 2*x + ${k} : cos(x)`, a: 0, xmin: -3, xmax: 3, kMin: -2, kMax: 3, answerK: 1.0, tol: 0.12, explain: 'At x = 0, cos(0) = 1, so 0 + k = 1 ⇒ k = 1.' },
    { type: 'find-k', prompt: 'f(x) = kx − 1 (x < 2), x + 3 (x ≥ 2)', buildExpr: (k) => `x < 2 ? ${k}*x - 1 : x + 3`, a: 2, xmin: -1, xmax: 5, kMin: 0, kMax: 5, answerK: 3.0, tol: 0.12, explain: '2k − 1 = 5 ⇒ 2k = 6 ⇒ k = 3.' },

    // --- Type 5: Drag δ so it works for this ε (5) ---
    { type: 'drag-delta', expr: '2*x', a: 1, L: 2, eps: 0.5, xmin: -1, xmax: 3, maxDelta: 0.25, explain: 'Since |2x − 2| = 2|x − 1| < 0.5, any δ ≤ 0.25 works!' },
    { type: 'drag-delta', expr: '3*x - 1', a: 1, L: 2, eps: 0.6, xmin: -1, xmax: 3, maxDelta: 0.2, explain: 'Since |3x − 3| = 3|x − 1| < 0.6, any δ ≤ 0.20 works!' },
    { type: 'drag-delta', expr: 'x^2', a: 1, L: 1, eps: 0.5, xmin: -1, xmax: 3, maxDelta: 0.22, explain: 'Near x = 1, slope is ~2, so δ ≤ 0.22 keeps x² within 1 ± 0.5.' },
    { type: 'drag-delta', expr: '(x^2 - 1)/(x - 1)', a: 1, L: 2, eps: 0.4, xmin: -1, xmax: 3, maxDelta: 0.4, explain: 'For x ≠ 1, f(x) = x + 1 has slope 1, so any δ ≤ ε = 0.4 works!' },
    { type: 'drag-delta', expr: '0.5*x + 1', a: 2, L: 2, eps: 0.4, xmin: -1, xmax: 5, maxDelta: 0.8, explain: 'Slope is 1/2, so any δ ≤ 0.8 keeps f(x) inside 2 ± 0.4!' },

    // --- Type 6: Click every point of discontinuity (4) ---
    { type: 'click-disc', expr: '1/(x - 1)', xmin: -3, xmax: 4, targets: [1], explain: 'There is one discontinuity (vertical asymptote) at x = 1.' },
    { type: 'click-disc', expr: '1/((x + 1)*(x - 2))', xmin: -4, xmax: 5, targets: [-1, 2], explain: 'Denominator is zero at both x = −1 and x = 2.' },
    { type: 'click-disc', expr: 'x < 0 ? -1 : x < 2 ? 1 : 3', xmin: -3, xmax: 4, targets: [0, 2], explain: 'The piecewise function jumps at x = 0 and x = 2.' },
    { type: 'click-disc', expr: '(x^2 - 4)/(x - 2)', xmin: -2, xmax: 5, targets: [2], explain: 'There is a single removable discontinuity (hole) at x = 2.' },
  ];

  function loadBestScore() {
    try {
      const saved = localStorage.getItem('fle_best_score');
      state.chBest = saved ? parseInt(saved, 10) || 0 : 0;
    } catch (_) {
      state.chBest = 0;
    }
    document.getElementById('ch-best').textContent = state.chBest;
  }

  function saveBestScore(score) {
    if (score > state.chBest) {
      state.chBest = score;
      document.getElementById('ch-best').textContent = state.chBest;
      try { localStorage.setItem('fle_best_score', String(score)); } catch (_) {}
    }
  }

  function startChallengeRound() {
    clearInterval(state.chTimerId);
    const shuffled = [...QUESTION_BANK].sort(() => Math.random() - 0.5);
    state.chRound = shuffled.slice(0, 10);
    state.chIdx = 0;
    state.chScore = 0;
    state.chStreak = 0;
    state.chAnswered = false;
    state.chSeconds = 60;
    document.getElementById('ch-scorecard').style.display = 'none';
    document.getElementById('ch-active-area').style.display = 'grid';
    updateChallengeHUD();

    if (state.chTimerOn) {
      document.getElementById('ch-timer-wrap').style.display = 'inline';
      document.getElementById('ch-timer').textContent = '60s';
      state.chTimerId = setInterval(() => {
        state.chSeconds--;
        document.getElementById('ch-timer').textContent = `${state.chSeconds}s`;
        if (state.chSeconds <= 0) {
          clearInterval(state.chTimerId);
          finishChallengeRound();
        }
      }, 1000);
    } else {
      document.getElementById('ch-timer-wrap').style.display = 'none';
    }
    renderChallengeQuestion();
  }

  function updateChallengeHUD() {
    document.getElementById('ch-qnum').textContent = `${Math.min(state.chIdx + 1, 10)} / 10`;
    document.getElementById('ch-score').textContent = state.chScore;
    document.getElementById('ch-streak').textContent = state.chStreak;
    document.getElementById('ch-best').textContent = state.chBest;
  }

  function renderChallengeQuestion() {
    const q = state.chRound[state.chIdx];
    if (!q) return finishChallengeRound();
    state.chAnswered = false;
    state.chClickedPts = [];

    document.getElementById('ch-feedback').innerHTML = '';
    document.getElementById('btn-ch-next').style.display = 'none';
    const submitBtn = document.getElementById('btn-ch-submit');
    submitBtn.style.display = 'none';

    const inter = document.getElementById('ch-interaction-area');
    inter.innerHTML = '';

    const typeLabels = {
      'disc-type': 'Discontinuity Type',
      'diff-why': 'Differentiability',
      'domain-pick': 'Domain Identification',
      'find-k': 'Parameter Matching (k)',
      'drag-delta': 'ε–δ Challenge',
      'click-disc': 'Spot the Discontinuities'
    };
    document.getElementById('ch-type-badge').textContent = typeLabels[q.type] || 'Challenge';

    if (q.type === 'disc-type') {
      document.getElementById('ch-prompt-text').textContent = `Which type of discontinuity (if any) occurs at the amber line x = ${q.a}?`;
      renderChallengeChoices(q, inter);
      plotChallengeGraph(q);
    } else if (q.type === 'diff-why') {
      document.getElementById('ch-prompt-text').textContent = `Is f(x) differentiable at the marked point x = ${q.a}? Why?`;
      renderChallengeChoices(q, inter);
      plotChallengeGraph(q);
    } else if (q.type === 'domain-pick') {
      document.getElementById('ch-prompt-text').textContent = `What is the domain of f(x) = ${q.expr}?`;
      renderChallengeChoices(q, inter);
      plotChallengeGraph(q);
    } else if (q.type === 'find-k') {
      state.chSliderVal = Number(((q.kMin + q.kMax) / 2).toFixed(2));
      document.getElementById('ch-prompt-text').textContent = `Slide k so that ${q.prompt} is continuous at x = ${q.a}:`;
      inter.innerHTML = `
        <div class="slider-row">
          <div class="slider-row-top"><span>Your k =</span><span id="ch-k-val">${state.chSliderVal.toFixed(2)}</span></div>
          <input id="ch-k-slider" type="range" min="${q.kMin}" max="${q.kMax}" step="0.05" value="${state.chSliderVal}" />
        </div>`;
      submitBtn.style.display = 'inline-flex';
      document.getElementById('ch-k-slider').addEventListener('input', (e) => {
        state.chSliderVal = parseFloat(e.target.value);
        document.getElementById('ch-k-val').textContent = state.chSliderVal.toFixed(2);
        plotChallengeGraph(q);
      });
      plotChallengeGraph(q);
    } else if (q.type === 'drag-delta') {
      state.chSliderVal = Math.min(1.5, q.maxDelta * 2.4);
      document.getElementById('ch-prompt-text').textContent = `Drag δ so that f(x) stays inside the green ε-band (L = ${q.L}, ε = ${q.eps}) for all x in (${q.a} − δ, ${q.a} + δ):`;
      inter.innerHTML = `
        <div class="slider-row">
          <div class="slider-row-top"><span>Your δ =</span><span id="ch-d-val">${state.chSliderVal.toFixed(2)}</span></div>
          <input id="ch-d-slider" type="range" min="0.05" max="1.5" step="0.01" value="${state.chSliderVal.toFixed(2)}" />
        </div>`;
      submitBtn.style.display = 'inline-flex';
      document.getElementById('ch-d-slider').addEventListener('input', (e) => {
        state.chSliderVal = parseFloat(e.target.value);
        document.getElementById('ch-d-val').textContent = state.chSliderVal.toFixed(2);
        plotChallengeGraph(q);
      });
      plotChallengeGraph(q);
    } else if (q.type === 'click-disc') {
      document.getElementById('ch-prompt-text').textContent = `Click on the graph at EVERY x-value where f(x) is discontinuous (${q.targets.length} point${q.targets.length > 1 ? 's' : ''}), then click Submit:`;
      inter.innerHTML = `<div id="ch-clicked-list" class="muted">Selected x-values: none yet (click directly on the graph)</div>
        <button id="btn-ch-clear-clicks" class="btn btn-secondary btn-sm mt-8">Clear selections</button>`;
      document.getElementById('btn-ch-clear-clicks').addEventListener('click', () => {
        state.chClickedPts = [];
        document.getElementById('ch-clicked-list').textContent = 'Selected x-values: none yet';
        plotChallengeGraph(q);
      });
      submitBtn.style.display = 'inline-flex';
      plotChallengeGraph(q);
    }
  }

  function renderChallengeChoices(q, container) {
    const grid = document.createElement('div');
    grid.className = 'challenge-options';
    q.options.forEach((opt) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = opt;
      b.addEventListener('click', () => {
        if (state.chAnswered) return;
        const ok = opt === q.answer;
        grid.querySelectorAll('.choice-btn').forEach((btn) => {
          btn.disabled = true;
          if (btn.textContent === q.answer) btn.classList.add('correct');
          else if (btn === b && !ok) btn.classList.add('wrong');
        });
        recordChallengeResult(ok, q.explain);
      });
      grid.appendChild(b);
    });
    container.appendChild(grid);
  }

  function plotChallengeGraph(q) {
    if (!window.Plotly) return;
    const c = getThemeColors();
    const exprStr = q.type === 'find-k' ? q.buildExpr(state.chSliderVal) : q.expr;
    const comp = compileFunction(exprStr);
    const sampled = sampleCurve(comp, q.xmin, q.xmax, q.a !== undefined ? q.a : 0);
    const traces = [
      { x: sampled.plotX, y: sampled.plotY, mode: 'lines', line: { color: c.curve, width: 3 } }
    ];
    const shapes = [];

    if (q.a !== undefined) {
      shapes.push({ type: 'line', x0: q.a, x1: q.a, y0: sampled.yRange[0], y1: sampled.yRange[1], line: { color: c.amber, width: 2.5, dash: 'dash' } });
    }
    if (q.type === 'drag-delta') {
      const d = state.chSliderVal;
      shapes.push({ type: 'rect', x0: q.xmin, x1: q.xmax, y0: q.L - q.eps, y1: q.L + q.eps, fillcolor: 'rgba(22,163,74,0.13)', line: { color: c.green, width: 1.5, dash: 'dot' } });
      shapes.push({ type: 'rect', x0: q.a - d, x1: q.a + d, y0: sampled.yRange[0], y1: sampled.yRange[1], fillcolor: 'rgba(217,119,6,0.12)', line: { color: c.amber, width: 1.5, dash: 'dot' } });
    }
    if (q.type === 'click-disc') {
      // Invisible click grid along x-axis so students can click anywhere on the plot
      const gx = [], gy = [];
      for (let x = q.xmin; x <= q.xmax; x += 0.25) { gx.push(Number(x.toFixed(2))); gy.push(0); }
      traces.push({ x: gx, y: gy, mode: 'markers', marker: { size: 14, opacity: 0.01 }, hovertemplate: 'Click to mark x = %{x}<extra></extra>' });
      if (state.chClickedPts.length) {
        traces.push({ x: state.chClickedPts, y: state.chClickedPts.map(() => 0), mode: 'markers', marker: { size: 13, color: c.amber, symbol: 'x' } });
      }
    }

    const layout = baseLayout([q.xmin, q.xmax], sampled.yRange, shapes);
    Plotly.react('plot-challenge', traces, layout, { responsive: true, displaylogo: false });

    const el = document.getElementById('plot-challenge');
    if (el && !el._chClickBound) {
      el._chClickBound = true;
      el.on('plotly_click', (ev) => {
        const curQ = state.chRound[state.chIdx];
        if (!curQ || curQ.type !== 'click-disc' || state.chAnswered) return;
        if (ev.points && ev.points[0]) {
          const cx = Number(ev.points[0].x.toFixed(2));
          state.chClickedPts.push(cx);
          const listEl = document.getElementById('ch-clicked-list');
          if (listEl) listEl.textContent = `Selected x-values: ${state.chClickedPts.join(', ')}`;
          plotChallengeGraph(curQ);
        }
      });
    }
  }

  function submitInteractiveChallenge() {
    if (state.chAnswered) return;
    const q = state.chRound[state.chIdx];
    let ok = false;
    if (q.type === 'find-k') {
      ok = Math.abs(state.chSliderVal - q.answerK) <= q.tol;
    } else if (q.type === 'drag-delta') {
      ok = state.chSliderVal > 0 && state.chSliderVal <= q.maxDelta + 0.015;
    } else if (q.type === 'click-disc') {
      ok = state.chClickedPts.length === q.targets.length &&
        q.targets.every((t) => state.chClickedPts.some((p) => Math.abs(p - t) <= 0.4));
    }
    recordChallengeResult(ok, q.explain);
  }

  function recordChallengeResult(ok, explain) {
    state.chAnswered = true;
    if (ok) {
      state.chStreak++;
      state.chScore += 10 + Math.min(5, state.chStreak - 1);
    } else {
      state.chStreak = 0;
    }
    saveBestScore(state.chScore);
    updateChallengeHUD();

    const fb = document.getElementById('ch-feedback');
    fb.innerHTML = `<div class="status-pill ${ok ? 'status-ok' : 'status-fail'}">${ok ? '✓ Correct!' : '✗ Not quite!'} ${explain}</div>`;
    document.getElementById('btn-ch-submit').style.display = 'none';
    const nextBtn = document.getElementById('btn-ch-next');
    nextBtn.style.display = 'inline-flex';
    nextBtn.textContent = state.chIdx >= 9 ? 'See Final Score Card 🏆' : 'Next Question ▶';
  }

  function finishChallengeRound() {
    clearInterval(state.chTimerId);
    document.getElementById('ch-active-area').style.display = 'none';
    document.getElementById('ch-scorecard').style.display = 'block';
    document.getElementById('ch-final-score').textContent = `${state.chScore} pts`;
    document.getElementById('ch-final-summary').textContent = `Best score: ${state.chBest} pts · Great work exploring domains, limits, continuity, and derivatives!`;
    drawScoreCardCanvas();
  }

  function drawScoreCardCanvas() {
    const canvas = document.getElementById('scorecard-canvas');
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#4c2ca8');
    grad.addColorStop(1, '#2563eb');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📈 Function & Limit Explorer', w / 2, 64);

    ctx.font = 'bold 64px -apple-system, sans-serif';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`${state.chScore} PTS`, w / 2, 162);

    ctx.fillStyle = '#e0e7ff';
    ctx.font = '20px -apple-system, sans-serif';
    ctx.fillText(`Personal Best: ${state.chBest} pts  ·  10-Question Calculus Challenge`, w / 2, 224);

    ctx.font = '15px -apple-system, sans-serif';
    ctx.fillStyle = '#c7d2fe';
    ctx.fillText('Dr. Md Samshad Hussain Ansari · Newton School of Technology, ADYPU', w / 2, 282);
  }

  // =========================================================================
  // 12. STATE MANAGEMENT, URL SHARING, EVENTS & INITIALIZATION
  // =========================================================================

  function setPointA(val) {
    state.a = Math.max(state.xmin, Math.min(state.xmax, val));
    document.getElementById('point-a-num').value = Number(state.a.toFixed(2));
    document.getElementById('point-a-slider').value = state.a;
    state.limitZoomRange = null;
    state.diffZoomLevel = 0;
    renderCurrentTab();
  }

  function applyFunction(expr, presetObj = null) {
    const errEl = document.getElementById('parse-error');
    const inputEl = document.getElementById('func-input');
    try {
      const compiled = compileFunction(expr);
      state.expr = expr.trim();
      state.compiled = compiled;
      state.activePreset = presetObj || PRESETS.find((p) => p.expr.replace(/\s+/g, '') === state.expr.replace(/\s+/g, '')) || null;
      inputEl.classList.remove('invalid');
      errEl.classList.remove('visible');
      state.limitZoomRange = null;
      state.diffZoomLevel = 0;

      // Reset repair slider near limit if removable
      const lim = analyzeLimit(compiled, state.a, state.activePreset);
      if (lim.exists && Number.isFinite(lim.value)) {
        state.repairY = Number((lim.value - 1.5).toFixed(2));
        document.getElementById('repair-y-slider').value = state.repairY;
        document.getElementById('repair-y-val').textContent = state.repairY.toFixed(2);
      }

      renderCurrentTab();
    } catch (e) {
      inputEl.classList.add('invalid');
      errEl.textContent = `Syntax error: ${e.message}`;
      errEl.classList.add('visible');
    }
  }

  function loadPreset(preset) {
    state.xmin = preset.xmin;
    state.xmax = preset.xmax;
    state.a = preset.a;
    document.getElementById('func-input').value = preset.expr;
    document.getElementById('xmin-input').value = preset.xmin;
    document.getElementById('xmax-input').value = preset.xmax;
    syncRangeSliders();
    applyFunction(preset.expr, preset);
  }

  function syncRangeSliders() {
    const aSlider = document.getElementById('point-a-slider');
    aSlider.min = state.xmin;
    aSlider.max = state.xmax;
    aSlider.step = Math.max(0.01, Number(((state.xmax - state.xmin) / 200).toFixed(2)));
    aSlider.value = state.a;
    document.getElementById('point-a-num').value = state.a;

    const pS = document.getElementById('shrink-p');
    const qS = document.getElementById('shrink-q');
    pS.min = state.xmin; pS.max = state.xmax;
    qS.min = state.xmin; qS.max = state.xmax;
    if (!state.shrinkEnabled) {
      state.shrinkP = state.xmin;
      state.shrinkQ = state.xmax;
      pS.value = state.shrinkP;
      qS.value = state.shrinkQ;
      document.getElementById('shrink-p-val').textContent = state.shrinkP.toFixed(1);
      document.getElementById('shrink-q-val').textContent = state.shrinkQ.toFixed(1);
    }
  }

  function renderCurrentTab() {
    if (state.tab === 'domain') renderDomainTab();
    else if (state.tab === 'limit') renderLimitTab();
    else if (state.tab === 'continuity') renderContinuityTab();
    else if (state.tab === 'diff') renderDiffTab();
    else if (state.tab === 'build') renderBuildTab();
    else if (state.tab === 'challenge') {
      if (state.chRound.length === 0) startChallengeRound();
      else renderChallengeQuestion();
    }
  }

  function switchTab(tabName) {
    state.tab = tabName;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });
    // Hide shared function input bar on Build & Challenge tabs
    const shared = document.getElementById('shared-control-panel');
    shared.style.display = (tabName === 'build' || tabName === 'challenge') ? 'none' : 'flex';

    renderCurrentTab();
    setTimeout(() => {
      document.querySelectorAll('.js-plotly-plot').forEach((el) => {
        if (window.Plotly) Plotly.Plots.resize(el);
      });
    }, 60);
  }

  function encodeShareUrl() {
    const params = new URLSearchParams({
      f: state.expr,
      a: String(state.a),
      tab: state.tab,
      xmin: String(state.xmin),
      xmax: String(state.xmax),
      eps: String(state.eps),
      delta: String(state.delta),
      h: String(state.diffH)
    });
    return `${window.location.origin}${window.location.pathname}#${params.toString()}`;
  }

  function hydrateFromUrl() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return false;
    const params = new URLSearchParams(hash);
    if (params.has('xmin')) state.xmin = parseFloat(params.get('xmin')) || -4;
    if (params.has('xmax')) state.xmax = parseFloat(params.get('xmax')) || 5;
    if (params.has('a')) state.a = parseFloat(params.get('a')) || 0;
    if (params.has('eps')) state.eps = parseFloat(params.get('eps')) || 0.5;
    if (params.has('delta')) state.delta = parseFloat(params.get('delta')) || 0.4;
    if (params.has('h')) state.diffH = parseFloat(params.get('h')) || 1.0;
    if (params.has('f')) {
      document.getElementById('func-input').value = params.get('f');
      state.expr = params.get('f');
    }
    document.getElementById('xmin-input').value = state.xmin;
    document.getElementById('xmax-input').value = state.xmax;
    document.getElementById('ed-eps').value = state.eps;
    document.getElementById('ed-eps-val').textContent = state.eps.toFixed(2);
    document.getElementById('ed-delta').value = state.delta;
    document.getElementById('ed-delta-val').textContent = state.delta.toFixed(2);
    syncRangeSliders();
    applyFunction(state.expr);
    if (params.has('tab')) switchTab(params.get('tab'));
    return true;
  }

  function populatePresets() {
    const sel = document.getElementById('preset-select');
    PRESETS.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', () => {
      const p = PRESETS.find((item) => item.id === sel.value);
      if (p) loadPreset(p);
    });

    // Domain quick-chips
    const chips = document.getElementById('domain-preset-chips');
    PRESETS.filter((p) => p.tabs.includes('domain')).forEach((p) => {
      const b = document.createElement('button');
      b.className = 'btn btn-secondary btn-sm';
      b.textContent = p.expr;
      b.addEventListener('click', () => {
        sel.value = p.id;
        loadPreset(p);
      });
      chips.appendChild(b);
    });
  }

  function bindAllEvents() {
    // Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Plot & Enter key
    document.getElementById('btn-plot').addEventListener('click', () => {
      applyFunction(document.getElementById('func-input').value);
    });
    document.getElementById('func-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyFunction(e.target.value);
    });

    // Range inputs
    const onRangeChange = () => {
      const mn = parseFloat(document.getElementById('xmin-input').value);
      const mx = parseFloat(document.getElementById('xmax-input').value);
      if (Number.isFinite(mn) && Number.isFinite(mx) && mx > mn) {
        state.xmin = mn;
        state.xmax = mx;
        syncRangeSliders();
        renderCurrentTab();
      }
    };
    document.getElementById('xmin-input').addEventListener('change', onRangeChange);
    document.getElementById('xmax-input').addEventListener('change', onRangeChange);

    // Point a controls
    document.getElementById('point-a-slider').addEventListener('input', (e) => setPointA(parseFloat(e.target.value)));
    document.getElementById('point-a-num').addEventListener('change', (e) => setPointA(parseFloat(e.target.value)));
    document.getElementById('btn-a-minus').addEventListener('click', () => setPointA(Number((state.a - 0.1).toFixed(2))));
    document.getElementById('btn-a-plus').addEventListener('click', () => setPointA(Number((state.a + 0.1).toFixed(2))));

    // Piecewise builder
    const pwDrawer = document.getElementById('piecewise-builder');
    document.getElementById('btn-toggle-piecewise').addEventListener('click', () => pwDrawer.classList.toggle('open'));
    document.getElementById('btn-close-piecewise').addEventListener('click', () => pwDrawer.classList.remove('open'));
    document.getElementById('btn-apply-piecewise').addEventListener('click', () => {
      const rows = Array.from(pwDrawer.querySelectorAll('.piece-row'));
      const pieces = [];
      for (const r of rows) {
        const expr = r.querySelector('.piece-expr').value.trim();
        if (!expr) continue;
        const mn = r.querySelector('.piece-min').value.trim();
        const mnOp = r.querySelector('.piece-min-op').value;
        const mxOp = r.querySelector('.piece-max-op').value;
        const mx = r.querySelector('.piece-max').value.trim();
        const conds = [];
        if (mn && mn.toLowerCase() !== '-inf') conds.push(`(${mn} ${mnOp} x)`);
        if (mx && mx.toLowerCase() !== 'inf') conds.push(`(x ${mxOp} ${mx})`);
        const condStr = conds.length ? conds.join(' && ') : '1';
        pieces.push({ condStr, expr });
      }
      if (!pieces.length) return;
      let built = 'NaN';
      for (let i = pieces.length - 1; i >= 0; i--) {
        built = `(${pieces[i].condStr}) ? (${pieces[i].expr}) : (${built})`;
      }
      document.getElementById('func-input').value = built;
      pwDrawer.classList.remove('open');
      applyFunction(built);
    });

    // Domain strip hover
    const dCanvas = document.getElementById('domain-strip-canvas');
    dCanvas.addEventListener('mousemove', (e) => {
      if (!state.compiled) return;
      const rect = dCanvas.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const x = state.xmin + frac * (state.xmax - state.xmin);
      document.getElementById('domain-hover-x').textContent = `x = ${x.toFixed(3)}`;
      const det = state.compiled.fnDetailed(x);
      const box = document.getElementById('why-excluded-box');

      // Check proximity to known excluded point
      const dom = estimateDomain(state.compiled, state.xmin, state.xmax, state.activePreset);
      const nearPt = (dom.excludedPts || []).find((ep) => Math.abs(ep.x - x) < (state.xmax - state.xmin) * 0.02);
      if (nearPt) {
        box.innerHTML = `<span style="color:var(--right-red);font-weight:700;">✗ Excluded at x = ${fmtNum(nearPt.x, 3)}:</span> ${nearPt.reason}.`;
      } else if (!Number.isFinite(det.val)) {
        box.innerHTML = `<span style="color:var(--right-red);font-weight:700;">✗ Excluded at x = ${x.toFixed(3)}:</span> ${det.reason}.`;
      } else {
        box.innerHTML = `<span style="color:var(--ok-green);font-weight:700;">✓ Defined at x = ${x.toFixed(3)}:</span> f(${x.toFixed(2)}) = ${fmtNum(det.val, 4)}.`;
      }
    });

    // Domain shrink sliders
    const shrinkEnable = document.getElementById('shrink-enable');
    const shrinkP = document.getElementById('shrink-p');
    const shrinkQ = document.getElementById('shrink-q');
    shrinkEnable.addEventListener('change', () => {
      state.shrinkEnabled = shrinkEnable.checked;
      shrinkP.disabled = !state.shrinkEnabled;
      shrinkQ.disabled = !state.shrinkEnabled;
      renderDomainTab();
    });
    shrinkP.addEventListener('input', () => {
      state.shrinkP = parseFloat(shrinkP.value);
      document.getElementById('shrink-p-val').textContent = state.shrinkP.toFixed(1);
      renderDomainTab();
    });
    shrinkQ.addEventListener('input', () => {
      state.shrinkQ = parseFloat(shrinkQ.value);
      document.getElementById('shrink-q-val').textContent = state.shrinkQ.toFixed(1);
      renderDomainTab();
    });

    // Limit tab controls
    document.getElementById('btn-limit-animate').addEventListener('click', startLimitAnimation);
    document.getElementById('btn-limit-zoom').addEventListener('click', animateZoomTowardA);
    document.getElementById('btn-limit-reset-zoom').addEventListener('click', () => {
      state.limitZoomRange = null;
      renderLimitTab();
    });
    document.getElementById('limit-misplaced-toggle').addEventListener('change', (e) => {
      state.misplacedDot = e.target.checked;
      renderLimitTab();
    });
    document.getElementById('ed-enable').addEventListener('change', (e) => {
      state.edEnabled = e.target.checked;
      renderLimitTab();
    });
    document.getElementById('ed-eps').addEventListener('input', (e) => {
      state.eps = parseFloat(e.target.value);
      document.getElementById('ed-eps-val').textContent = state.eps.toFixed(2);
      renderLimitTab();
    });
    document.getElementById('ed-delta').addEventListener('input', (e) => {
      state.delta = parseFloat(e.target.value);
      document.getElementById('ed-delta-val').textContent = state.delta.toFixed(2);
      renderLimitTab();
    });
    document.getElementById('btn-autofind-delta').addEventListener('click', autoFindDelta);

    // Continuity tab controls
    document.getElementById('btn-pencil-test').addEventListener('click', runPencilTest);
    document.getElementById('repair-y-slider').addEventListener('input', (e) => {
      state.repairY = parseFloat(e.target.value);
      document.getElementById('repair-y-val').textContent = state.repairY.toFixed(2);
      renderContinuityTab();
    });
    document.getElementById('param-k-enable').addEventListener('change', (e) => {
      state.paramKEnabled = e.target.checked;
      document.getElementById('param-k-slider').disabled = !state.paramKEnabled;
      renderContinuityTab();
    });
    document.getElementById('param-k-slider').addEventListener('input', (e) => {
      state.paramK = parseFloat(e.target.value);
      document.getElementById('param-k-val').textContent = state.paramK.toFixed(2);
      renderContinuityTab();
    });
    document.getElementById('ivt-enable').addEventListener('change', (e) => {
      state.ivtEnabled = e.target.checked;
      document.getElementById('ivt-n-slider').disabled = !state.ivtEnabled;
      renderContinuityTab();
    });
    document.getElementById('ivt-n-slider').addEventListener('input', (e) => {
      state.ivtN = parseFloat(e.target.value);
      document.getElementById('ivt-n-val').textContent = state.ivtN.toFixed(2);
      renderContinuityTab();
    });

    // Differentiability tab controls
    document.getElementById('diff-h-slider').addEventListener('input', (e) => {
      state.diffH = parseFloat(e.target.value);
      document.getElementById('diff-h-val').textContent = (state.diffH >= 0 ? '+' : '') + state.diffH.toFixed(3);
      renderDiffTab();
    });
    document.getElementById('btn-h-right').addEventListener('click', () => animateDiffH(1));
    document.getElementById('btn-h-left').addEventListener('click', () => animateDiffH(-1));
    document.getElementById('btn-diff-zoom-in').addEventListener('click', () => {
      state.diffZoomLevel = Math.min(3, state.diffZoomLevel + 1);
      renderDiffTab();
    });
    document.getElementById('btn-diff-zoom-reset').addEventListener('click', () => {
      state.diffZoomLevel = 0;
      renderDiffTab();
    });
    document.getElementById('diff-show-deriv-graph').addEventListener('change', (e) => {
      state.showDerivGraph = e.target.checked;
      renderDiffTab();
    });
    document.getElementById('diff-param-enable').addEventListener('change', (e) => {
      state.diffParamEnabled = e.target.checked;
      document.getElementById('diff-p-slider').disabled = !state.diffParamEnabled;
      document.getElementById('diff-q-slider').disabled = !state.diffParamEnabled;
      renderDiffTab();
    });
    document.getElementById('diff-p-slider').addEventListener('input', (e) => {
      state.diffP = parseFloat(e.target.value);
      document.getElementById('diff-p-val').textContent = state.diffP.toFixed(1);
      renderDiffTab();
    });
    document.getElementById('diff-q-slider').addEventListener('input', (e) => {
      state.diffQ = parseFloat(e.target.value);
      document.getElementById('diff-q-val').textContent = state.diffQ.toFixed(1);
      renderDiffTab();
    });

    // Build step by step
    document.querySelectorAll('[data-story]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.buildStory = Number(btn.dataset.story);
        state.buildStep = 0;
        renderBuildTab();
      });
    });
    document.getElementById('btn-build-prev').addEventListener('click', () => {
      if (state.buildStep > 0) { state.buildStep--; renderBuildTab(); }
    });
    document.getElementById('btn-build-next').addEventListener('click', () => {
      if (state.buildStep < BUILD_STORIES[state.buildStory].steps.length - 1) { state.buildStep++; renderBuildTab(); }
    });

    // Challenge controls
    document.getElementById('btn-ch-new').addEventListener('click', startChallengeRound);
    document.getElementById('btn-ch-play-again').addEventListener('click', startChallengeRound);
    document.getElementById('ch-timer-toggle').addEventListener('change', (e) => {
      state.chTimerOn = e.target.checked;
    });
    document.getElementById('btn-ch-submit').addEventListener('click', submitInteractiveChallenge);
    document.getElementById('btn-ch-next').addEventListener('click', () => {
      state.chIdx++;
      if (state.chIdx >= 10) finishChallengeRound();
      else { updateChallengeHUD(); renderChallengeQuestion(); }
    });
    document.getElementById('btn-ch-export-card').addEventListener('click', () => {
      const link = document.createElement('a');
      link.download = 'function-limit-explorer-scorecard.png';
      link.href = document.getElementById('scorecard-canvas').toDataURL('image/png');
      link.click();
    });

    // Header actions: Theme, Share, Presentation Mode
    document.getElementById('btn-theme').addEventListener('click', () => {
      state.dark = !state.dark;
      document.body.classList.toggle('dark-theme', state.dark);
      document.getElementById('btn-theme').textContent = state.dark ? '☀️ Light' : '🌙 Dark';
      renderCurrentTab();
    });

    document.getElementById('btn-share').addEventListener('click', () => {
      const url = encodeShareUrl();
      window.history.replaceState(null, '', url);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => showToast('Link copied!')).catch(() => showToast('Link updated in address bar!'));
      } else {
        showToast('Link updated in address bar!');
      }
    });

    document.getElementById('btn-presentation').addEventListener('click', () => {
      state.presentation = !state.presentation;
      document.body.classList.toggle('presentation-mode', state.presentation);
      const btn = document.getElementById('btn-presentation');
      btn.classList.toggle('active', state.presentation);
      btn.textContent = state.presentation ? '🖥️ Normal Mode' : '🖥️ Presentation Mode';
      setTimeout(() => {
        document.querySelectorAll('.js-plotly-plot').forEach((el) => {
          if (window.Plotly) Plotly.Plots.resize(el);
        });
      }, 120);
    });

    // Export PNG buttons on every graph
    document.querySelectorAll('[data-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const plotId = btn.dataset.export;
        if (window.Plotly) {
          Plotly.downloadImage(plotId, { format: 'png', width: 1200, height: 700, filename: `${plotId}-${Date.now()}` });
        }
      });
    });

    // Keyboard shortcuts (Arrow Left/Right step through Build tab or Presentation Mode tabs)
    document.addEventListener('keydown', (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      if (state.tab === 'build') {
        if (e.key === 'ArrowRight' && state.buildStep < BUILD_STORIES[state.buildStory].steps.length - 1) {
          state.buildStep++; renderBuildTab();
        } else if (e.key === 'ArrowLeft' && state.buildStep > 0) {
          state.buildStep--; renderBuildTab();
        }
      } else if (state.presentation) {
        const order = ['domain', 'limit', 'continuity', 'diff', 'build', 'challenge'];
        const i = order.indexOf(state.tab);
        if (e.key === 'ArrowRight' && i < order.length - 1) switchTab(order[i + 1]);
        else if (e.key === 'ArrowLeft' && i > 0) switchTab(order[i - 1]);
      }
    });
  }

  // Boot
  window.addEventListener('DOMContentLoaded', () => {
    const missing = [];
    if (!window.Plotly) missing.push('Plotly.js');
    if (!window.katex) missing.push('KaTeX');
    if (missing.length) {
      document.getElementById('cdn-missing').textContent = missing.join(', ');
      document.getElementById('cdn-warning').classList.add('visible');
    }

    loadBestScore();
    populatePresets();
    bindAllEvents();
    if (!hydrateFromUrl()) {
      loadPreset(PRESETS[0]);
    }
  });
})();
