/* Компактный A4 PDF из текста отчёта: страницы рисуются на canvas (кириллица),
   затем упаковываются в PDF без сторонних сервисов. */
const ReportPdf = (() => {
  const A4_W = 595.27;
  const A4_H = 841.89;
  const MARGIN = 48;
  const FONT = '12px "Segoe UI", "DejaVu Sans", "Liberation Sans", Arial, sans-serif';
  const TITLE_FONT = 'bold 14px "Segoe UI", "DejaVu Sans", "Liberation Sans", Arial, sans-serif';
  const LINE = 16;
  const DPI_SCALE = 2;

  function wrapLine(ctx, text, maxWidth) {
    const raw = String(text == null ? '' : text);
    if (!raw) return [''];
    const words = raw.split(/\s+/);
    const lines = [];
    let cur = '';
    words.forEach(w => {
      const trial = cur ? cur + ' ' + w : w;
      if (ctx.measureText(trial).width <= maxWidth) cur = trial;
      else {
        if (cur) lines.push(cur);
        if (ctx.measureText(w).width <= maxWidth) cur = w;
        else {
          let chunk = '';
          for (const ch of w) {
            const t2 = chunk + ch;
            if (ctx.measureText(t2).width <= maxWidth) chunk = t2;
            else { if (chunk) lines.push(chunk); chunk = ch; }
          }
          cur = chunk;
        }
      }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  function layoutLines(text, measureCtx, maxWidth) {
    const out = [];
    String(text || '').split('\n').forEach(line => {
      const isTitle = /^(Отчёт для врача|Краткая сводка|Динамика нагрузки|Дни без тренировок|Подробная хронология|Конец отчёта)/.test(line);
      out.push({ text: line, title: isTitle, parts: wrapLine(measureCtx, line, maxWidth) });
    });
    return out;
  }

  function createMeasure() {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 10; c.height = 10;
    const ctx = c.getContext('2d');
    ctx.font = FONT;
    return ctx;
  }

  /* measure: объект с measureText(str)->{width}; без него в Node — оценка по символам. */
  function paginate(text, opts) {
    const maxWidth = A4_W - MARGIN * 2;
    const usable = A4_H - MARGIN * 2;
    const measure = (opts && opts.measure) || createMeasure() || {
      measureText(s) { return { width: [...String(s)].length * 7 }; }
    };
    const blocks = layoutLines(text, measure, maxWidth);
    const pages = [];
    let page = [], y = 0;
    function flush() {
      if (page.length) pages.push(page);
      page = [];
      y = 0;
    }
    blocks.forEach(block => {
      const parts = block.parts.slice();
      let first = true;
      while (parts.length) {
        const pad = first && block.title ? 4 : 0;
        if (y && y + pad + LINE > usable) flush();
        if (first && block.title) y += 4;
        const room = Math.max(1, Math.floor((usable - y) / LINE));
        const take = parts.splice(0, room);
        page.push({ text: block.text, title: first && block.title, parts: take });
        y += take.length * LINE;
        first = false;
        if (parts.length) flush();
      }
    });
    flush();
    return pages.length ? pages : [[{ text: '', title: false, parts: [''] }]];
  }

  function renderPageCanvas(blocks) {
    const w = Math.round(A4_W * DPI_SCALE);
    const h = Math.round(A4_H * DPI_SCALE);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.scale(DPI_SCALE, DPI_SCALE);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);
    ctx.fillStyle = '#111111';
    ctx.textBaseline = 'top';
    let y = MARGIN;
    blocks.forEach(block => {
      if (block.title) y += 4;
      ctx.font = block.title ? TITLE_FONT : FONT;
      block.parts.forEach(part => {
        ctx.fillText(part, MARGIN, y);
        y += LINE;
      });
    });
    return canvas;
  }

  function canvasToJpegBytes(canvas, quality) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality == null ? 0.82 : quality);
    const b64 = dataUrl.split(',')[1];
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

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

  function b64ToBytes(b64) {
    if (typeof Buffer !== 'undefined') return Uint8Array.from(Buffer.from(b64, 'base64'));
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  const TINY_JPEG = b64ToBytes(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwAA8A/9k='
  );

  /* Собирает PDF 1.4: каждая страница — изображение JPEG на весь лист A4. */
  function buildFromJpegs(images) {
    const list = images && images.length ? images : [];
    if (!list.length) throw new Error('нет страниц');
    const objs = [];
    function add(bytes) { objs.push(bytes); return objs.length; }
    function streamObj(dict, data) {
      return concat([utf8(dict + '\nstream\n'), data, utf8('\nendstream\n')]);
    }

    add(utf8('<< /Type /Catalog /Pages 2 0 R >>\n'));
    const kids = list.map((_, i) => (3 + i * 3) + ' 0 R').join(' ');
    add(utf8('<< /Type /Pages /Kids [' + kids + '] /Count ' + list.length + ' >>\n'));

    list.forEach((img, i) => {
      const pageNo = 3 + i * 3;
      const contentNo = pageNo + 1;
      const imageNo = pageNo + 2;
      const w = img.w || A4_W, h = img.h || A4_H;
      add(utf8(
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + A4_W + ' ' + A4_H + '] ' +
        '/Resources << /XObject << /Im' + i + ' ' + imageNo + ' 0 R >> >> ' +
        '/Contents ' + contentNo + ' 0 R >>\n'
      ));
      const content = utf8('q ' + A4_W + ' 0 0 ' + A4_H + ' 0 0 cm /Im' + i + ' Do Q\n');
      add(streamObj('<< /Length ' + content.length + ' >>', content));
      const imgBytes = img.data;
      add(streamObj(
        '<< /Type /XObject /Subtype /Image /Width ' + Math.round(w) + ' /Height ' + Math.round(h) +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + imgBytes.length + ' >>',
        imgBytes
      ));
    });

    const parts = [utf8('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
    const offsets = [0];
    objs.forEach((body, idx) => {
      offsets.push(parts.reduce((s, p) => s + p.length, 0));
      parts.push(utf8(String(idx + 1) + ' 0 obj\n'));
      parts.push(body);
      parts.push(utf8('endobj\n'));
    });
    const xrefPos = parts.reduce((s, p) => s + p.length, 0);
    let xref = 'xref\n0 ' + (objs.length + 1) + '\n';
    xref += '0000000000 65535 f \n';
    for (let i = 1; i <= objs.length; i++) {
      xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    parts.push(utf8(xref));
    parts.push(utf8('trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n'));
    return concat(parts);
  }

  function textToPdfBytes(text, opts) {
    if (typeof document === 'undefined' && !(opts && opts.pages)) {
      const pages = paginate(text, opts);
      return buildFromJpegs(pages.map(() => ({ data: TINY_JPEG, w: 1, h: 1 })));
    }
    if (opts && opts.pages) {
      return buildFromJpegs(opts.pages);
    }
    const pages = paginate(text, opts);
    const images = pages.map(blocks => {
      const canvas = renderPageCanvas(blocks);
      return { data: canvasToJpegBytes(canvas), w: canvas.width, h: canvas.height };
    });
    return buildFromJpegs(images);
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

  /* На Android WebView a[download] перехватывается мостом приложения и уходит в «Поделиться».
     Дополнительно пробуем Web Share API с PDF-файлом — удобно и в Chrome/TWA. */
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
    A4_W, A4_H, LINE, MARGIN, wrapLine, paginate, buildFromJpegs, textToPdfBytes,
    downloadBytes, savePdf, renderPageCanvas, canvasToJpegBytes, TINY_JPEG
  };
})();

if (typeof module === 'object' && module.exports) module.exports = ReportPdf;
