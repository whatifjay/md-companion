/* MD Companion — Markdown formatting operations.
 *
 * Every function takes the textarea state {v, s, e} (value, selection start, end) and
 * returns a new state, or null if it does nothing. `type: true` in the result means the
 * user is expected to type next (a placeholder is selected), so the block stays in edit mode.
 */
(() => {
  'use strict';

  const HEAD_RE = /^#{1,6}[ \t]+/;
  const LIST_RE = /^([ \t]*)([-*+]|\d+[.)])[ \t]+(\[[ xX]\][ \t]+)?/;
  const BULLET_RE = /^[ \t]*[-*+][ \t]+(?!\[[ xX]\])/;
  const NUMBER_RE = /^[ \t]*\d+[.)][ \t]+/;
  const TASK_RE = /^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+/;
  const QUOTE_RE = /^[ \t]{0,3}>[ \t]?/;
  const SEP_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

  // ---------------------------------------------------------------- lines
  function lineRange(v, s, e) {
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let end = e;
    if (e > s && v[e - 1] === '\n') end = e - 1;       // selection ending at a line start
    let le = v.indexOf('\n', end);
    if (le < 0) le = v.length;
    return [ls, le];
  }

  function mapLines(st, fn) {
    const { v, s, e } = st;
    const [ls, le] = lineRange(v, s, e);
    const old = v.slice(ls, le);
    const lines = old.split('\n');
    const next = fn(lines).join('\n');
    const out = v.slice(0, ls) + next + v.slice(le);
    if (s === e) {
      const caret = Math.max(ls, Math.min(ls + next.length, s + (next.length - old.length)));
      return { v: out, s: caret, e: caret };
    }
    return { v: out, s: ls, e: ls + next.length };
  }

  const nonEmpty = lines => {
    const ne = lines.filter(l => l.trim());
    return ne.length ? ne : lines;
  };
  const stripMarks = l => l.replace(HEAD_RE, '').replace(LIST_RE, '$1').replace(QUOTE_RE, '');

  function heading(st, level) {
    return mapLines(st, lines => lines.map((l, i) => {
      if (!l.trim() && lines.length > 1) return l;
      const body = l.replace(HEAD_RE, '').replace(LIST_RE, '').replace(QUOTE_RE, '');
      return level ? '#'.repeat(level) + ' ' + body : body;
    }));
  }

  function list(st, kind) {
    const test = { bullet: BULLET_RE, number: NUMBER_RE, task: TASK_RE }[kind];
    return mapLines(st, lines => {
      const already = nonEmpty(lines).every(l => test.test(l));
      let n = 0;
      return lines.map(l => {
        if (!l.trim() && lines.length > 1) return l;
        if (already) return l.replace(LIST_RE, '$1');
        const indent = /^[ \t]*/.exec(l)[0];
        const body = l.slice(indent.length).replace(HEAD_RE, '').replace(LIST_RE, '').replace(QUOTE_RE, '');
        const mark = kind === 'number' ? (++n) + '. ' : kind === 'task' ? '- [ ] ' : '- ';
        return indent + mark + body;
      });
    });
  }

  function quote(st) {
    return mapLines(st, lines => {
      const already = nonEmpty(lines).every(l => QUOTE_RE.test(l));
      return lines.map(l => already ? l.replace(QUOTE_RE, '') : (l.trim() ? '> ' + l : '>'));
    });
  }

  function indent(st, dir) {
    return mapLines(st, lines => lines.map(l => {
      if (dir > 0) return l.trim() || lines.length === 1 ? '\t' + l : l;
      return l.replace(/^(\t| {1,4})/, '');
    }));
  }

  // ---------------------------------------------------------------- inline
  const WORD = /[\p{L}\p{N}_'’-]/u;

  function runLength(str, ch, fromEnd) {
    let n = 0;
    if (fromEnd) { for (let i = str.length - 1; i >= 0 && str[i] === ch; i--) n++; }
    else { for (let i = 0; i < str.length && str[i] === ch; i++) n++; }
    return n;
  }

  // Is the selection already wrapped in `marker`? For "*" make sure it is italic, not bold.
  function wrappedBy(before, after, marker) {
    if (marker.length === 1 && marker === '*') {
      const a = runLength(before, '*', true), b = runLength(after, '*', false);
      return a % 2 === 1 && b % 2 === 1;
    }
    return before.endsWith(marker) && after.startsWith(marker);
  }

  function wrap(st, marker, placeholder) {
    let { v, s, e } = st;
    const m = marker.length;
    if (s === e) {
      // no selection: use the word under the caret, or insert a placeholder
      let a = s, b = s;
      while (a > 0 && WORD.test(v[a - 1])) a--;
      while (b < v.length && WORD.test(v[b])) b++;
      if (a === b) {
        const out = v.slice(0, s) + marker + placeholder + marker + v.slice(e);
        return { v: out, s: s + m, e: s + m + placeholder.length, type: true };
      }
      s = a; e = b;
    }
    // keep surrounding spaces outside the markers
    while (s < e && /\s/.test(v[s])) s++;
    while (e > s && /\s/.test(v[e - 1])) e--;
    const sel = v.slice(s, e);
    const before = v.slice(0, s), after = v.slice(e);
    if (sel.length >= 2 * m && sel.startsWith(marker) && sel.endsWith(marker) &&
        (marker !== '*' || (runLength(sel, '*', false) % 2 === 1))) {
      const inner = sel.slice(m, sel.length - m);
      return { v: before + inner + after, s, e: s + inner.length };
    }
    if (wrappedBy(before, after, marker)) {
      return { v: before.slice(0, -m) + sel + after.slice(m), s: s - m, e: e - m };
    }
    return { v: before + marker + sel + marker + after, s: s + m, e: e + m };
  }

  function link(st) {
    const { v, s, e } = st;
    const sel = v.slice(s, e);
    if (/^(https?:\/\/|mailto:)\S+$/.test(sel.trim())) {
      const out = v.slice(0, s) + '[](' + sel.trim() + ')' + v.slice(e);
      return { v: out, s: s + 1, e: s + 1, type: true };
    }
    const text = sel || 'link text';
    const out = v.slice(0, s) + '[' + text + '](https://)' + v.slice(e);
    if (sel) {
      const p = s + text.length + 3;
      return { v: out, s: p, e: p + 'https://'.length, type: true };
    }
    return { v: out, s: s + 1, e: s + 1 + text.length, type: true };
  }

  function linkTarget(path) {
    return /[\s()<>]/.test(path) ? '<' + path + '>' : path;
  }

  function image(st, path, alt) {
    const { v, s, e } = st;
    if (!path) {
      const out = v.slice(0, s) + '![](image.png)' + v.slice(e);
      return { v: out, s: s + 4, e: s + 13, type: true };
    }
    const md = '![' + (alt || '') + '](' + linkTarget(path) + ')';
    // images go on their own line
    return insertBlock(st, md, md.length, md.length);
  }

  // ---------------------------------------------------------------- blocks
  // Insert a block of text after the current line, separated by blank lines.
  function insertBlock(st, text, selFrom, selTo, type) {
    const { v, s, e } = st;
    let pos;
    if (s !== e) pos = lineRange(v, s, e)[1];
    else {
      const [ls, le] = lineRange(v, s, s);
      pos = v.slice(ls, le).trim() ? le : s;
    }
    const before = v.slice(0, pos), after = v.slice(pos);
    const pre = before === '' || /\n\n$/.test(before) ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const post = after === '' ? '' : /^\n\n/.test(after) ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const out = before + pre + text + post + after;
    const base = pos + pre.length;
    return { v: out, s: base + (selFrom ?? text.length), e: base + (selTo ?? selFrom ?? text.length), type: type !== false };
  }

  function codeBlock(st) {
    const { v, s, e } = st;
    if (s !== e) {
      const r = mapLines(st, lines => ['```', ...lines, '```']);
      return r;
    }
    return insertBlock(st, '```\n\n```', 4, 4);
  }

  function callout(st, kind) {
    const { v, s, e } = st;
    const [ls, le] = lineRange(v, s, e);
    const title = kind.charAt(0).toUpperCase() + kind.slice(1);
    if (s !== e || v.slice(ls, le).trim()) {
      return mapLines(st, lines => {
        const body = lines.map(l => l.replace(QUOTE_RE, ''));
        return ['> [!' + kind + '] ' + title, ...body.map(l => l.trim() ? '> ' + l : '>')];
      });
    }
    const text = '> [!' + kind + '] ' + title + '\n> ';
    return insertBlock(st, text, text.length, text.length);
  }

  function divider(st) {
    return insertBlock(st, '---', 3, 3, false);
  }

  // ---------------------------------------------------------------- tables
  function splitRow(line) {
    let t = line.trim();
    if (t.startsWith('|')) t = t.slice(1);
    if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
    const cells = [];
    let cur = '', inCode = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (ch === '\\' && i + 1 < t.length) { cur += ch + t[++i]; continue; }
      if (ch === '`') inCode = !inCode;
      if (ch === '|' && !inCode) { cells.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  function alignOf(cell) {
    const c = cell.trim();
    const l = c.startsWith(':'), r = c.endsWith(':');
    return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
  }

  // Find the table around the caret. Returns null when the caret isn't in a table.
  function tableAt(st) {
    const { v, s } = st;
    const lines = v.split('\n');
    const starts = [];
    let off = 0;
    for (const l of lines) { starts.push(off); off += l.length + 1; }
    let li = 0;
    while (li + 1 < lines.length && starts[li + 1] <= s) li++;
    const isRow = l => l.includes('|') && l.trim() !== '';
    if (!isRow(lines[li])) return null;
    let a = li, b = li;
    while (a > 0 && isRow(lines[a - 1])) a--;
    while (b + 1 < lines.length && isRow(lines[b + 1])) b++;
    // the separator must be the second line of the table
    let sepAt = -1;
    for (let i = a; i < b; i++) if (SEP_RE.test(lines[i + 1]) && !SEP_RE.test(lines[i])) { sepAt = i + 1; break; }
    if (sepAt < 0) return null;
    a = sepAt - 1;
    if (li < a) return null;                       // caret is above the table
    const rows = [], rowLines = [];
    for (let i = a; i <= b; i++) {
      if (i === sepAt) continue;
      rows.push(splitRow(lines[i]));
      rowLines.push(i);
    }
    const aligns = splitRow(lines[sepAt]).map(alignOf);
    // caret position → row / column
    let caretRow = li === sepAt ? 0 : rowLines.indexOf(li);
    const line = lines[li], col = s - starts[li];
    let pipes = 0, inCode = false;
    for (let i = 0; i < col && i < line.length; i++) {
      if (line[i] === '\\') { i++; continue; }
      if (line[i] === '`') inCode = !inCode;
      if (line[i] === '|' && !inCode) pipes++;
    }
    const lead = line.trim().startsWith('|') ? 1 : 0;
    const ncol = Math.max(...rows.map(r => r.length), aligns.length);
    const caretCol = Math.max(0, Math.min(ncol - 1, pipes - lead));
    const start = starts[a];
    const end = starts[b] + lines[b].length;
    return { start, end, rows, aligns, caretRow, caretCol, ncol };
  }

  function formatTable(rows, aligns) {
    const ncol = Math.max(1, ...rows.map(r => r.length), aligns.length);
    const grid = rows.map(r => Array.from({ length: ncol }, (_, i) => r[i] ?? ''));
    const al = Array.from({ length: ncol }, (_, i) => aligns[i] ?? null);
    const w = Array.from({ length: ncol }, (_, i) => Math.max(3, ...grid.map(r => [...r[i]].length)));
    const pad = (c, i) => c + ' '.repeat(w[i] - [...c].length);
    const line = r => '| ' + r.map(pad).join(' | ') + ' |';
    const sep = '| ' + al.map((a, i) => {
      const n = w[i];
      if (a === 'center') return ':' + '-'.repeat(n - 2) + ':';
      if (a === 'right') return '-'.repeat(n - 1) + ':';
      if (a === 'left') return ':' + '-'.repeat(n - 1);
      return '-'.repeat(n);
    }).join(' | ') + ' |';
    return [line(grid[0]), sep, ...grid.slice(1).map(line)].join('\n');
  }

  // Offset of the start of the text in cell (row, col) of a formatted table.
  function cellOffset(text, row, col) {
    const lines = text.split('\n');
    const li = Math.min(lines.length - 1, row === 0 ? 0 : row + 1);
    let off = 0;
    for (let i = 0; i < li; i++) off += lines[i].length + 1;
    const line = lines[li];
    let pipes = 0, i = 0;
    const want = (line.trim().startsWith('|') ? 1 : 0) + col;
    for (; i < line.length && pipes < want; i++) {
      if (line[i] === '\\') { i++; continue; }
      if (line[i] === '|') pipes++;
    }
    if (line[i] === ' ') i++;
    return off + i;
  }

  function newTable(st, rows, cols) {
    const grid = [Array.from({ length: cols }, (_, i) => 'Column ' + (i + 1))];
    for (let r = 0; r < rows - 1; r++) grid.push(Array(cols).fill(''));
    const text = formatTable(grid, []);
    return insertBlock(st, text, 2, 2 + 'Column 1'.length);
  }

  function tableOp(st, op) {
    const t = tableAt(st);
    if (!t) return null;
    const { v } = st;
    const rows = t.rows.map(r => Array.from({ length: t.ncol }, (_, i) => r[i] ?? ''));
    const aligns = Array.from({ length: t.ncol }, (_, i) => t.aligns[i] ?? null);
    let r = t.caretRow, c = t.caretCol;
    const blank = () => Array(rows[0].length).fill('');
    switch (op) {
      case 'rowAbove': { const at = Math.max(1, r); rows.splice(at, 0, blank()); r = at; break; }
      case 'rowBelow': rows.splice(r + 1, 0, blank()); r = r + 1; break;
      case 'colLeft': rows.forEach(row => row.splice(c, 0, '')); aligns.splice(c, 0, null); break;
      case 'colRight': rows.forEach(row => row.splice(c + 1, 0, '')); aligns.splice(c + 1, 0, null); c = c + 1; break;
      case 'deleteRow':
        if (r === 0) { if (rows.length < 2) return deleteTable(); rows.splice(0, 1); }   // next row becomes header
        else rows.splice(r, 1);
        r = Math.min(r, rows.length - 1);
        break;
      case 'deleteCol':
        if (rows[0].length < 2) return deleteTable();
        rows.forEach(row => row.splice(c, 1)); aligns.splice(c, 1);
        c = Math.min(c, rows[0].length - 1);
        break;
      case 'deleteTable': return deleteTable();
      case 'alignLeft': case 'alignCenter': case 'alignRight': {
        const a = op.slice(5).toLowerCase();
        aligns[c] = aligns[c] === a ? null : a;
        break;
      }
      case 'format': break;
      default: return null;
    }
    const text = formatTable(rows, aligns);
    const out = v.slice(0, t.start) + text + v.slice(t.end);
    const caret = t.start + cellOffset(text, r, c);
    return { v: out, s: caret, e: caret };

    function deleteTable() {
      let a = t.start, b = t.end;
      while (b < v.length && v[b] === '\n') b++;
      const out = v.slice(0, a) + v.slice(b);
      return { v: out, s: a, e: a };
    }
  }

  // ---------------------------------------------------------------- context
  // What kind of line is the caret on? Used to label the style menu.
  function lineStyle(st) {
    const { v, s } = st;
    const [ls, le] = lineRange(v, s, s);
    const line = v.slice(ls, le);
    const h = /^(#{1,6})[ \t]/.exec(line);
    if (h) return 'h' + h[1].length;
    if (isInFence(v, ls)) return 'code';
    if (TASK_RE.test(line)) return 'task';
    if (BULLET_RE.test(line)) return 'bullet';
    if (NUMBER_RE.test(line)) return 'number';
    if (QUOTE_RE.test(line)) return 'quote';
    return 'p';
  }

  function isInFence(v, upTo) {
    const fences = v.slice(0, upTo).match(/^[ \t]{0,3}(```|~~~)/gm);
    return !!fences && fences.length % 2 === 1;
  }

  window.Fmt = {
    heading, list, quote, indent, wrap, link, image, insertBlock, codeBlock, callout, divider,
    newTable, tableOp, tableAt, formatTable, cellOffset, lineStyle, splitRow,
  };
})();
