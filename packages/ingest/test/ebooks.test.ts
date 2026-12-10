import { describe, expect, it } from 'vitest';
import { textDigest } from '../src/data.js';
import { importEpub } from '../src/node/epub.js';
import { importMobi } from '../src/node/mobi.js';
import { importPdf } from '../src/node/pdf.js';
import { parseScriptDocument } from '../src/node/parse-script.js';
import { zip } from './fixtures/docx.js';

function buildEpub(files: readonly [string, string][]): Uint8Array {
  return zip(files.map(([name, text]) => ({ name, text })));
}

function buildStandardEpub(chapters: readonly [string, string][], extra: readonly [string, string][] = []): Uint8Array {
  const manifest = chapters
    .map(([name], idx) => `<item id="ch${idx + 1}" href="${name}" media-type="application/xhtml+xml"/>`)
    .join('\n');
  const spine = chapters.map((_c, idx) => `<itemref idref="ch${idx + 1}"/>`).join('\n');
  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <manifest>${manifest}</manifest>
  <spine>${spine}</spine>
</package>`;
  return buildEpub([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', container],
    ['OEBPS/content.opf', opf],
    ...chapters.map(([name, body]): [string, string] => [`OEBPS/${name}`, body]),
    ...extra,
  ]);
}

function encodePalmDocLz77(plain: Uint8Array): Uint8Array {
  // Simple valid PalmDOC LZ77 encoder (literals + 0x01..0x08 raw byte runs + 0xc0+ space pairs)
  const out: number[] = [];
  let i = 0;
  while (i < plain.length) {
    // Check for back-reference match (distance 1..2047, length 3..10)
    let bestDist = 0;
    let bestLen = 0;
    const minStart = Math.max(0, i - 2047);
    for (let pos = i - 1; pos >= minStart; pos--) {
      let len = 0;
      while (len < 10 && i + len < plain.length && plain[pos + len] === plain[i + len]) len++;
      if (len >= 3 && len > bestLen) {
        bestLen = len;
        bestDist = i - pos;
        if (len === 10) break;
      }
    }
    if (bestLen >= 3) {
      const token = 0x8000 | (bestDist << 3) | (bestLen - 3);
      out.push((token >>> 8) & 0xff, token & 0xff);
      i += bestLen;
      continue;
    }
    const b = plain[i]!;
    if (b === 0x20 && i + 1 < plain.length && plain[i + 1]! >= 0x40 && plain[i + 1]! <= 0x7f) {
      out.push(plain[i + 1]! ^ 0x80);
      i += 2;
    } else if (b === 0 || (b >= 9 && b <= 0x7f)) {
      out.push(b);
      i++;
    } else {
      let run = 0;
      while (run < 8 && i + run < plain.length) {
        const c = plain[i + run]!;
        if (c === 0 || (c >= 9 && c <= 0x7f)) break;
        run++;
      }
      out.push(run);
      for (let k = 0; k < run; k++) out.push(plain[i++]!);
    }
  }
  return Uint8Array.from(out);
}

function buildMobi(options: {
  html: string;
  compression?: 1 | 2;
  encryptionType?: number;
  encodingCode?: number;
  trailingBytes?: Uint8Array;
}): Uint8Array {
  const compression = options.compression ?? 1;
  const encryptionType = options.encryptionType ?? 0;
  const encodingCode = options.encodingCode ?? 65001;
  const plainBytes = Buffer.from(options.html, 'utf8');
  const encodedBody = compression === 2 ? encodePalmDocLz77(plainBytes) : plainBytes;
  const record1 = options.trailingBytes
    ? Buffer.concat([Buffer.from(encodedBody), Buffer.from(options.trailingBytes)])
    : Buffer.from(encodedBody);

  // Record 0: 16-byte PalmDOC header + 232-byte MOBI header
  const record0 = Buffer.alloc(248);
  record0.writeUInt16BE(compression, 0);
  record0.writeUInt32BE(plainBytes.length, 4);
  record0.writeUInt16BE(1, 8); // 1 text record
  record0.writeUInt16BE(4096, 10);
  record0.writeUInt16BE(encryptionType, 12);
  record0.write('MOBI', 16, 'ascii');
  record0.writeUInt32BE(232, 20); // MOBI header length
  record0.writeUInt32BE(2, 24); // MobiPocket book
  record0.writeUInt32BE(encodingCode, 28);
  if (options.trailingBytes) {
    record0.writeUInt16BE(0x0002, 242); // bit 1 = 1 trailing variable-size entry
  }

  const records = [record0, record1];
  const headerSize = 78 + records.length * 8;
  const pdbHeader = Buffer.alloc(headerSize);
  pdbHeader.write('TestBook', 0, 'ascii');
  pdbHeader.write('BOOKMOBI', 60, 'ascii');
  pdbHeader.writeUInt16BE(records.length, 76);

  let offset = headerSize;
  for (let i = 0; i < records.length; i++) {
    pdbHeader.writeUInt32BE(offset, 78 + i * 8);
    offset += records[i]!.length;
  }
  return Buffer.concat([pdbHeader, ...records]);
}

function buildMinimalPdf(pages: readonly string[]): Uint8Array {
  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font
  const pageObjNums: number[] = [];
  const nextObjStart = 4;
  for (let i = 0; i < pages.length; i++) {
    pageObjNums.push(nextObjStart + i * 2);
  }
  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map(n => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);

  for (let i = 0; i < pages.length; i++) {
    const pageNum = nextObjStart + i * 2;
    const contentNum = pageNum + 1;
    const escaped = pages[i]!.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    const streamBody = escaped ? `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET` : '';
    objects.push(`${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`);
    objects.push(`${contentNum} 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'ascii')} >>\nstream\n${streamBody}\nendstream\nendobj\n`);
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

describe('EPUB ebook extraction', () => {
  it('extracts ordered spine XHTML chapters, strips head/script/style, decodes entities, and detects chapters', async () => {
    const bytes = buildStandardEpub([
      ['ch1.xhtml', `<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>不入正文</title><style>body{color:red}</style></head>
<body>
  <h1>第一章 契丹起源</h1>
  <p>草原深处，&ldquo;契丹&rdquo;八部悄然崛起&mdash;风雪初歇。</p>
  <script>alert('ignored')</script>
</body></html>`],
      ['ch2.xhtml', `<html><body><h2>第二章 草原风云</h2><p>松漠都督府传来急报 &amp; 战鼓声。</p></body></html>`],
    ]);

    const doc = await parseScriptDocument(bytes, 'epub');
    expect(doc.format).toBe('epub');
    expect(doc.originalDigest).toBe(textDigest(bytes));
    expect(doc.sourceDigest).not.toBe(doc.originalDigest);
    expect(doc.text).toContain('第一章 契丹起源');
    expect(doc.text).toContain('“契丹”八部悄然崛起—风雪初歇。');
    expect(doc.text).toContain('第二章 草原风云');
    expect(doc.text).toContain('松漠都督府传来急报 & 战鼓声。');
    expect(doc.text).not.toContain('alert');
    expect(doc.text).not.toContain('不入正文');
    expect(doc.units.filter(u => u.kind === 'chapter')).toHaveLength(2);
    expect(doc.warnings).toContain('EPUB_TEXT_EXTRACTION');
    expect(doc.warnings).toContain('EPUB_NON_TEXT_CONTENT_NOT_IMPORTED');
  });

  it('rejects DRM-encrypted EPUB with UNSUPPORTED_FORMAT', async () => {
    const encryptionXml = `<?xml version="1.0" encoding="UTF-8"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData>
    <enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>
  </enc:EncryptedData>
</encryption>`;
    const bytes = buildStandardEpub([['ch1.xhtml', '<html><body><p>正文</p></body></html>']], [
      ['META-INF/encryption.xml', encryptionXml],
    ]);
    await expect(importEpub(bytes)).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
  });

  it('rejects XXE/DTD entity declarations in OPF XML', async () => {
    const badOpf = `<?xml version="1.0"?><!DOCTYPE package [<!ENTITY xxe "boom">]><package><manifest/><spine/></package>`;
    const bytes = buildEpub([
      ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>'],
      ['content.opf', badOpf],
    ]);
    await expect(importEpub(bytes)).rejects.toMatchObject({ code: 'MALFORMED_DOCUMENT' });
  });
});

describe('MOBI ebook extraction', () => {
  it('extracts uncompressed UTF-8 MOBI HTML with chapters', async () => {
    const bytes = buildMobi({
      html: '<html><body><h1>第一章 契丹黎明</h1><p>大漠孤烟直&mdash;长河落日圆。</p><mbp:pagebreak/><h1>第二章 南下</h1><p>铁骑踏过长城。</p></body></html>',
      compression: 1,
    });
    const doc = await parseScriptDocument(bytes, 'mobi');
    expect(doc.format).toBe('mobi');
    expect(doc.originalDigest).toBe(textDigest(bytes));
    expect(doc.sourceDigest).not.toBe(doc.originalDigest);
    expect(doc.text).toContain('第一章 契丹黎明');
    expect(doc.text).toContain('大漠孤烟直—长河落日圆。');
    expect(doc.text).toContain('第二章 南下');
    expect(doc.units.filter(u => u.kind === 'chapter')).toHaveLength(2);
    expect(doc.warnings).toContain('MOBI_TEXT_EXTRACTION');
  });

  it('decompresses PalmDOC LZ77 compressed UTF-8 MOBI and strips trailing data entries', async () => {
    const html = '<html><body><h1>第一章 重复的草原历史</h1><p>草原的风吹过草原的河，草原的马群奔向远方。</p><h1>第二章 尾声</h1><p>一切归于平静。</p></body></html>';
    // Trailing entry: 3 bytes payload + backward varint size 4 (0x84)
    const trailing = Uint8Array.from([0xde, 0xad, 0xbe, 0x84]);
    const bytes = buildMobi({
      html,
      compression: 2,
      trailingBytes: trailing,
    });
    const doc = importMobi(bytes);
    expect(doc.format).toBe('mobi');
    expect(doc.text).toContain('第一章 重复的草原历史');
    expect(doc.text).toContain('草原的风吹过草原的河，草原的马群奔向远方。');
    expect(doc.text).toContain('第二章 尾声');
    expect(doc.units.filter(u => u.kind === 'chapter')).toHaveLength(2);
  });

  it('rejects DRM-encrypted MOBI and invalid PalmDB magic', () => {
    const drm = buildMobi({ html: '<p>secret</p>', encryptionType: 2 });
    expect(() => importMobi(drm)).toThrow();
    try { importMobi(drm); } catch (err) { expect(err).toMatchObject({ code: 'UNSUPPORTED_FORMAT' }); }

    const garbage = Buffer.from('not a mobi file at all', 'utf8');
    try { importMobi(garbage); } catch (err) { expect(err).toMatchObject({ code: 'MALFORMED_DOCUMENT' }); }
  });
});

describe('PDF document extraction', () => {
  it('extracts multi-page text-layer PDF and produces valid document metadata', async () => {
    const bytes = buildMinimalPdf([
      'Chapter 1 Early Khitan History',
      'Chapter 2 Rise of the Steppe',
    ]);
    const doc = await parseScriptDocument(bytes, 'pdf');
    expect(doc.format).toBe('pdf');
    expect(doc.originalDigest).toBe(textDigest(bytes));
    expect(doc.sourceDigest).not.toBe(doc.originalDigest);
    expect(doc.text).toContain('Chapter 1 Early Khitan History');
    expect(doc.text).toContain('Chapter 2 Rise of the Steppe');
    expect(doc.units.length).toBeGreaterThanOrEqual(1);
    expect(doc.warnings).toContain('PDF_TEXT_EXTRACTION');
    expect(doc.warnings).toContain('PDF_NON_TEXT_CONTENT_NOT_IMPORTED');
  });

  it('rejects non-PDF bytes and textless scanned-like PDFs', async () => {
    await expect(importPdf(Buffer.from('plain text not pdf'))).rejects.toMatchObject({ code: 'MALFORMED_DOCUMENT' });
    const emptyTextPdf = buildMinimalPdf(['']);
    await expect(importPdf(emptyTextPdf)).rejects.toMatchObject({ code: 'MALFORMED_DOCUMENT' });
  });
});
