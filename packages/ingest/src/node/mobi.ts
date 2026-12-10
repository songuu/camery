import { freeze, MAX_DOCUMENT_CHARACTERS, textDigest } from '../data.js';
import { importNovel } from '../novel.js';
import { ImportError, MAX_EBOOK_BYTES } from '../types.js';
import type { ImportedDocument } from '../types.js';
import { extractTextFromHtml, sanitizeExtractedText } from './html-text.js';

const MAX_MOBI_RECORDS = 65_535;
const MAX_MOBI_UNCOMPRESSED_BYTES = 64_000_000;
const MAX_HUFF_DEPTH = 32;

function malformed(): ImportError {
  return new ImportError('MALFORMED_DOCUMENT', 'mobi');
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  if (start < 0 || start + length > bytes.length) throw malformed();
  let result = '';
  for (let i = 0; i < length; i++) result += String.fromCharCode(bytes[start + i]!);
  return result;
}

function readU16BE(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 2 > bytes.length) throw malformed();
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) throw malformed();
  return ((bytes[offset]! * 0x1000000) + ((bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!)) >>> 0;
}

/** Read PalmDB record byte slices with strict bounds and monotonicity verification. */
function readPalmRecords(bytes: Uint8Array): readonly Uint8Array[] {
  if (bytes.length < 78) throw malformed();
  const typeCreator = readAscii(bytes, 60, 8);
  if (typeCreator !== 'BOOKMOBI' && typeCreator !== 'TEXtREAd') {
    throw malformed();
  }
  const numRecords = readU16BE(bytes, 76);
  if (numRecords < 2 || numRecords > MAX_MOBI_RECORDS) throw malformed();
  const headerEnd = 78 + numRecords * 8;
  if (headerEnd > bytes.length) throw malformed();

  const offsets: number[] = [];
  for (let i = 0; i < numRecords; i++) {
    const offset = readU32BE(bytes, 78 + i * 8);
    if (offset < headerEnd || offset > bytes.length) throw malformed();
    if (i > 0 && offset < offsets[i - 1]!) throw malformed();
    offsets.push(offset);
  }

  const records: Uint8Array[] = [];
  for (let i = 0; i < numRecords; i++) {
    const start = offsets[i]!;
    const end = i + 1 < numRecords ? offsets[i + 1]! : bytes.length;
    records.push(bytes.subarray(start, end));
  }
  return records;
}

/** Trim MOBI trailing extra data entries (variable-width backward size + multibyte overlap). */
function trimTrailingData(record: Uint8Array, extraFlags: number): Uint8Array {
  let end = record.length;
  // Bits 1..15 indicate backward-encoded variable-length trailing entries.
  let flags = extraFlags >>> 1;
  while (flags > 0) {
    if ((flags & 1) !== 0) {
      let size = 0;
      let shift = 0;
      let pos = end - 1;
      let steps = 0;
      while (pos >= 0 && steps < 4) {
        const b = record[pos]!;
        size |= (b & 0x7f) << shift;
        shift += 7;
        pos--;
        steps++;
        if ((b & 0x80) !== 0) break;
      }
      if (size <= 0 || size > end) break;
      end -= size;
    }
    flags >>>= 1;
  }
  // Bit 0 indicates multibyte character overlap count in the final byte's low 2 bits + 1.
  if ((extraFlags & 1) !== 0 && end > 0) {
    const overlap = (record[end - 1]! & 0x03) + 1;
    if (overlap <= end) end -= overlap;
  }
  return record.subarray(0, end);
}

/** Decompress a single PalmDOC LZ77 record with strict output bounds. */
function decompressPalmDoc(input: Uint8Array, maxOutput: number): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < input.length) {
    const byte = input[i++]!;
    if (byte === 0 || (byte >= 9 && byte <= 0x7f)) {
      out.push(byte);
    } else if (byte >= 1 && byte <= 8) {
      if (i + byte > input.length) throw malformed();
      for (let k = 0; k < byte; k++) out.push(input[i++]!);
    } else if (byte >= 0x80 && byte <= 0xbf) {
      if (i >= input.length) throw malformed();
      const next = input[i++]!;
      const combined = ((byte << 8) | next) & 0x3fff;
      const distance = combined >>> 3;
      const length = (combined & 0x07) + 3;
      if (distance === 0 || distance > out.length) throw malformed();
      if (out.length + length > maxOutput) throw new ImportError('INPUT_LIMIT', 'mobi decompression');
      for (let k = 0; k < length; k++) {
        out.push(out[out.length - distance]!);
      }
    } else {
      // 0xc0..0xff: space followed by (byte ^ 0x80)
      out.push(0x20, byte ^ 0x80);
    }
    if (out.length > maxOutput) throw new ImportError('INPUT_LIMIT', 'mobi decompression');
  }
  return Uint8Array.from(out);
}

interface HuffCdicDecoder {
  decode(record: Uint8Array, maxOutput: number): Uint8Array;
}

/** Build Huff/CDIC decompressor for MOBI compression type 17480. */
function createHuffCdicDecoder(records: readonly Uint8Array[], huffOffset: number, huffCount: number): HuffCdicDecoder {
  if (huffCount < 2 || huffOffset < 1 || huffOffset + huffCount > records.length) throw malformed();
  const huff = records[huffOffset]!;
  if (huff.length < 24 || readAscii(huff, 0, 4) !== 'HUFF') throw malformed();

  const cacheOffset = readU32BE(huff, 16);
  const baseOffset = readU32BE(huff, 20);
  if (cacheOffset + 256 * 4 > huff.length || baseOffset + 64 * 4 > huff.length) throw malformed();

  const dict1 = new Uint32Array(256);
  for (let i = 0; i < 256; i++) dict1[i] = readU32BE(huff, cacheOffset + i * 4);

  const minCode = new BigUint64Array(33);
  const maxCode = new BigUint64Array(33);
  const offsetTable = new Uint32Array(33);
  for (let codelen = 1; codelen <= 32; codelen++) {
    const idx = (codelen - 1) * 2;
    const min = readU32BE(huff, baseOffset + idx * 4);
    const max = readU32BE(huff, baseOffset + (idx + 1) * 4);
    minCode[codelen] = BigInt(min) << BigInt(32 - codelen);
    maxCode[codelen] = ((BigInt(max) + 1n) << BigInt(32 - codelen)) - 1n;
    offsetTable[codelen] = min;
  }

  let codeLength = 0;
  const dictionary: { slice: Uint8Array; terminal: boolean }[] = [];
  for (let r = 1; r < huffCount; r++) {
    const cdic = records[huffOffset + r]!;
    if (cdic.length < 16 || readAscii(cdic, 0, 4) !== 'CDIC') throw malformed();
    const phrases = readU32BE(cdic, 8);
    const bits = readU32BE(cdic, 12);
    if (r === 1) codeLength = bits;
    if (bits <= 0 || bits > 16) throw malformed();
    const count = Math.min(1 << bits, phrases - dictionary.length);
    for (let i = 0; i < count; i++) {
      const entryOffset = 16 + i * 2;
      if (entryOffset + 2 > cdic.length) throw malformed();
      const rel = readU16BE(cdic, entryOffset);
      const pos = 16 + rel;
      if (pos + 2 > cdic.length) throw malformed();
      const rawLen = readU16BE(cdic, pos);
      const len = rawLen & 0x7fff;
      const terminal = (rawLen & 0x8000) !== 0;
      if (pos + 2 + len > cdic.length) throw malformed();
      dictionary.push({ slice: cdic.subarray(pos + 2, pos + 2 + len), terminal });
    }
  }
  if (codeLength === 0 || !dictionary.length) throw malformed();

  function unpack(slice: Uint8Array, out: number[], maxOutput: number, depth: number): void {
    if (depth > MAX_HUFF_DEPTH) throw malformed();
    let bitPos = 0;
    const totalBits = slice.length * 8;
    while (bitPos < totalBits) {
      // Read next 32 bits starting at bitPos (zero-padded at end)
      let x = 0n;
      for (let b = 0; b < 4; b++) {
        const byteIdx = (bitPos >>> 3) + b;
        const val = byteIdx < slice.length ? slice[byteIdx]! : 0;
        x = (x << 8n) | BigInt(val);
      }
      const bitOff = bitPos & 7;
      if (bitOff > 0) {
        const extraIdx = (bitPos >>> 3) + 4;
        const extra = extraIdx < slice.length ? slice[extraIdx]! : 0;
        x = ((x << BigInt(bitOff)) | BigInt(extra >>> (8 - bitOff))) & 0xffffffffn;
      }

      const d = dict1[Number(x >> 24n)]!;
      let codelen = d & 0x1f;
      const term = (d & 0x80) !== 0;
      let maxcode = BigInt(d >>> 8);
      if (codelen === 0) throw malformed();
      if (!term) {
        while (codelen < 32 && x < minCode[codelen]!) codelen++;
        maxcode = maxCode[codelen]!;
      } else {
        maxcode = ((maxcode + 1n) << BigInt(32 - codelen)) - 1n;
      }
      bitPos += codelen;
      if (bitPos > totalBits) break;

      const idx = Number((maxcode - x) >> BigInt(32 - codelen));
      if (idx < 0 || idx >= dictionary.length) throw malformed();
      const entry = dictionary[idx]!;
      if (entry.terminal) {
        if (out.length + entry.slice.length > maxOutput) {
          throw new ImportError('INPUT_LIMIT', 'mobi huff decompression');
        }
        for (let k = 0; k < entry.slice.length; k++) out.push(entry.slice[k]!);
      } else {
        unpack(entry.slice, out, maxOutput, depth + 1);
      }
    }
  }

  return {
    decode(record: Uint8Array, maxOutput: number): Uint8Array {
      const out: number[] = [];
      unpack(record, out, maxOutput, 0);
      return Uint8Array.from(out);
    },
  };
}

function decodeMobiBytes(bytes: Uint8Array, encodingCode: number): string {
  if (encodingCode === 1252) {
    return new TextDecoder('windows-1252', { fatal: false }).decode(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(bytes);
  }
}

/**
 * Pure TypeScript MOBI/PRC/PalmDOC text extractor: validates PalmDB container,
 * rejects DRM-encrypted ebooks, decompresses No-Compression / PalmDOC LZ77 / Huff-CDIC streams,
 * extracts reading text, and applies chapter heading recognition.
 */
export function importMobi(bytes: Uint8Array): ImportedDocument {
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw new ImportError('INVALID_INPUT', 'mobi bytes');
  if (bytes.length > MAX_EBOOK_BYTES) throw new ImportError('INPUT_LIMIT', 'mobi bytes');
  const captured = Uint8Array.from(bytes);

  try {
    const records = readPalmRecords(captured);
    const header = records[0]!;
    if (header.length < 16) throw malformed();

    const compression = readU16BE(header, 0);
    const textLength = readU32BE(header, 4);
    const textRecordCount = readU16BE(header, 8);
    const encryptionType = readU16BE(header, 12);

    if (encryptionType !== 0) {
      throw new ImportError('UNSUPPORTED_FORMAT', 'mobi drm');
    }
    if (textRecordCount < 1 || 1 + textRecordCount > records.length) throw malformed();
    if (textLength > MAX_MOBI_UNCOMPRESSED_BYTES) {
      throw new ImportError('INPUT_LIMIT', 'mobi text length');
    }

    let encodingCode = 65001;
    let extraRecordFlags = 0;
    let huffDecoder: HuffCdicDecoder | null = null;

    const hasMobiHeader = header.length >= 36 && readAscii(header, 16, 4) === 'MOBI';
    if (hasMobiHeader) {
      const mobiHeaderLength = readU32BE(header, 20);
      if (mobiHeaderLength >= 16 && header.length >= 32) {
        encodingCode = readU32BE(header, 28);
      }
      if (mobiHeaderLength >= 228 && header.length >= 244) {
        extraRecordFlags = readU16BE(header, 242);
      }
      if (compression === 17480) {
        if (mobiHeaderLength < 104 || header.length < 120) throw malformed();
        const huffOffset = readU32BE(header, 112);
        const huffCount = readU32BE(header, 116);
        huffDecoder = createHuffCdicDecoder(records, huffOffset, huffCount);
      }
    } else if (compression === 17480) {
      throw malformed();
    }

    if (compression !== 1 && compression !== 2 && compression !== 17480) {
      throw new ImportError('UNSUPPORTED_FORMAT', 'mobi compression');
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    for (let i = 1; i <= textRecordCount; i++) {
      const rawRecord = extraRecordFlags ? trimTrailingData(records[i]!, extraRecordFlags) : records[i]!;
      const remaining = MAX_MOBI_UNCOMPRESSED_BYTES - totalBytes;
      let plain: Uint8Array;
      if (compression === 1) {
        if (rawRecord.length > remaining) throw new ImportError('INPUT_LIMIT', 'mobi uncompressed bytes');
        plain = rawRecord;
      } else if (compression === 2) {
        plain = decompressPalmDoc(rawRecord, Math.min(remaining, 131_072));
      } else {
        plain = huffDecoder!.decode(rawRecord, Math.min(remaining, 131_072));
      }
      totalBytes += plain.length;
      if (totalBytes > MAX_MOBI_UNCOMPRESSED_BYTES) {
        throw new ImportError('INPUT_LIMIT', 'mobi uncompressed bytes');
      }
      chunks.push(plain);
    }

    const combined = Buffer.concat(chunks, totalBytes);
    const bounded = textLength > 0 && textLength < combined.length ? combined.subarray(0, textLength) : combined;
    const rawMarkup = decodeMobiBytes(bounded, encodingCode);

    const looksHtml = /<(?:html|body|p|div|br|h[1-6]|mbp:pagebreak)\b/i.test(rawMarkup);
    const fullText = looksHtml
      ? extractTextFromHtml(rawMarkup, 'mobi', MAX_DOCUMENT_CHARACTERS)
      : sanitizeExtractedText(rawMarkup, 'mobi');

    if (!fullText) throw malformed();

    const parsed = importNovel(fullText);
    const warnings = [
      'MOBI_TEXT_EXTRACTION',
      'MOBI_NON_TEXT_CONTENT_NOT_IMPORTED',
      ...parsed.warnings,
    ];
    return freeze({
      ...parsed,
      format: 'mobi',
      originalDigest: textDigest(captured),
      warnings,
    });
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw malformed();
  }
}
