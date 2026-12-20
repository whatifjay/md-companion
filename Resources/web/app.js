/* MD Companion — live-preview Markdown editor.
 *
 * The document is split into top-level Markdown blocks (paragraph, heading, list, …).
 * Each block is shown rendered. Double-clicking a block swaps it for a textarea with
 * its raw Markdown; clicking elsewhere (or Esc) renders it again. Every keystroke is
 * sent to the native side so the file is always in sync and can be saved at any time.
 */
(() => {
  'use strict';

  // ------------------------------------------------------------------ bridge
  const post = (type, payload) => {
    try { window.webkit.messageHandlers.mdcompanion.postMessage({ type, payload }); }
    catch (_) { if (window.__bridgeHook) window.__bridgeHook(type, payload); }
  };

  // ------------------------------------------------------------------ markdown setup
  const escapeHTML = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|tiff?|heic|avif|ico)$/i;

  marked.use({
    gfm: true,
    extensions: [
      { // [[Note]], [[Note|alias]], ![[image.png]]
        name: 'wikilink', level: 'inline',
        start(src) { const i = src.search(/!?\[\[/); return i < 0 ? undefined : i; },
        tokenizer(src) {
          const m = /^(!?)\[\[([^\]|\n]+?)(?:\|([^\]\n]+))?\]\]/.exec(src);
          if (!m) return;
          return { type: 'wikilink', raw: m[0], embed: !!m[1], target: m[2].trim(), label: (m[3] || m[2]).trim() };
        },
        renderer(t) {
          const [file, frag] = t.target.split('#');
          if (t.embed && IMG_EXT.test(file)) return `<img src="${escapeHTML(encodeURI(file))}" alt="${escapeHTML(t.label)}">`;
          if (!file) return `<a href="#${escapeHTML(encodeURIComponent(slug(frag || '')))}">${escapeHTML(t.label)}</a>`;
          const href = encodeURI(/\.[a-z0-9]{1,8}$/i.test(file) ? file : file + '.md');
          return `<a class="wikilink" href="${escapeHTML(href)}">${escapeHTML(t.label)}</a>`;
        }
      },
      { // ==highlight==
        name: 'highlight', level: 'inline',
        start(src) { const i = src.indexOf('=='); return i < 0 ? undefined : i; },
        tokenizer(src) {
          const m = /^==(?=\S)([^\n]*?\S)==/.exec(src);
          if (!m) return;
          return { type: 'highlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
        },
        renderer(t) { return `<mark>${this.parser.parseInline(t.tokens)}</mark>`; }
      }
    ]
  });

  // ------------------------------------------------------------------ state
  const docEl = document.getElementById('doc');
  let source = '';          // always "\n" line endings
  let crlf = false;         // file used \r\n — restored when sending back
  let blocks = [];          // [{raw, type, depth, token}]
  let els = [];             // DOM element per block (same index)
  let editing = null;       // active edit session, see startEdit()
  let sourceMode = false;
  let undoStack = [], redoStack = [];

  // ------------------------------------------------------------------ parsing
  const FRONTMATTER = /^---\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/;

  function splitBlocks(src) {
    const out = [];
    let rest = src;
    const fm = FRONTMATTER.exec(src);
    if (fm) { out.push({ raw: fm[0], type: 'frontmatter' }); rest = src.slice(fm[0].length); }
    if (rest) {
      let tokens;
      try { tokens = marked.lexer(rest); } catch (e) { tokens = null; }
      if (!tokens || tokens.map(t => t.raw).join('') !== rest) {
        out.push({ raw: rest, type: 'unknown' });            // never lose text
      } else {
        for (const t of tokens) {
          const last = out[out.length - 1];
          if (t.type === 'space' && last && last.type !== 'space') { last.raw += t.raw; continue; }
          out.push({ raw: t.raw, type: t.type, depth: t.depth, token: t });
        }
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ rendering
  function slug(text) {
    return text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]+/gu, '').replace(/\s+/g, '-');
  }

  function renderBlockHTML(b) {
    switch (b.type) {
      case 'space': return '';
      case 'frontmatter': return `<div class="fm-box">${escapeHTML(b.raw.trimEnd())}</div>`;
      case 'def': return `<div class="def-box">${escapeHTML(b.raw.trimEnd())}</div>`;
      case 'unknown': return marked.parse(b.raw);
      default:
        try { return marked.parser([b.token]); }
        catch (e) { return `<pre>${escapeHTML(b.raw)}</pre>`; }
    }
  }

  function decorate(el) {
    // task lists: make checkboxes clickable
    el.querySelectorAll('li').forEach(li => {
      const cb = li.querySelector(':scope > input[type=checkbox], :scope > p:first-child > input[type=checkbox]');
      if (!cb) return;
      li.classList.add('task');
      if (cb.checked) li.classList.add('done');
      cb.disabled = false;
    });
    // callouts: > [!type] Title
    el.querySelectorAll('blockquote').forEach(bq => {
      const p = bq.firstElementChild;
      if (!p || p.tagName !== 'P') return;
      const node = p.firstChild;
      if (!node || node.nodeType !== 3) return;
      const m = /^\[!([\w-]+)\][+-]?[ \t]*([^\n]*)\n?/.exec(node.textContent);
      if (!m) return;
      const kind = m[1].toLowerCase();
      bq.classList.add('callout', 'callout-' + kind);
      node.textContent = node.textContent.slice(m[0].length);
      const title = document.createElement('div');
      title.className = 'callout-title';
      title.textContent = m[2] || kind;
      // if the first paragraph held only the title line, keep the rest of it as body
      if (!p.textContent.trim() && p.children.length === 0) p.remove();
      bq.insertBefore(title, bq.firstChild);
    });
    // file:// links/images → our scheme
    el.querySelectorAll('img[src^="file://"], a[href^="file://"]').forEach(n => {
      const attr = n.tagName === 'IMG' ? 'src' : 'href';
      n.setAttribute(attr, n.getAttribute(attr).replace(/^file:\/\/(localhost)?/, 'mdreader://f'));
    });
  }

  function makeBlockEl(b) {
    const el = document.createElement('div');
    el.className = 'block ' + b.type + (b.depth ? ' h' + b.depth : '');
    el.innerHTML = renderBlockHTML(b);
    el.__raw = b.raw;
    decorate(el);
    return el;
  }

  function assignHeadingIds() {
    const seen = new Map();
    docEl.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(h => {
      let id = slug(h.textContent) || 'section';
      const n = seen.get(id) || 0;
      seen.set(id, n + 1);
      if (n) id += '-' + n;
      h.id = id;
    });
  }

  function isEmptyDoc() { return blocks.every(b => b.type === 'space' || !b.raw.trim()); }

  // Rebuild the view, reusing DOM nodes of unchanged blocks so scroll/position stay put.
  function render() {
    blocks = splitBlocks(source);
    const pool = new Map();
    for (const el of els) {
      if (!el.__raw && el.__raw !== '') continue;
      if (!pool.has(el.__raw)) pool.set(el.__raw, []);
      pool.get(el.__raw).push(el);
    }
    const next = blocks.map(b => {
      const list = pool.get(b.raw);
      if (list && list.length) return list.shift();
      return makeBlockEl(b);
    });
    // remove stale nodes, then put everything in order
    const keep = new Set(next);
    Array.from(docEl.children).forEach(c => { if (!keep.has(c)) c.remove(); });
    next.forEach((el, i) => { if (docEl.children[i] !== el) docEl.insertBefore(el, docEl.children[i] || null); });
    els = next;
    if (isEmptyDoc()) {
      const ph = document.createElement('div');
      ph.className = 'block placeholder';
      ph.textContent = 'Empty note — double-click to start writing.';
      docEl.appendChild(ph);
    }
    assignHeadingIds();
    if (currentEl && !els.includes(currentEl)) currentEl = null;
    emitContext();
  }

  // ------------------------------------------------------------------ syncing
  const toFile = s => crlf ? s.replace(/\n/g, '\r\n') : s;

  function joinRaw(from, to) { let s = ''; for (let i = from; i < to; i++) s += blocks[i].raw; return s; }

  // The full document as it would be with the current textarea contents applied.
  function composed() {
    if (!editing) return source;
    const v = editing.ta.value;
    if (editing.mode === 'source') return v;
    if (editing.mode === 'new') {
      if (!v.trim()) return source;
      const base = source.replace(/\s+$/, '');
      return base + (base ? '\n\n' : '') + v + '\n';
    }
    const i = editing.index;
    let raw;
    if (v === editing.text0) raw = blocks[i].raw;
    else if (v === '') raw = '';
    else raw = v + (editing.tail || (i < blocks.length - 1 ? '\n\n' : '\n'));
    return joinRaw(0, i) + raw + joinRaw(i + 1, blocks.length);
  }

  function notify() { post('changed', toFile(composed())); }

  function setSource(next, { record = true } = {}) {
    if (next === source) return;
    if (record) { undoStack.push(source); if (undoStack.length > 300) undoStack.shift(); redoStack = []; }
    source = next;
    render();
    notify();
  }

  // ------------------------------------------------------------------ textarea helpers
  function autosize(ta) {
    const se = document.scrollingElement, y = se.scrollTop;
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 'px';
    se.scrollTop = y;
  }

  function snapshot(ta) { return { v: ta.value, s: ta.selectionStart, e: ta.selectionEnd }; }

  function recordInput(ev) {
    const ed = editing; if (!ed) return;
    const now = Date.now();
    const typing = ev && ev.inputType === 'insertText' && ev.data && !/\s/.test(ev.data);
    const snap = snapshot(ed.ta);
    if (typing && ed.lastTyping && now - ed.lastTime < 1000 && ed.h === ed.hist.length - 1 && ed.h > 0) {
      ed.hist[ed.h] = snap;                      // coalesce a run of typing
    } else {
      ed.hist.length = ed.h + 1;
      ed.hist.push(snap); ed.h++;
    }
    ed.lastTyping = typing; ed.lastTime = now;
  }

  function restore(ta, snap) {
    ta.value = snap.v;
    ta.setSelectionRange(snap.s, snap.e);
    autosize(ta);
    scheduleLineNumbers();
    notify();
  }

  // Replace [s,e) with text inside the textarea, recording history.
  function replaceRange(ta, s, e, text, caret) {
    ta.setRangeText(text, s, e, 'end');
    if (caret != null) ta.setSelectionRange(caret, caret);
    autosize(ta);
    scheduleLineNumbers();
    recordInput(null);
    notify();
  }

  const LIST_LINE = /^([ \t]*)([-*+]|(\d+)([.)]))([ \t]+)(\[[ xX]\][ \t]+)?(.*)$/;

  function onKeyDown(ev) {
    const ed = editing; if (!ed) return;
    const ta = ed.ta;
    if (ev.isComposing) return;

    if (ev.key === 'Escape' && ed.mode !== 'source') { ev.preventDefault(); commit(); return; }
    if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && ed.mode !== 'source') { ev.preventDefault(); commit(); return; }

    const s = ta.selectionStart, e = ta.selectionEnd, v = ta.value;
    const lineStart = v.lastIndexOf('\n', s - 1) + 1;
    let lineEnd = v.indexOf('\n', s); if (lineEnd < 0) lineEnd = v.length;
    const line = v.slice(lineStart, lineEnd);
    const inFence = ed.type === 'code' || isInsideFence(v, lineStart);

    // Move between blocks with the arrow keys, like a single continuous document.
    if (ed.mode === 'block' && !ev.shiftKey && !ev.altKey && !ev.metaKey && s === e) {
      if (ev.key === 'ArrowUp' && lineStart === 0) { ev.preventDefault(); moveTo(-1); return; }
      if (ev.key === 'ArrowDown' && lineEnd === v.length) { ev.preventDefault(); moveTo(+1); return; }
    }

    if (ev.key === 'Enter' && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !inFence) {
      const m = LIST_LINE.exec(line);
      if (m && s === e && s >= lineStart + m[1].length + m[2].length) {
        ev.preventDefault();
        const [, indent, bullet, num, delim, gap, task, content] = m;
        if (!content.trim() && lineEnd === s) {            // empty item → end the list
          replaceRange(ta, lineStart, lineEnd, '', lineStart);
          return;
        }
        const marker = num ? (parseInt(num, 10) + 1) + delim : bullet;
        const ins = '\n' + indent + marker + gap + (task ? '[ ] ' : '');
        replaceRange(ta, s, e, ins);
        return;
      }
    }

    if (ev.key === 'Tab' && !ev.metaKey && !ev.ctrlKey) {
      ev.preventDefault();
      const isList = LIST_LINE.test(line);
      if (ev.shiftKey) {
        const m = /^(\t| {1,4})/.exec(line);
        if (m) replaceRange(ta, lineStart, lineStart + m[1].length, '', Math.max(lineStart, s - m[1].length));
      } else if (isList && s === e) {
        replaceRange(ta, lineStart, lineStart, '\t', s + 1);
      } else {
        replaceRange(ta, s, e, '\t');
      }
    }
  }

  function isInsideFence(v, upTo) {
    const before = v.slice(0, upTo);
    const fences = before.match(/^[ \t]{0,3}(```|~~~)/gm);
    return !!fences && fences.length % 2 === 1;
  }

  // ------------------------------------------------------------------ editing
  function placeCaret(ta, text, hint) {
    if (hint && hint.selectAll) { ta.setSelectionRange(0, text.length); return; }
    if (hint && hint.cell && window.Fmt && Fmt.tableAt({ v: text, s: text.indexOf('|') })) {
      const p = Fmt.cellOffset(text, hint.cell.row, hint.cell.col);
      ta.setSelectionRange(p, p); return;
    }
    if (hint && hint.caret === 'end') { ta.setSelectionRange(text.length, text.length); return; }
    if (hint && hint.word && hint.word.trim()) {
      const word = hint.word;
      const target = hint.totalLen ? (hint.prefixLen / hint.totalLen) * text.length : 0;
      let best = -1, bestDist = Infinity, i = text.indexOf(word);
      while (i >= 0) {
        const d = Math.abs(i - target);
        if (d < bestDist) { best = i; bestDist = d; }
        i = text.indexOf(word, i + 1);
      }
      if (best >= 0) {
        if (hint.wordOffset != null) { const p = best + hint.wordOffset; ta.setSelectionRange(p, p); }
        else ta.setSelectionRange(best, best + word.length);
        return;
      }
    }
    if (hint && hint.caret === 'start') { ta.setSelectionRange(0, 0); return; }
    if (hint && hint.totalLen && hint.prefixLen != null) {
      const p = Math.round((hint.prefixLen / hint.totalLen) * text.length);
      ta.setSelectionRange(p, p); return;
    }
    ta.setSelectionRange(text.length, text.length);
  }

  function makeTextarea(cls) {
    const ta = document.createElement('textarea');
    ta.className = cls;
    ta.spellcheck = true;
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('autocorrect', 'off');
    ta.rows = 1;
    ta.addEventListener('input', ev => { autosize(ta); recordInput(ev); notify(); });
    ta.addEventListener('keydown', onKeyDown);
    ta.addEventListener('keyup', emitContext);
    ta.addEventListener('mouseup', emitContext);
    ta.addEventListener('blur', () => {
      // Only finish editing when focus moved elsewhere in the page,
      // not when the whole window lost focus (switching apps).
      setTimeout(() => {
        if (editing && editing.ta === ta && editing.mode !== 'source' &&
            document.hasFocus() && document.activeElement !== ta) commit();
      }, 0);
    });
    return ta;
  }

  function beginSession(ed) {
    ed.hist = [snapshot(ed.ta)]; ed.h = 0; ed.lastTime = 0; ed.lastTyping = false;
    editing = ed;
    autosize(ed.ta);
    ed.ta.focus({ preventScroll: true });
    ensureVisible(ed.wrap);
  }

  function ensureVisible(el) {
    const r = el.getBoundingClientRect();
    if (r.top < 40) window.scrollBy(0, r.top - 60);
    else if (r.bottom > window.innerHeight - 20 && r.height < window.innerHeight - 100)
      window.scrollBy(0, r.bottom - window.innerHeight + 60);
  }

  function rawClass(b) {
    let c = 'raw raw-' + b.type;
    if (b.type === 'heading') c += ' raw-h' + b.depth;
    return c;
  }

  function startEdit(index, hint) {
    const b = blocks[index];
    if (!b || b.type === 'space') return;
    const tail = /\n*$/.exec(b.raw)[0];
    const text = b.raw.slice(0, b.raw.length - tail.length);
    const oldEl = els[index];
    const wrap = document.createElement('div');
    wrap.className = oldEl.className + ' editing';
    const ta = makeTextarea(rawClass(b));
    ta.value = text;
    wrap.appendChild(ta);
    oldEl.replaceWith(wrap);
    beginSession({ mode: 'block', index, type: b.type, ta, wrap, oldEl, text0: text, tail });
    placeCaret(ta, text, hint);
    emitContext();
  }

  function startNew() {
    if (editing) commit();
    docEl.querySelectorAll('.placeholder').forEach(p => p.remove());
    const wrap = document.createElement('div');
    wrap.className = 'block paragraph editing';
    const ta = makeTextarea('raw raw-paragraph');
    wrap.appendChild(ta);
    docEl.appendChild(wrap);
    beginSession({ mode: 'new', type: 'paragraph', ta, wrap, text0: '' });
  }

  // Finish editing the current block and render it.
  function commit() {
    const ed = editing; if (!ed) return;
    if (ed.mode === 'source') return;
    const next = composed();
    editing = null;
    if (next === source) {                         // nothing changed
      if (ed.mode === 'block') ed.wrap.replaceWith(ed.oldEl);
      else { ed.wrap.remove(); render(); }
      return;
    }
    setSource(next);                               // render() drops the textarea and re-renders
    if (ed.mode === 'block') {
      const el = els[Math.min(ed.index, els.length - 1)];
      if (el) setCurrent(el, {});
    }
  }

  function moveTo(dir) {
    const ed = editing; if (!ed || ed.mode !== 'block') return;
    // remember the neighbour element so we can find it again after re-rendering
    let j = ed.index + dir;
    while (j >= 0 && j < blocks.length && blocks[j].type === 'space') j += dir;
    if (j < 0 || j >= blocks.length) return;
    const neighbour = els[j];
    commit();
    let k = els.indexOf(neighbour);
    if (k < 0) k = Math.max(0, Math.min(blocks.length - 1, j));
    startEdit(k, { caret: dir < 0 ? 'end' : 'start' });
  }

  // ------------------------------------------------------------------ caret hints & current block
  const WORDCH = /[\p{L}\p{N}_]/u;

  // Describe where the user clicked / what they selected inside a rendered block,
  // so the raw textarea can put the caret (or selection) at the same spot.
  function hintFor(blockEl, target) {
    const hint = {};
    const td = target && target.closest && target.closest('td, th');
    if (td && blockEl.contains(td)) {
      const table = td.closest('table');
      hint.cell = { row: Array.from(table.rows).indexOf(td.parentElement), col: td.cellIndex };
    }
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return hint;
    const r = sel.getRangeAt(0);
    if (!blockEl.contains(r.startContainer)) return hint;
    try {
      const pre = document.createRange();
      pre.setStart(blockEl, 0);
      pre.setEnd(r.startContainer, r.startOffset);
      hint.prefixLen = pre.toString().length;
    } catch (_) { return hint; }
    const full = blockEl.textContent;
    hint.totalLen = full.length;
    const selText = sel.toString();
    if (selText) { hint.word = selText; return hint; }
    let a = hint.prefixLen, b = hint.prefixLen;
    while (a > 0 && WORDCH.test(full[a - 1])) a--;
    while (b < full.length && WORDCH.test(full[b])) b++;
    if (b > a) { hint.word = full.slice(a, b); hint.wordOffset = hint.prefixLen - a; }
    return hint;
  }

  let currentEl = null, currentHint = {};
  function setCurrent(el, hint) {
    if (currentEl && currentEl !== el) currentEl.classList.remove('current');
    currentEl = el;
    currentHint = hint || {};
    if (el) el.classList.add('current');
    emitContext();
  }

  function emitContext() { document.dispatchEvent(new Event('mdc:context')); }

  // ------------------------------------------------------------------ formatting (toolbar & Format menu)
  // Make sure there is a textarea to apply a formatting command to. Returns true when
  // the edit was started just for this command (so it can be rendered again afterwards).
  function ensureEditing(kind) {
    if (editing) return false;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount) {
      const n = sel.getRangeAt(0).startContainer;
      const el = (n.nodeType === 1 ? n : n.parentElement).closest('.block');
      if (el && els.includes(el) && blocks[els.indexOf(el)].type !== 'space') {
        const hint = hintFor(el, null);
        setCurrent(el, Object.assign({}, hint));
        startEdit(els.indexOf(el), hint);
        return true;
      }
    }
    if (currentEl && els.includes(currentEl) && blocks[els.indexOf(currentEl)].type !== 'space') {
      const i = els.indexOf(currentEl), b = blocks[i];
      const hint = Object.assign({}, currentHint);
      if (kind === 'insert') { delete hint.word; hint.caret = 'end'; }
      if (kind === 'line' && (b.type === 'paragraph' || b.type === 'heading')) hint.selectAll = true;
      startEdit(i, hint);
      return true;
    }
    startNew();
    return true;
  }

  function applyFormat(kind, fn) {
    const auto = ensureEditing(kind);
    const ed = editing;
    if (!ed) return;
    const ta = ed.ta;
    const r = fn({ v: ta.value, s: ta.selectionStart, e: ta.selectionEnd });
    if (r) {
      ta.value = r.v;
      ta.setSelectionRange(r.s, r.e);
      autosize(ta);
      scheduleLineNumbers();
      recordInput(null);
      notify();
    }
    if (auto && (!r || !r.type) && ed.mode === 'block') {
      // started just for this command: show the result rendered again
      const i = ed.index;
      commit();
      const el = els[Math.min(i, els.length - 1)];
      if (el) setCurrent(el, currentHint);
    } else {
      ta.focus({ preventScroll: true });
    }
    emitContext();
  }

  const FORMATS = {
    bold: ['inline', st => Fmt.wrap(st, '**', 'bold text')],
    italic: ['inline', st => Fmt.wrap(st, '*', 'italic text')],
    strike: ['inline', st => Fmt.wrap(st, '~~', 'struck text')],
    highlight: ['inline', st => Fmt.wrap(st, '==', 'highlighted text')],
    code: ['inline', st => Fmt.wrap(st, '`', 'code')],
    link: ['inline', st => Fmt.link(st)],
    p: ['line', st => Fmt.heading(st, 0)],
    h1: ['line', st => Fmt.heading(st, 1)], h2: ['line', st => Fmt.heading(st, 2)],
    h3: ['line', st => Fmt.heading(st, 3)], h4: ['line', st => Fmt.heading(st, 4)],
    h5: ['line', st => Fmt.heading(st, 5)], h6: ['line', st => Fmt.heading(st, 6)],
    bullet: ['line', st => Fmt.list(st, 'bullet')],
    number: ['line', st => Fmt.list(st, 'number')],
    task: ['line', st => Fmt.list(st, 'task')],
    quote: ['line', st => Fmt.quote(st)],
    indent: ['line', st => Fmt.indent(st, 1)],
    outdent: ['line', st => Fmt.indent(st, -1)],
    codeblock: ['insert', st => Fmt.codeBlock(st)],
    divider: ['insert', st => Fmt.divider(st)],
  };

  function format(name, arg) {
    if (name === 'undo') return app.undo();
    if (name === 'redo') return app.redo();
    if (name === 'source') return app.toggleSource();
    if (name === 'image') {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.mdcompanion) {
        post('pickImage');
      } else {
        applyFormat('insert', st => Fmt.image(st));
      }
      return;
    }
    if (name === 'table') {
      const [r, c] = arg || [3, 3];
      return applyFormat('insert', st => Fmt.newTable(st, r, c));
    }
    if (name === 'callout') return applyFormat('line', st => Fmt.callout(st, arg || 'note'));
    if (name.startsWith('table:')) {
      const op = name.slice(6);
      return applyFormat('table', st => Fmt.tableOp(st, op));
    }
    const f = FORMATS[name];
    if (f) applyFormat(f[0], f[1]);
  }

  function context() {
    if (editing) {
      const ta = editing.ta;
      const st = { v: ta.value, s: ta.selectionStart, e: ta.selectionEnd };
      return { style: Fmt.lineStyle(st), table: !!Fmt.tableAt(st), source: sourceMode, editing: true };
    }
    if (currentEl && els.includes(currentEl)) {
      const b = blocks[els.indexOf(currentEl)];
      let style = 'p';
      if (b.type === 'heading') style = 'h' + b.depth;
      else if (b.type === 'code') style = 'code';
      else if (b.type === 'blockquote') style = 'quote';
      else if (b.type === 'list') style = b.token && b.token.ordered ? 'number' : (/\[[ xX]\]/.test(b.raw) ? 'task' : 'bullet');
      return { style, table: b.type === 'table', source: sourceMode, editing: false };
    }
    return { style: 'p', table: false, source: sourceMode, editing: false };
  }

  // ------------------------------------------------------------------ mouse
  docEl.addEventListener('dblclick', ev => {
    if (sourceMode) return;
    const t = ev.target;
    if (t.closest('textarea') || t.closest('a') || t.closest('input')) return;
    if (t.closest('.placeholder')) { ev.preventDefault(); startNew(); return; }
    const blockEl = t.closest('.block');
    if (!blockEl || blockEl.parentNode !== docEl) {
      // double-click in the empty space below the last block → new paragraph at the end
      const last = docEl.lastElementChild;
      if (!last || ev.clientY > last.getBoundingClientRect().bottom) { ev.preventDefault(); startNew(); }
      return;
    }
    // work out where in the block the click was, to put the caret there
    const hint = hintFor(blockEl, t);
    if (editing) commit();
    const index = els.indexOf(blockEl);
    if (index < 0) return;
    ev.preventDefault();
    startEdit(index, hint);
  });

  docEl.addEventListener('click', ev => {
    const blockEl = ev.target.closest('.block');
    if (!sourceMode && blockEl && blockEl.parentNode === docEl && els.includes(blockEl)) {
      setCurrent(blockEl, hintFor(blockEl, ev.target));
    }
    const cb = ev.target.closest('input[type=checkbox]');
    if (cb && !sourceMode) {
      ev.preventDefault();
      toggleTask(cb);
      return;
    }
    const a = ev.target.closest('a[href]');
    if (a) {
      const href = a.getAttribute('href');
      if (href.startsWith('#')) {
        ev.preventDefault();
        const id = decodeURIComponent(href.slice(1));
        const target = document.getElementById(id) || document.getElementById(slug(id));
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      // other links are handled natively (browser / open file)
      return;
    }
  });

  function toggleTask(cb) {
    const blockEl = cb.closest('.block');
    const index = els.indexOf(blockEl);
    if (index < 0) return;
    const boxes = Array.from(blockEl.querySelectorAll('input[type=checkbox]'));
    const n = boxes.indexOf(cb);
    const raw = blocks[index].raw;
    const re = /^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+)\[([ xX])\]/gm;
    let m, k = 0, out = null;
    while ((m = re.exec(raw))) {
      if (k++ === n) {
        const pos = m.index + m[1].length + 1;
        out = raw.slice(0, pos) + (m[2] === ' ' ? 'x' : ' ') + raw.slice(pos + 1);
        break;
      }
    }
    if (out == null) return;
    setSource(joinRaw(0, index) + out + joinRaw(index + 1, blocks.length));
  }

  // ------------------------------------------------------------------ source mode
  function setSourceMode(on) {
    if (on === sourceMode) return;
    if (!on) {
      const v = editing && editing.mode === 'source' ? editing.ta.value : source;
      editing = null;
      lineNumbers = null;
      sourceMode = false;
      document.body.classList.remove('source');
      docEl.innerHTML = '';
      els = [];
      if (v !== source) { setSource(v); } else render();
      return;
    }
    if (editing) commit();
    sourceMode = true;
    document.body.classList.add('source');
    const y = document.scrollingElement.scrollTop;
    docEl.innerHTML = '';
    els = [];
    const wrap = document.createElement('div');
    wrap.className = 'block source-wrap';
    const gutter = document.createElement('div');
    gutter.className = 'gutter';
    gutter.setAttribute('aria-hidden', 'true');
    const ta = makeTextarea('raw source-mode');
    ta.value = source;
    const mirror = document.createElement('div');
    mirror.className = 'source-mirror';
    mirror.setAttribute('aria-hidden', 'true');
    wrap.append(gutter, ta, mirror);
    docEl.appendChild(wrap);
    beginSession({ mode: 'source', type: 'source', ta, wrap, text0: source });
    ta.setSelectionRange(0, 0);
    lineNumbers = { gutter, mirror, ta, lastActive: -1 };
    for (const ev of ['input', 'keyup', 'mouseup', 'select', 'focus']) ta.addEventListener(ev, scheduleLineNumbers);
    updateLineNumbers();
    document.scrollingElement.scrollTop = y;
  }

  // ------------------------------------------------------------------ line numbers (source mode)
  // Each number is given the height of its line as laid out in the textarea, so numbers
  // stay next to the right line even when long lines wrap.
  let lineNumbers = null, lineNumbersQueued = false;
  function scheduleLineNumbers() {
    if (lineNumbersQueued) return;
    lineNumbersQueued = true;
    requestAnimationFrame(() => { lineNumbersQueued = false; updateLineNumbers(); });
  }
  function updateLineNumbers() {
    const ln = lineNumbers;
    if (!ln || !ln.ta.isConnected) { lineNumbers = null; return; }
    const { gutter, mirror, ta } = ln;
    const lines = ta.value.split('\n');
    mirror.style.width = ta.clientWidth + 'px';
    while (mirror.childElementCount > lines.length) mirror.lastChild.remove();
    while (mirror.childElementCount < lines.length) mirror.appendChild(document.createElement('div'));
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i] || '\u200b';
      const m = mirror.children[i];
      if (m.textContent !== t) m.textContent = t;
    }
    while (gutter.childElementCount > lines.length) gutter.lastChild.remove();
    while (gutter.childElementCount < lines.length) {
      const d = document.createElement('div');
      d.textContent = gutter.childElementCount + 1;
      gutter.appendChild(d);
    }
    for (let i = 0; i < lines.length; i++) {
      const h = mirror.children[i].getBoundingClientRect().height + 'px';
      const g = gutter.children[i];
      if (g.style.height !== h) g.style.height = h;
    }
    // highlight the line with the caret
    const active = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
    if (active !== ln.lastActive) {
      if (gutter.children[ln.lastActive]) gutter.children[ln.lastActive].classList.remove('active');
      if (gutter.children[active]) gutter.children[active].classList.add('active');
      ln.lastActive = active;
    }
  }
  window.addEventListener('resize', scheduleLineNumbers);

  // ------------------------------------------------------------------ find
  const findbar = document.getElementById('findbar');
  const findinput = document.getElementById('findinput');
  const findstatus = document.getElementById('findstatus');
  function showFind() {
    findbar.hidden = false;
    const sel = window.getSelection().toString();
    if (sel && !sel.includes('\n')) findinput.value = sel;
    findinput.focus(); findinput.select();
  }
  function findNext(backwards) {
    const q = findinput.value;
    if (!q) { showFind(); return; }
    const ok = window.find(q, false, !!backwards, true, false, false, false);
    findstatus.textContent = ok ? '' : 'Not found';
  }
  findinput.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); findNext(ev.shiftKey); findinput.focus(); }
    if (ev.key === 'Escape') { ev.preventDefault(); findbar.hidden = true; findstatus.textContent = ''; }
  });
  findinput.addEventListener('input', () => { findstatus.textContent = ''; });

  const ACCENT_HEX = { blue: '4A86C8', lavender: '8467D0', mint: '3A9878', rose: 'CF5F88', peach: 'D27A3F', lemon: 'B08D1C' };

  // ------------------------------------------------------------------ public API (called from Swift)
  window.app = {
    load(text, opts = {}) {
      if (opts.base) document.querySelector('base').href = opts.base;
      text = String(text || '').replace(/^\uFEFF/, '');
      crlf = /\r\n/.test(text);
      const next = text.replace(/\r\n?/g, '\n');
      const y = document.scrollingElement.scrollTop;
      const wasSource = sourceMode;
      editing = null;
      sourceMode = false;
      document.body.classList.remove('source');
      docEl.innerHTML = '';
      els = [];
      source = next;
      undoStack = []; redoStack = [];
      render();
      if (wasSource) setSourceMode(true);
      if (opts.keepScroll) document.scrollingElement.scrollTop = y;
    },
    setBase(base) { document.querySelector('base').href = base; },
    text() { return toFile(composed()); },
    commit() { commit(); },
    toggleSource() { setSourceMode(!sourceMode); emitContext(); return sourceMode; },
    isSourceMode() { return sourceMode; },
    showFind, findNext,
    format,
    context,
    insertImage(path, alt) {
      applyFormat('insert', st => Fmt.image(st, path, alt));
    },
    // accent colour: 'blue', 'lavender', 'mint', 'rose', 'peach', 'lemon'
    setAccent(name) {
      document.documentElement.dataset.accent = name || 'blue';
    },
    chooseAccent(name) {
      app.setAccent(name);
      post('setAccent', name);            // the app remembers it and updates other windows
    },
    // Word export: builds the .docx in the page and hands it to the app to save
    async exportDocx(name) {
      try {
        if (!window.DocxExport) throw new Error('Word export is not available');
        const accent = ACCENT_HEX[document.documentElement.dataset.accent] || ACCENT_HEX.blue;
        const title = String(name || '').replace(/\.[^.]+$/, '');
        const base64 = await DocxExport.build(composed(), { title, accent });
        post('docxReady', base64);
        return base64;
      } catch (e) {
        post('exportError', String(e && e.message || e));
        throw e;
      }
    },
    exportPDF() { post('exportPDF'); },
    requestDocx() { post('exportDocx'); },
    // before printing / PDF: finish any edit and show the rendered page
    prepareForPrint() {
      if (sourceMode) { setSourceMode(false); emitContext(); }
      else commit();
    },
    setToolbar(on) {
      document.body.classList.toggle('ribbon-on', !!on);
      const rb = document.getElementById('ribbon');
      if (rb) rb.hidden = !on;
    },
    undo() {
      const ed = editing;
      if (ed && ed.h > 0) { ed.h--; restore(ed.ta, ed.hist[ed.h]); return; }
      if (ed && ed.mode !== 'source') commit();
      if (ed && ed.mode === 'source') return;
      if (!undoStack.length) return;
      redoStack.push(source);
      source = undoStack.pop();
      render(); notify();
    },
    redo() {
      const ed = editing;
      if (ed && ed.h < ed.hist.length - 1) { ed.h++; restore(ed.ta, ed.hist[ed.h]); return; }
      if (ed) return;
      if (!redoStack.length) return;
      undoStack.push(source);
      source = redoStack.pop();
      render(); notify();
    },
    // test helpers
    _state() { return { source, blocks: blocks.map(b => ({ type: b.type, raw: b.raw })), editing: editing && { mode: editing.mode, index: editing.index, value: editing.ta.value } }; },
    _edit(i, hint) { startEdit(i, hint); },
    _new() { startNew(); },
  };

  render();
  if (window.Ribbon) window.Ribbon.init();
  post('ready');
})();
