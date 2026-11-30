/* Минимальный разбор TrueType для встраивания в PDF (Identity-H, кириллица). */
const PdfFont = (() => {
  function u16(view, i) { return view.getUint16(i, false); }
  function u32(view, i) { return view.getUint32(i, false); }
  function i16(view, i) { return view.getInt16(i, false); }

  function tablesOf(buf) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const n = u16(view, 4);
    const tables = {};
    let off = 12;
    for (let i = 0; i < n; i++) {
      const tag = String.fromCharCode(buf[off], buf[off + 1], buf[off + 2], buf[off + 3]);
      tables[tag] = { offset: u32(view, off + 8), length: u32(view, off + 12) };
      off += 16;
    }
    return { view, tables };
  }

  function parseCmap(view, offset) {
    const map = new Map();
    const numTables = u16(view, offset + 2);
    let best = null;
    for (let i = 0; i < numTables; i++) {
      const platform = u16(view, offset + 4 + i * 8);
      const encoding = u16(view, offset + 4 + i * 8 + 2);
      const sub = offset + u32(view, offset + 4 + i * 8 + 4);
      const format = u16(view, sub);
      if (format === 4 && (platform === 3 || platform === 0)) best = sub;
      if (format === 12 && (platform === 3 || platform === 0)) { best = sub; break; }
    }
    if (best == null) throw new Error('cmap not found');
    const format = u16(view, best);
    if (format === 4) {
      const segCount = u16(view, best + 6) / 2;
      const endOff = best + 14;
      const startOff = endOff + 2 + segCount * 2;
      const deltaOff = startOff + segCount * 2;
      const rangeOff = deltaOff + segCount * 2;
      for (let i = 0; i < segCount; i++) {
        const end = u16(view, endOff + i * 2);
        const start = u16(view, startOff + i * 2);
        const delta = i16(view, deltaOff + i * 2);
        const range = u16(view, rangeOff + i * 2);
        for (let c = start; c <= end; c++) {
          let gid;
          if (range === 0) gid = (c + delta) & 0xffff;
          else {
            const glyphIndexOffset = rangeOff + i * 2 + range + (c - start) * 2;
            const g = u16(view, glyphIndexOffset);
            gid = g === 0 ? 0 : (g + delta) & 0xffff;
          }
          if (gid) map.set(c, gid);
        }
      }
    } else if (format === 12) {
      const nGroups = u32(view, best + 12);
      for (let i = 0; i < nGroups; i++) {
        const start = u32(view, best + 16 + i * 12);
        const end = u32(view, best + 16 + i * 12 + 4);
        let gid = u32(view, best + 16 + i * 12 + 8);
        for (let c = start; c <= end; c++) map.set(c, gid++);
      }
    } else throw new Error('unsupported cmap ' + format);
    return map;
  }

  function parse(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const { view, tables } = tablesOf(bytes);
    if (!tables.head || !tables.hhea || !tables.hmtx || !tables.maxp || !tables.cmap) {
      throw new Error('incomplete TTF');
    }
    const unitsPerEm = u16(view, tables.head.offset + 18);
    const numGlyphs = u16(view, tables.maxp.offset + 4);
    const numberOfHMetrics = u16(view, tables.hhea.offset + 34);
    const advances = new Uint16Array(numGlyphs);
    const hmtx = tables.hmtx.offset;
    for (let i = 0; i < numberOfHMetrics; i++) advances[i] = u16(view, hmtx + i * 4);
    const last = advances[numberOfHMetrics - 1] || 0;
    for (let i = numberOfHMetrics; i < numGlyphs; i++) advances[i] = last;
    const cmap = parseCmap(view, tables.cmap.offset);
    return { bytes, unitsPerEm, numGlyphs, advances, cmap };
  }

  function gidOf(font, code) {
    return font.cmap.get(code) || 0;
  }

  function widthOf(font, text, size) {
    let w = 0;
    for (const ch of String(text)) {
      const code = ch.codePointAt(0);
      if (code > 0xffff) { /* skip astral */ continue; }
      w += font.advances[gidOf(font, code)] || font.advances[0] || 0;
    }
    return w * size / font.unitsPerEm;
  }

  function encodeGids(font, text) {
    const out = [];
    for (const ch of String(text)) {
      const code = ch.codePointAt(0);
      if (code > 0xffff) continue;
      const gid = gidOf(font, code) || gidOf(font, 0x3f) || 0; // missing → ?
      out.push((gid >> 8) & 0xff, gid & 0xff);
    }
    return out;
  }

  function toUnicodeCmap(font, usedCodes) {
    const lines = [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Adobe-Identity-UCS def',
      '/CMapType 2 def',
      '1 begincodespacerange',
      '<0000> <FFFF>',
      'endcodespacerange'
    ];
    const pairs = [];
    usedCodes.forEach(code => {
      const gid = gidOf(font, code);
      if (!gid) return;
      pairs.push([gid, code]);
    });
    pairs.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < pairs.length; i += 100) {
      const chunk = pairs.slice(i, i + 100);
      lines.push(chunk.length + ' beginbfchar');
      chunk.forEach(([gid, code]) => {
        lines.push('<' + gid.toString(16).toUpperCase().padStart(4, '0') + '> <' +
          code.toString(16).toUpperCase().padStart(4, '0') + '>');
      });
      lines.push('endbfchar');
    }
    lines.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end');
    return lines.join('\n');
  }

  return { parse, widthOf, encodeGids, toUnicodeCmap, gidOf };
})();

if (typeof module === 'object' && module.exports) module.exports = PdfFont;
