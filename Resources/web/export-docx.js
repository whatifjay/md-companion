/* MD Companion — export the note as a Word document (.docx).
 *
 * Builds a real Word file from the Markdown: Word's own Heading 1–6 styles, numbered and
 * bulleted lists, tables, code blocks, quotes, callouts, links and images.
 * Uses the bundled docx library (MIT), loaded the first time you export.
 */
(() => {
  'use strict';

  const SCRIPT_BASE = (document.currentScript && document.currentScript.src || '').replace(/[^/]*$/, '');
  let loading = null;
  function loadLibrary() {
    if (window.docx) return Promise.resolve(window.docx);
    if (!loading) loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SCRIPT_BASE + 'docx.js';
      s.onload = () => window.docx ? resolve(window.docx) : reject(new Error('Word library failed to load'));
      s.onerror = () => reject(new Error('Word library failed to load'));
      document.head.appendChild(s);
    });
    return loading;
  }

  const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': '\u00a0' };
  const decode = s => String(s || '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, m => ENTITIES[m]);
  const stripTags = s => decode(String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));

  const CALLOUT_COLORS = {
    note: '4A86C8', info: '3B82F6', todo: '3B82F6', abstract: '3B82F6', summary: '3B82F6',
    tip: '2FA36B', success: '2FA36B', check: '2FA36B', done: '2FA36B',
    warning: 'E0932B', caution: 'E0932B', attention: 'E0932B',
    danger: 'E5484D', error: 'E5484D', bug: 'E5484D', failure: 'E5484D',
    quote: '8A8F98', example: '8A8F98',
  };

  // ---------------------------------------------------------------- images
  const MAX_W = 600;   // px at 96 dpi ≈ 6.25 in, fits a Letter/A4 page with 1in margins

  async function loadImage(href) {
    try {
      const url = new URL(href, document.baseURI).href;
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      const bitmap = await createImageBitmap(blob);
      let w = bitmap.width, h = bitmap.height;
      let type = (blob.type.split('/')[1] || '').replace('jpeg', 'jpg');
      let data;
      if (['png', 'jpg', 'gif', 'bmp'].includes(type)) {
        data = new Uint8Array(await blob.arrayBuffer());
      } else {                                   // webp, heic, svg… → PNG
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(bitmap, 0, 0);
        const png = await new Promise(r => c.toBlob(r, 'image/png'));
        data = new Uint8Array(await png.arrayBuffer());
        type = 'png';
      }
      if (w > MAX_W) { h = Math.round(h * MAX_W / w); w = MAX_W; }
      return { data, type, w, h };
    } catch (_) {
      return null;
    }
  }

  function collectImages(tokens, out) {
    for (const t of tokens || []) {
      if (t.type === 'image' && t.href) out.add(t.href);
      if (t.type === 'wikilink' && t.embed && /\.(png|jpe?g|gif|webp|svg|bmp|tiff?|heic|avif)$/i.test(t.target)) out.add(encodeURI(t.target.split('#')[0]));
      if (t.tokens) collectImages(t.tokens, out);
      if (t.items) t.items.forEach(i => collectImages(i.tokens, out));
      if (t.type === 'table') {
        t.header.forEach(c => collectImages(c.tokens, out));
        t.rows.forEach(r => r.forEach(c => collectImages(c.tokens, out)));
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- conversion
  async function build(markdown, opts = {}) {
    const D = await loadLibrary();
    const {
      Document, Packer, Paragraph, TextRun, ExternalHyperlink, ImageRun, HeadingLevel,
      Table, TableRow, TableCell, WidthType, BorderStyle, AlignmentType, ShadingType, LevelFormat, LineRuleType,
    } = D;
    const AUTO = LineRuleType.AUTO;

    const accent = (opts.accent || '4A86C8').replace('#', '');
    let src = String(markdown || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    let title = opts.title || '';
    const fm = /^---\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(src);
    if (fm) {
      const t = /^title:\s*["']?(.+?)["']?\s*$/m.exec(fm[1]);
      if (t) title = t[1];
      src = src.slice(fm[0].length);
    }
    const tokens = marked.lexer(src);

    const images = new Map();
    await Promise.all([...collectImages(tokens, new Set())].map(async href => images.set(href, await loadImage(href))));

    const HEADINGS = [null, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
                      HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
    const MONO = 'Menlo';
    let listInstance = 0;

    // inline tokens → runs
    function runs(toks, st = {}) {
      const out = [];
      for (const t of toks || []) {
        switch (t.type) {
          case 'text':
            if (t.tokens && t.tokens.length) out.push(...runs(t.tokens, st));
            else out.push(...textRun(decode(t.text), st));
            break;
          case 'escape': out.push(...textRun(decode(t.text), st)); break;
          case 'strong': out.push(...runs(t.tokens, { ...st, bold: true })); break;
          case 'em': out.push(...runs(t.tokens, { ...st, italics: true })); break;
          case 'del': out.push(...runs(t.tokens, { ...st, strike: true })); break;
          case 'highlight': out.push(...runs(t.tokens, { ...st, highlight: 'yellow' })); break;
          case 'codespan': out.push(...textRun(decode(t.text), { ...st, code: true })); break;
          case 'br': out.push(new TextRun({ break: 1 })); break;
          case 'link': {
            const children = runs(t.tokens, { ...st, link: true });
            if (/^(https?:|mailto:)/i.test(t.href)) out.push(new ExternalHyperlink({ link: t.href, children }));
            else out.push(...children);
            break;
          }
          case 'wikilink':
            if (t.embed) { const img = imageRun(encodeURI(t.target.split('#')[0]), t.label); if (img) { out.push(img); break; } }
            out.push(...textRun(t.label, { ...st, link: true }));
            break;
          case 'image': {
            const img = imageRun(t.href, t.text);
            if (img) out.push(img); else out.push(...textRun('[' + (t.text || 'image') + ']', { ...st, italics: true }));
            break;
          }
          case 'html': { const s = stripTags(t.text); if (s) out.push(...textRun(s, st)); break; }
          case 'checkbox': break;
          default:
            if (t.tokens) out.push(...runs(t.tokens, st));
            else if (t.text) out.push(...textRun(decode(t.text), st));
        }
      }
      return out;
    }

    function textRun(text, st) {
      const o = { text };
      if (st.bold) o.bold = true;
      if (st.italics) o.italics = true;
      if (st.strike) o.strike = true;
      if (st.highlight) o.highlight = st.highlight;
      if (st.color) o.color = st.color;
      if (st.code) { o.font = MONO; o.size = 19; o.shading = { type: ShadingType.CLEAR, fill: 'EFEFF2', color: 'auto' }; }
      if (st.link) { o.color = accent; o.underline = {}; }
      // soft line breaks inside text become Word line breaks
      return text.split('\n').map((part, i) => new TextRun({ ...o, text: part, ...(i ? { break: 1 } : {}) }));
    }

    function imageRun(href, alt) {
      const img = images.get(href);
      if (!img) return null;
      return new ImageRun({
        type: img.type, data: img.data, transformation: { width: img.w, height: img.h },
        altText: { name: alt || 'image', title: alt || '', description: alt || '' },
      });
    }

    // block tokens → paragraphs / tables
    function blocks(toks, ctx = {}) {
      const out = [];
      for (const t of toks || []) {
        switch (t.type) {
          case 'space': case 'def': break;
          case 'heading':
            out.push(new Paragraph({ heading: HEADINGS[t.depth], children: runs(t.tokens), ...quoteProps(ctx) }));
            break;
          case 'paragraph': case 'text': {
            const onlyImage = t.tokens && t.tokens.length === 1 && t.tokens[0].type === 'image';
            out.push(new Paragraph({
              children: runs(t.tokens || [{ type: 'text', text: t.text }], ctx.run || {}),
              ...(onlyImage ? { alignment: AlignmentType.CENTER, spacing: { before: 120, after: 200, line: 240, lineRule: AUTO } } : {}),
              ...quoteProps(ctx),
            }));
            break;
          }
          case 'hr':
            out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CCCCCC', space: 1 } }, spacing: { after: 240 } }));
            break;
          case 'code': {
            const lines = t.text.split('\n');
            out.push(new Paragraph({
              children: lines.flatMap((l, i) => [new TextRun({ text: l || ' ', font: MONO, size: 19, ...(i ? { break: 1 } : {}) })]),
              shading: { type: ShadingType.CLEAR, fill: 'F4F4F6', color: 'auto' },
              border: { top: box, bottom: box, left: box, right: box },
              spacing: { before: 120, after: 200, line: 276, lineRule: AUTO },
              indent: ctx.quote ? { left: 360 } : undefined,
            }));
            break;
          }
          case 'blockquote': out.push(...quote(t, ctx)); break;
          case 'list': out.push(...list(t, 0, ctx)); break;
          case 'table': out.push(table(t), new Paragraph({ children: [], spacing: { after: 120 } })); break;
          case 'html': {
            const s = stripTags(t.text).trim();
            if (s) out.push(new Paragraph({ children: [new TextRun(s)], ...quoteProps(ctx) }));
            break;
          }
          default:
            if (t.tokens) out.push(new Paragraph({ children: runs(t.tokens), ...quoteProps(ctx) }));
        }
      }
      return out;
    }
    const box = { style: BorderStyle.SINGLE, size: 4, color: 'E3E5E8', space: 6 };

    function quoteProps(ctx) {
      if (!ctx.quote) return {};
      return {
        indent: { left: 360 },
        border: { left: { style: BorderStyle.SINGLE, size: 18, color: ctx.quote, space: 12 } },
        ...(ctx.fill ? { shading: { type: ShadingType.CLEAR, fill: ctx.fill, color: 'auto' } } : {}),
      };
    }

    function quote(t, ctx) {
      const inner = t.tokens || [];
      const first = inner[0];
      const m = first && first.type === 'paragraph' && /^\[!([\w-]+)\][+-]?[ \t]*([^\n]*)\n?/.exec(first.text);
      if (m) {
        const kind = m[1].toLowerCase();
        const color = CALLOUT_COLORS[kind] || accent;
        const fill = tint(color);
        const rest = first.text.slice(m[0].length);
        const body = [];
        if (rest.trim()) body.push(...marked.lexer(rest));
        body.push(...inner.slice(1));
        const c = { ...ctx, quote: color, fill };
        return [
          new Paragraph({ children: [new TextRun({ text: m[2] || cap(kind), bold: true, color })], ...quoteProps(c), spacing: { before: 120 } }),
          ...blocks(body, c),
        ];
      }
      return blocks(inner, { ...ctx, quote: accent, run: { color: '666A70', italics: false } });
    }

    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    function tint(hex) {     // 10% colour on white
      const n = parseInt(hex, 16), mix = c => Math.round(255 - (255 - c) * 0.10);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(mix).map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
    }

    function list(t, level, ctx) {
      const out = [];
      const ordered = !!t.ordered;
      const instance = ++listInstance;
      for (const item of t.items) {
        let first = true;
        for (const sub of item.tokens) {
          if (sub.type === 'checkbox') continue;
          if (sub.type === 'list') { out.push(...list(sub, Math.min(level + 1, 8), ctx)); continue; }
          if (sub.type === 'text' || sub.type === 'paragraph') {
            const done = item.task && item.checked;
            const children = runs(sub.tokens || [{ type: 'text', text: sub.text }], done ? { strike: true, color: '8A8F98' } : {});
            if (first && item.task) children.unshift(new TextRun({ text: (item.checked ? '☑' : '☐') + '  ' }));
            if (first && item.task) {
              out.push(new Paragraph({ children, indent: { left: 720 + level * 360, hanging: 360 }, spacing: { after: 60 }, ...quoteProps(ctx) }));
            } else if (first) {
              out.push(new Paragraph({
                children,
                numbering: { reference: ordered ? 'numbers' : 'bullets', level, ...(ordered ? { instance } : {}) },
                spacing: { after: 60 },
                ...quoteProps(ctx),
              }));
            } else {
              out.push(new Paragraph({ children, indent: { left: 720 + level * 360 }, spacing: { after: 60 } }));
            }
            first = false;
            continue;
          }
          out.push(...blocks([sub], ctx));
          first = false;
        }
      }
      return out;
    }

    function table(t) {
      const ncol = t.header.length;
      const align = a => a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT;
      const border = { style: BorderStyle.SINGLE, size: 4, color: 'D0D3D8' };
      const cell = (c, i, header) => new TableCell({
        children: [new Paragraph({ children: runs(c.tokens, header ? { bold: true } : {}), alignment: align(t.align[i]) })],
        shading: header ? { type: ShadingType.CLEAR, fill: 'F2F3F5', color: 'auto' } : undefined,
        margins: { top: 80, bottom: 80, left: 120, right: 120 },
        width: { size: Math.floor(5000 / ncol), type: WidthType.PERCENTAGE },
        borders: { top: border, bottom: border, left: border, right: border },
      });
      return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ tableHeader: true, children: t.header.map((c, i) => cell(c, i, true)) }),
          ...t.rows.map(r => new TableRow({ children: r.map((c, i) => cell(c, i, false)) })),
        ],
      });
    }

    const bulletChars = ['•', '◦', '▪'];
    const numberFormats = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];
    const levels = (fmt) => Array.from({ length: 9 }, (_, i) => ({
      level: i,
      format: fmt === 'bullet' ? LevelFormat.BULLET : numberFormats[i % 3],
      text: fmt === 'bullet' ? bulletChars[i % 3] : `%${i + 1}.`,
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 720 + i * 360, hanging: 360 } } },
    }));

    const children = blocks(tokens);
    if (!children.length) children.push(new Paragraph({ children: [] }));

    const heading = (size, extra = {}) => ({
      run: { size, bold: true, color: '1F2328', font: 'Helvetica Neue', ...extra },
      paragraph: { spacing: { before: 280, after: 100 }, keepNext: true },
    });

    const doc = new Document({
      creator: 'MD Companion',
      title: title || undefined,
      styles: {
        default: {
          document: { run: { font: 'Helvetica Neue', size: 22, color: '2E3338' }, paragraph: { spacing: { after: 140, line: 300, lineRule: AUTO } } },
          heading1: heading(40),
          heading2: heading(32),
          heading3: heading(27),
          heading4: heading(24),
          heading5: heading(22),
          heading6: heading(22, { color: '6B7078' }),
        },
      },
      numbering: {
        config: [
          { reference: 'bullets', levels: levels('bullet') },
          { reference: 'numbers', levels: levels('number') },
        ],
      },
      sections: [{
        properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
        children,
      }],
    });
    return Packer.toBase64String(doc);
  }

  window.DocxExport = { build, loadLibrary };
})();
