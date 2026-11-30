/* Текстовый A4 PDF с встроенным TTF (кириллица выделяется и копируется). */
const ReportPdf = (() => {
  const A4_W = 595.27;
  const A4_H = 841.89;
  const MARGIN = 42;
  const LINE = 11.5;
  const FONT_SIZE = 9.5;
  const TITLE_SIZE = 11;
  const FOOT_SIZE = 8;
  const REG_URL = 'fonts/LiberationSans-Report.ttf';
  const BOLD_URL = 'fonts/LiberationSans-Bold-Report.ttf';

  let fontReady = null;
  let fonts = null;

  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return Uint8Array.from(out);
  }

  function concat(parts) {
    const len = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(len);
    let o = 0;
    parts.forEach(p => { out.set(p, o); o += p.length; });
    return out;
  }

  function loadFonts(loader) {
    if (fonts) return Promise.resolve(fonts);
    if (fontReady) return fontReady;
    const PdfFontApi = typeof PdfFont !== 'undefined' ? PdfFont : require('./pdf-font.js');
    fontReady = Promise.resolve(loader()).then(pair => {
      fonts = {
        regular: PdfFontApi.parse(pair.regular),
        bold: PdfFontApi.parse(pair.bold),
        api: PdfFontApi
      };
      return fonts;
    });
    return fontReady;
  }

  function defaultLoader() {
    if (typeof document !== 'undefined' && typeof fetch === 'function') {
      return Promise.all([
        fetch(REG_URL).then(r => { if (!r.ok) throw new Error('font'); return r.arrayBuffer(); }),
        fetch(BOLD_URL).then(r => { if (!r.ok) throw new Error('font'); return r.arrayBuffer(); })
      ]).then(([a, b]) => ({
        regular: new Uint8Array(a),
        bold: new Uint8Array(b)
      }));
    }
    const fs = require('fs');
    const path = require('path');
    const root = path.join(__dirname);
    return {
      regular: fs.readFileSync(path.join(root, REG_URL)),
      bold: fs.readFileSync(path.join(root, BOLD_URL))
    };
  }

  function wrapLine(fontApi, font, text, maxWidth, size) {
    const raw = String(text == null ? '' : text);
    if (!raw) return [''];
    const words = raw.split(/\s+/);
    const lines = [];
    let cur = '';
    words.forEach(w => {
      const trial = cur ? cur + ' ' + w : w;
      if (fontApi.widthOf(font, trial, size) <= maxWidth) cur = trial;
      else {
        if (cur) lines.push(cur);
        if (fontApi.widthOf(font, w, size) <= maxWidth) cur = w;
        else {
          let chunk = '';
          for (const ch of w) {
            const t2 = chunk + ch;
            if (fontApi.widthOf(font, t2, size) <= maxWidth) chunk = t2;
            else { if (chunk) lines.push(chunk); chunk = ch; }
          }
          cur = chunk;
        }
      }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  function isTitle(line) {
    return /^(Отчёт для врача|Сводка|Календарь|Симптомы|Нагрузки|Динамика|Тренировки без подробностей|Подробная хронология|Плановые сведения)/.test(line);
  }

  function layoutBlocks(text, fontBundle) {
    const maxWidth = A4_W - MARGIN * 2;
    const { regular, bold, api } = fontBundle;
    return String(text || '').split('\n').map(line => {
      const title = isTitle(line);
      const font = title ? bold : regular;
      const size = title ? TITLE_SIZE : FONT_SIZE;
      return {
        text: line,
        title,
        size,
        bold: title,
        parts: wrapLine(api, font, line, maxWidth, size)
      };
    });
  }

  function paginate(text, fontBundle) {
    const usable = A4_H - MARGIN * 2 - 16; // место под номер страницы
    const blocks = layoutBlocks(text, fontBundle || {
      regular: { advances: [500], unitsPerEm: 1000, cmap: new Map() },
      bold: { advances: [500], unitsPerEm: 1000, cmap: new Map() },
      api: {
        widthOf(font, s, size) { return [...String(s)].length * size * 0.5; }
      }
    });
    const pages = [];
    let page = [], y = 0;
    function flush() { if (page.length) pages.push(page); page = []; y = 0; }
    blocks.forEach(block => {
      const parts = block.parts.slice();
      let first = true;
      while (parts.length) {
        const pad = first && block.title ? 3 : 0;
        const lh = block.size + 2;
        if (y && y + pad + lh > usable) flush();
        if (first && block.title) y += 3;
        const room = Math.max(1, Math.floor((usable - y) / lh));
        const take = parts.splice(0, room);
        page.push({ text: block.text, title: first && block.title, bold: block.bold, size: block.size, parts: take });
        y += take.length * lh;
        first = false;
        if (parts.length) flush();
      }
    });
    flush();
    return pages.length ? pages : [[{ text: '', title: false, bold: false, size: FONT_SIZE, parts: [''] }]];
  }

  function pdfEscapeHex(bytes) {
    return Array.from(bytes, b => b.toString(16).toUpperCase().padStart(2, '0')).join('');
  }

  function contentStream(pageBlocks, pageNo, pageCount, fontBundle) {
    const { regular, bold, api } = fontBundle;
    const ops = ['BT'];
    let y = A4_H - MARGIN;
    let positioned = false;
    pageBlocks.forEach(block => {
      if (block.title) y -= 3;
      const fontName = block.bold ? '/F2' : '/F1';
      const lh = block.size + 2;
      block.parts.forEach(part => {
        y -= lh;
        const gids = api.encodeGids(block.bold ? bold : regular, part);
        ops.push(fontName + ' ' + block.size + ' Tf');
        if (!positioned) {
          ops.push('1 0 0 1 ' + MARGIN.toFixed(2) + ' ' + y.toFixed(2) + ' Tm');
          positioned = true;
        } else {
          ops.push('1 0 0 1 ' + MARGIN.toFixed(2) + ' ' + y.toFixed(2) + ' Tm');
        }
        ops.push('<' + pdfEscapeHex(gids) + '> Tj');
      });
    });
    ops.push('ET');
    // номер страницы
    const foot = pageNo + ' / ' + pageCount;
    const fw = api.widthOf(regular, foot, FOOT_SIZE);
    const fg = api.encodeGids(regular, foot);
    ops.push('BT', '/F1 ' + FOOT_SIZE + ' Tf',
      '1 0 0 1 ' + ((A4_W - fw) / 2).toFixed(2) + ' ' + (MARGIN / 2).toFixed(2) + ' Tm',
      '<' + pdfEscapeHex(fg) + '> Tj', 'ET');
    return utf8(ops.join('\n') + '\n');
  }

  function collectCodes(text) {
    const set = new Set();
    for (const ch of String(text || '')) {
      const c = ch.codePointAt(0);
      if (c <= 0xffff) set.add(c);
    }
    '0123456789 /'.split('').forEach(ch => set.add(ch.charCodeAt(0)));
    return set;
  }

  function buildTextPdf(text, fontBundle) {
    const pages = paginate(text, fontBundle);
    const used = collectCodes(text + '0123456789 /');
    const toUnicode = utf8(fontBundle.api.toUnicodeCmap(fontBundle.regular, used));
    const objs = [];
    const add = bytes => { objs.push(bytes); return objs.length; };
    const streamObj = (dict, data) => concat([utf8(dict + '\nstream\n'), data, utf8('\nendstream\n')]);

    add(utf8('<< /Type /Catalog /Pages 2 0 R >>\n'));
    // pages object filled later
    add(utf8('')); // placeholder 2

    // Fonts: 3 Type0 regular, 4 Type0 bold, 5 CIDFont reg, 6 CIDFont bold,
    // 7 Desc reg, 8 Desc bold, 9 File reg, 10 File bold, 11 ToUnicode
    add(utf8('<< /Type /Font /Subtype /Type0 /BaseFont /LiberationSans /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 11 0 R >>\n'));
    add(utf8('<< /Type /Font /Subtype /Type0 /BaseFont /LiberationSans-Bold /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 11 0 R >>\n'));
    add(utf8('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /LiberationSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /DW 500 /CIDToGIDMap /Identity >>\n'));
    add(utf8('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /LiberationSans-Bold /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 8 0 R /DW 500 /CIDToGIDMap /Identity >>\n'));

    const regFile = fontBundle.regular.bytes;
    const boldFile = fontBundle.bold.bytes;
    add(utf8('<< /Type /FontDescriptor /FontName /LiberationSans /Flags 32 /FontBBox [-500 -300 1500 1000] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 9 0 R >>\n'));
    add(utf8('<< /Type /FontDescriptor /FontName /LiberationSans-Bold /Flags 32 /FontBBox [-500 -300 1500 1000] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 120 /FontFile2 10 0 R >>\n'));
    add(streamObj('<< /Length ' + regFile.length + ' /Length1 ' + regFile.length + ' >>', regFile));
    add(streamObj('<< /Length ' + boldFile.length + ' /Length1 ' + boldFile.length + ' >>', boldFile));
    add(streamObj('<< /Length ' + toUnicode.length + ' >>', toUnicode));

    const pageIds = [];
    pages.forEach((blocks, i) => {
      const content = contentStream(blocks, i + 1, pages.length, fontBundle);
      const contentId = add(streamObj('<< /Length ' + content.length + ' >>', content));
      const pageId = add(utf8(
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + A4_W + ' ' + A4_H + '] ' +
        '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contentId + ' 0 R >>\n'
      ));
      pageIds.push(pageId);
    });

    objs[1] = utf8('<< /Type /Pages /Kids [' + pageIds.map(id => id + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>\n');

    const parts = [utf8('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
    const offsets = [0];
    objs.forEach((body, idx) => {
      offsets.push(parts.reduce((s, p) => s + p.length, 0));
      parts.push(utf8(String(idx + 1) + ' 0 obj\n'));
      parts.push(body);
      parts.push(utf8('endobj\n'));
    });
    const xrefPos = parts.reduce((s, p) => s + p.length, 0);
    let xref = 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    for (let i = 1; i <= objs.length; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    parts.push(utf8(xref));
    parts.push(utf8('trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n'));
    return { bytes: concat(parts), pageCount: pages.length, pages };
  }

  async function textToPdfBytes(text, opts) {
    const bundle = await loadFonts((opts && opts.loader) || defaultLoader);
    return buildTextPdf(text, bundle).bytes;
  }

  function textToPdfBytesSync(text, opts) {
    // Node tests: loader sync via defaultLoader returning plain object
    const PdfFontApi = typeof PdfFont !== 'undefined' ? PdfFont : require('./pdf-font.js');
    const pair = (opts && opts.fonts) || defaultLoader();
    if (pair && typeof pair.then === 'function') throw new Error('async fonts');
    const bundle = {
      regular: PdfFontApi.parse(pair.regular),
      bold: PdfFontApi.parse(pair.bold),
      api: PdfFontApi
    };
    return buildTextPdf(text, bundle).bytes;
  }

  function downloadBytes(bytes, filename) {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || 'report.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return blob;
  }

  async function savePdf(bytes, filename) {
    const name = filename || 'report.pdf';
    const blob = new Blob([bytes], { type: 'application/pdf' });
    try {
      const file = new File([blob], name, { type: 'application/pdf' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return blob;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return blob;
    }
    return downloadBytes(bytes, name);
  }

  return {
    A4_W, A4_H, LINE, MARGIN, FONT_SIZE, TITLE_SIZE,
    loadFonts, defaultLoader, paginate, wrapLine, buildTextPdf,
    textToPdfBytes, textToPdfBytesSync, downloadBytes, savePdf,
    // совместимость со старыми тестами
    buildFromJpegs() { throw new Error('raster PDF removed'); }
  };
})();

if (typeof module === 'object' && module.exports) module.exports = ReportPdf;
