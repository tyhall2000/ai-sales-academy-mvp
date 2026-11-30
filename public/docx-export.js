/* Builds a real Word document (.docx) in the browser from a plain-text draft, with
   no library and nothing sent to a server. Lines starting "# " or "## " become
   headings, "- " lines become bullets, "1. " lines stay numbered, and **text**
   becomes bold. Also offers a clean print view for "Save as PDF". */
(function installDocxExport() {
  'use strict';
  const CRC_TABLE = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  const encoder = new TextEncoder();
  const xmlEscape = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

  /** A ZIP archive with stored (uncompressed) entries, which Word reads. */
  function zip(files) {
    const parts = [], central = []; let offset = 0;
    for (const { name, data } of files) {
      const nameBytes = encoder.encode(name), body = typeof data === 'string' ? encoder.encode(data) : data, crc = crc32(body);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
      local.setUint32(14, crc, true); local.setUint32(18, body.length, true); local.setUint32(22, body.length, true); local.setUint16(26, nameBytes.length, true);
      parts.push(new Uint8Array(local.buffer), nameBytes, body);
      const dir = new DataView(new ArrayBuffer(46));
      dir.setUint32(0, 0x02014b50, true); dir.setUint16(4, 20, true); dir.setUint16(6, 20, true); dir.setUint16(8, 0x0800, true); dir.setUint16(10, 0, true);
      dir.setUint32(16, crc, true); dir.setUint32(20, body.length, true); dir.setUint32(24, body.length, true); dir.setUint16(28, nameBytes.length, true); dir.setUint32(42, offset, true);
      central.push(new Uint8Array(dir.buffer), nameBytes);
      offset += 30 + nameBytes.length + body.length;
    }
    const dirSize = central.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, dirSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  function runs(text, { size, bold = false } = {}) {
    return String(text).split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) => {
      const strong = bold || /^\*\*[^*]+\*\*$/.test(part), value = part.replace(/^\*\*|\*\*$/g, '');
      return `<w:r><w:rPr>${strong ? '<w:b/>' : ''}${size ? `<w:sz w:val="${size}"/>` : ''}<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/></w:rPr><w:t xml:space="preserve">${xmlEscape(value)}</w:t></w:r>`;
    }).join('');
  }
  function paragraph(inner, { spacingAfter = 120, indent = 0 } = {}) {
    return `<w:p><w:pPr><w:spacing w:after="${spacingAfter}" w:line="276" w:lineRule="auto"/>${indent ? `<w:ind w:left="${indent}" w:hanging="${Math.min(indent, 280)}"/>` : ''}</w:pPr>${inner}</w:p>`;
  }
  function documentXml(title, text) {
    const body = [];
    if (title) body.push(paragraph(runs(title, { size: 36, bold: true }), { spacingAfter: 240 }));
    for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
      const line = raw.trimEnd();
      if (!line.trim()) { body.push('<w:p/>'); continue; }
      const heading = /^\s*(#{1,4})\s+(.*)$/.exec(line), bullet = /^\s*[-•*]\s+(.*)$/.exec(line), numbered = /^\s*(\d{1,3}[.)])\s+(.*)$/.exec(line);
      if (heading) body.push(paragraph(runs(heading[2], { size: heading[1].length <= 1 ? 32 : 28, bold: true }), { spacingAfter: 120 }));
      else if (bullet) body.push(paragraph(runs(`•\t${bullet[1]}`), { indent: 360 }));
      else if (numbered) body.push(paragraph(runs(`${numbered[1]}\t${numbered[2]}`), { indent: 360 }));
      else body.push(paragraph(runs(line)));
    }
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1200" w:right="1200" w:bottom="1200" w:left="1200" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  }
  function buildDocx(title, text) {
    return zip([
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/document.xml', data: documentXml(title, text) },
    ]);
  }
  const fileName = (title, ext) => `${String(title || 'document').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'document'}.${ext}`;
  function downloadDocx(title, text) {
    const url = URL.createObjectURL(buildDocx(title, text)), a = document.createElement('a');
    a.href = url; a.download = fileName(title, 'docx'); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  /** A clean, print-ready copy in a hidden frame; the browser's print dialog offers "Save as PDF". */
  function printDocument(title, text) {
    const esc = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const html = String(text).replace(/\r\n?/g, '\n').split('\n').map((line) => {
      const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      const heading = /^\s*(#{1,4})\s+(.*)$/.exec(line), bullet = /^\s*[-•*]\s+(.*)$/.exec(line);
      if (heading) return `<h${heading[1].length <= 1 ? 2 : 3}>${inline(heading[2])}</h${heading[1].length <= 1 ? 2 : 3}>`;
      if (bullet) return `<p class="b">•&nbsp;${inline(bullet[1])}</p>`;
      return line.trim() ? `<p>${inline(line)}</p>` : '<p class="gap"></p>';
    }).join('');
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true'); frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title || 'Document')}</title><style>body{font:11pt/1.5 Calibri,Arial,sans-serif;color:#111;margin:18mm}h1{font-size:20pt;margin:0 0 12pt}h2{font-size:15pt;margin:14pt 0 6pt}h3{font-size:12.5pt;margin:12pt 0 4pt}p{margin:0 0 6pt}p.b{padding-left:14pt;text-indent:-10pt}p.gap{height:6pt}</style></head><body><h1>${esc(title || 'Document')}</h1>${html}</body></html>`;
    frame.onload = () => { frame.contentWindow.focus(); frame.contentWindow.print(); setTimeout(() => frame.remove(), 60000); };
    document.body.append(frame);
  }
  window.AcademyDocExport = Object.freeze({ buildDocx, downloadDocx, printDocument, documentXml });
})();
