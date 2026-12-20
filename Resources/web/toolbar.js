/* MD Companion — Word-style formatting ribbon. Every button calls app.format(name, arg). */
(() => {
  'use strict';

  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(window.ICONS || {})[name] || ''}</svg>`;

  const STYLES = [
    ['p', 'Normal text', '⌥⌘0'],
    ['h1', 'Heading 1', '⌘1'], ['h2', 'Heading 2', '⌘2'], ['h3', 'Heading 3', '⌘3'],
    ['h4', 'Heading 4', '⌘4'], ['h5', 'Heading 5', '⌘5'], ['h6', 'Heading 6', '⌘6'],
  ];
  const STYLE_LABEL = {
    p: 'Normal text', h1: 'Heading 1', h2: 'Heading 2', h3: 'Heading 3', h4: 'Heading 4', h5: 'Heading 5',
    h6: 'Heading 6', bullet: 'Bulleted list', number: 'Numbered list', task: 'Checklist', quote: 'Quote', code: 'Code',
  };
  // Pastel accent colours: [id, label, pastel, deep]
  const ACCENTS = [
    ['blue', 'Blue', '#a9cbef', '#4a86c8'],
    ['lavender', 'Lavender', '#cbbcf3', '#8467d0'],
    ['mint', 'Mint', '#a6dfc7', '#3a9878'],
    ['rose', 'Rose', '#f5b8cd', '#cf5f88'],
    ['peach', 'Peach', '#f8cba8', '#d27a3f'],
    ['lemon', 'Lemon', '#f3e19a', '#b08d1c'],
  ];
  const CALLOUTS = [['note', 'Note'], ['tip', 'Tip'], ['info', 'Info'], ['warning', 'Warning'], ['danger', 'Danger'], ['quote', 'Quote']];

  let ribbon, styleBtn, tableGroup, paraGroup, sourceBtn, openMenu = null;

  function btn(iconName, title, onClick, extraClass) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rb-btn' + (extraClass ? ' ' + extraClass : '');
    b.title = title;
    b.setAttribute('aria-label', title.replace(/\s*\(.*\)$/, ''));
    b.innerHTML = icon(iconName);
    b.addEventListener('click', ev => { ev.preventDefault(); closeMenu(); onClick(b); });
    return b;
  }

  function labeled(b, text) {
    b.classList.add('rb-labeled');
    b.insertAdjacentHTML('beforeend', `<span>${text}</span>`);
    return b;
  }

  const cmd = (name, arg) => () => window.app.format(name, arg);

  function group(label, children, id) {
    const g = document.createElement('div');
    g.className = 'rb-group';
    if (id) g.id = id;
    const row = document.createElement('div');
    row.className = 'rb-row';
    children.forEach(c => row.appendChild(c));
    const l = document.createElement('div');
    l.className = 'rb-label';
    l.textContent = label;
    g.append(row, l);
    return g;
  }

  // ---------------------------------------------------------------- menus
  function closeMenu() {
    if (openMenu) { openMenu.el.remove(); openMenu.btn.classList.remove('open'); openMenu = null; }
  }

  function showMenu(anchor, build) {
    if (openMenu && openMenu.btn === anchor) { closeMenu(); return; }
    closeMenu();
    const m = document.createElement('div');
    m.className = 'rb-menu';
    m.addEventListener('mousedown', ev => ev.preventDefault());   // keep the editor's selection
    build(m);
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.top = (r.bottom + 4) + 'px';
    m.style.left = Math.max(6, Math.min(r.left, window.innerWidth - m.offsetWidth - 8)) + 'px';
    anchor.classList.add('open');
    openMenu = { el: m, btn: anchor };
  }

  function menuItem(m, html, onClick, cls) {
    const it = document.createElement('div');
    it.className = 'rb-item' + (cls ? ' ' + cls : '');
    it.innerHTML = html;
    it.addEventListener('click', () => { closeMenu(); onClick(); });
    m.appendChild(it);
    return it;
  }

  function dropdown(content, title, build, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rb-btn rb-drop' + (cls ? ' ' + cls : '');
    b.title = title;
    b.innerHTML = content + `<span class="rb-caret">${icon('chevron-down')}</span>`;
    b.addEventListener('click', ev => { ev.preventDefault(); showMenu(b, build); });
    return b;
  }

  function tableGrid(m) {
    const ROWS = 8, COLS = 10;
    const label = document.createElement('div');
    label.className = 'rb-grid-label';
    label.textContent = 'Insert table';
    const grid = document.createElement('div');
    grid.className = 'rb-grid';
    grid.style.gridTemplateColumns = `repeat(${COLS}, 16px)`;
    const cells = [];
    for (let r = 1; r <= ROWS; r++) for (let c = 1; c <= COLS; c++) {
      const cell = document.createElement('div');
      cell.className = 'rb-cell';
      cell.dataset.r = r; cell.dataset.c = c;
      cells.push(cell);
      grid.appendChild(cell);
    }
    grid.addEventListener('mouseover', ev => {
      const t = ev.target.closest('.rb-cell'); if (!t) return;
      const R = +t.dataset.r, C = +t.dataset.c;
      cells.forEach(x => x.classList.toggle('on', +x.dataset.r <= R && +x.dataset.c <= C));
      label.textContent = `${R} × ${C} table  (${R === 1 ? 'header only' : '1 header row + ' + (R - 1)})`;
    });
    grid.addEventListener('click', ev => {
      const t = ev.target.closest('.rb-cell'); if (!t) return;
      closeMenu();
      window.app.format('table', [+t.dataset.r, +t.dataset.c]);
    });
    m.classList.add('rb-menu-grid');
    m.append(label, grid);
  }

  // ---------------------------------------------------------------- build
  function build() {
    ribbon = document.getElementById('ribbon');
    ribbon.addEventListener('mousedown', ev => ev.preventDefault());  // never steal focus from the text

    styleBtn = dropdown('<span class="rb-style-label">Normal text</span>', 'Paragraph style', m => {
      STYLES.forEach(([k, label, key]) => menuItem(m,
        `<span class="rb-style-${k}">${label}</span><span class="rb-key">${key}</span>`,
        () => window.app.format(k), 'rb-style-item'));
    }, 'rb-style');

    const calloutBtn = dropdown(icon('info'), 'Callout', m => {
      CALLOUTS.forEach(([k, label]) => menuItem(m,
        `<span class="rb-swatch callout-${k}"></span>${label}`, () => window.app.format('callout', k)));
    });
    const tableBtn = dropdown(icon('table'), 'Insert table (⌥⌘T)', tableGrid);

    const deleteBtn = dropdown(icon('trash-2'), 'Delete…', m => {
      menuItem(m, 'Delete row', cmd('table:deleteRow'));
      menuItem(m, 'Delete column', cmd('table:deleteCol'));
      menuItem(m, 'Delete table', cmd('table:deleteTable'), 'danger');
    });

    const accentBtn = dropdown('<span class="rb-accent-dot"></span>', 'Accent colour', m => {
      const current = document.documentElement.dataset.accent || 'blue';
      ACCENTS.forEach(([k, label, pastel, deep]) => menuItem(m,
        `<span class="dot" style="background:${pastel};box-shadow:inset 0 0 0 1.5px ${deep}"></span>${label}<span class="check">✓</span>`,
        () => window.app.chooseAccent(k), 'rb-accent-item' + (k === current ? ' selected' : '')));
    });

    sourceBtn = btn('file-code', 'Show raw Markdown for the whole file (⌘E)', cmd('source'), 'rb-toggle');

    ribbon.append(
      group('Edit', [
        btn('undo-2', 'Undo (⌘Z)', cmd('undo')),
        btn('redo-2', 'Redo (⇧⌘Z)', cmd('redo')),
      ]),
      group('Style', [styleBtn]),
      group('Font', [
        btn('bold', 'Bold (⌘B)', cmd('bold')),
        btn('italic', 'Italic (⌘I)', cmd('italic')),
        btn('strikethrough', 'Strikethrough (⇧⌘X)', cmd('strike')),
        btn('highlighter', 'Highlight (⇧⌘H)', cmd('highlight')),
        btn('code', 'Inline code (⇧⌘C)', cmd('code')),
      ]),
      paraGroup = group('Paragraph', [
        btn('list', 'Bulleted list (⇧⌘8)', cmd('bullet')),
        btn('list-ordered', 'Numbered list (⇧⌘7)', cmd('number')),
        btn('list-todo', 'Checklist (⇧⌘9)', cmd('task')),
        btn('list-indent-decrease', 'Decrease indent (⌘[)', cmd('outdent')),
        btn('list-indent-increase', 'Increase indent (⌘])', cmd('indent')),
        btn('text-quote', 'Quote (⌥⌘Q)', cmd('quote')),
      ]),
      group('Insert', [
        btn('link', 'Link (⌘K)', cmd('link')),
        btn('image', 'Image…', cmd('image')),
        tableBtn,
        btn('square-code', 'Code block (⌥⌘C)', cmd('codeblock')),
        calloutBtn,
        btn('separator-horizontal', 'Divider (⌥⌘-)', cmd('divider')),
      ]),
      tableGroup = group('Table', [
        btn('rows-2-plus-top', 'Insert row above', cmd('table:rowAbove')),
        btn('rows-2-plus-bottom', 'Insert row below', cmd('table:rowBelow')),
        btn('columns-2-plus-left', 'Insert column left', cmd('table:colLeft')),
        btn('columns-2-plus-right', 'Insert column right', cmd('table:colRight')),
        deleteBtn,
        btn('text-align-start', 'Align column left', cmd('table:alignLeft')),
        btn('text-align-center', 'Center column', cmd('table:alignCenter')),
        btn('text-align-end', 'Align column right', cmd('table:alignRight')),
        btn('wand-sparkles', 'Tidy up table', cmd('table:format')),
      ], 'rb-table'),
      Object.assign(document.createElement('div'), { className: 'rb-spacer' }),
      group('Export', [
        labeled(btn('file-down', 'Export as PDF (⇧⌘E)', () => window.app.exportPDF()), 'PDF'),
        labeled(btn('file-text', 'Export as Word document (⌥⇧⌘E)', () => window.app.requestDocx()), 'Word'),
      ]),
      group('View', [accentBtn, sourceBtn]),
    );
    tableGroup.classList.add('rb-contextual');

    document.addEventListener('mousedown', ev => {
      if (openMenu && !openMenu.el.contains(ev.target) && !openMenu.btn.contains(ev.target)) closeMenu();
    });
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && openMenu) { ev.stopPropagation(); closeMenu(); } }, true);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', closeMenu, { passive: true });
    document.addEventListener('mdc:context', update);
    if (window.ResizeObserver) new ResizeObserver(() =>
      document.documentElement.style.setProperty('--ribbon-h', ribbon.offsetHeight + 'px')).observe(ribbon);
    update();
  }

  function update() {
    if (!ribbon || !window.app || !window.app.context) return;
    const ctx = window.app.context();
    styleBtn.querySelector('.rb-style-label').textContent = STYLE_LABEL[ctx.style] || 'Normal text';
    tableGroup.hidden = !ctx.table;
    paraGroup.hidden = !!ctx.table;          // lists/quotes don't apply inside a table
    sourceBtn.classList.toggle('active', !!ctx.source);
  }

  window.Ribbon = { init: build, update };
})();
