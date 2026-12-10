import { crc32 } from 'node:zlib';
import { fromBuffer } from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';
import { SaxesParser } from 'saxes';
import type { SaxesTagNS } from 'saxes';
import { freeze, MAX_DOCUMENT_CHARACTERS, textDigest } from '../data.js';
import { importNovel } from '../novel.js';
import { ImportError, MAX_EBOOK_BYTES } from '../types.js';
import type { ImportedDocument } from '../types.js';
import { extractTextFromHtml, sanitizeExtractedText } from './html-text.js';

const MAX_EPUB_ENTRIES = 4096;
const MAX_EPUB_UNCOMPRESSED_BYTES = 64_000_000;
const MAX_XML_ENTRY_BYTES = 16_000_000;
const CONTAINER_PATH = 'META-INF/container.xml';
const ENCRYPTION_PATH = 'META-INF/encryption.xml';
const TEXT_MEDIA_TYPES = new Set([
  'application/xhtml+xml',
  'text/html',
  'application/x-dtbook+xml',
  'text/plain',
]);
const FONT_OBFUSCATION_ALGORITHMS = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
]);

function malformed(): ImportError {
  return new ImportError('MALFORMED_DOCUMENT', 'epub');
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw malformed();
  }
}

function readXmlStrict(
  bytes: Uint8Array,
  opened: (tag: SaxesTagNS, depth: number) => void,
  closed: (tag: SaxesTagNS, depth: number) => void,
  text: (value: string) => void,
): void {
  const parser = new SaxesParser({ xmlns: true });
  let depth = 0;
  parser.on('doctype', value => {
    // Reject internal DTD subset declarations (e.g. <!ENTITY ...>) to prevent XXE / entity expansion.
    if (value.includes('[')) throw malformed();
  });
  parser.on('error', () => { throw malformed(); });
  parser.on('opentag', tag => {
    if (++depth > 128) throw new ImportError('INPUT_LIMIT', 'epub XML depth');
    opened(tag, depth);
  });
  parser.on('closetag', tag => {
    closed(tag, depth);
    depth--;
  });
  parser.on('text', text);
  parser.on('cdata', text);
  try {
    parser.write(decodeUtf8(bytes)).close();
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw malformed();
  }
}

function attrValue(tag: SaxesTagNS, localName: string): string | undefined {
  for (const attr of Object.values(tag.attributes)) {
    if (attr.local === localName) return attr.value;
  }
  return undefined;
}

function normalizeArchivePath(baseDir: string, relativeHref: string): string | null {
  const withoutFragment = relativeHref.split('#', 1)[0]?.split('?', 1)[0] ?? '';
  if (!withoutFragment) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutFragment);
  } catch {
    decoded = withoutFragment;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const combined = decoded.startsWith('/') ? decoded.slice(1) : (baseDir ? `${baseDir}/${decoded}` : decoded);
  const segments: string[] = [];
  for (const segment of combined.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!segments.length) return null;
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return segments.join('/');
}

function streamEntry(zip: ZipFile, entry: Entry, max: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) { reject(malformed()); return; }
      const chunks: Buffer[] = [];
      let count = 0;
      let checksum = 0;
      stream.on('data', (chunk: Buffer) => {
        count += chunk.length;
        if (count > max) {
          stream.destroy(new ImportError('INPUT_LIMIT', 'epub entry'));
          return;
        }
        checksum = crc32(chunk, checksum);
        chunks.push(chunk);
      });
      stream.on('error', err => reject(err instanceof ImportError ? err : malformed()));
      stream.on('end', () => {
        if (count !== entry.uncompressedSize || checksum !== (entry.crc32 >>> 0)) {
          reject(malformed());
          return;
        }
        resolve(Buffer.concat(chunks, count));
      });
    });
  });
}

function isReadableEpubPart(fileName: string): boolean {
  if (fileName === CONTAINER_PATH || fileName === ENCRYPTION_PATH) return true;
  return /\.(?:opf|xhtml|html|htm|xml|txt)$/i.test(fileName);
}

function readEpubParts(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    fromBuffer(Buffer.from(bytes), { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, zip) => {
      if (error || !zip) { reject(malformed()); return; }
      const selected = new Map<string, Uint8Array>();
      const names = new Set<string>();
      let totalSelectedSize = 0;
      let count = 0;
      let ended = false;
      const fail = (err: unknown) => {
        if (!ended) {
          ended = true;
          zip.close();
          reject(err instanceof ImportError ? err : malformed());
        }
      };
      zip.on('error', fail);
      zip.on('entry', (entry: Entry) => {
        void (async () => {
          if (++count > MAX_EPUB_ENTRIES) throw new ImportError('INPUT_LIMIT', 'epub archive entries');
          if (names.has(entry.fileName) || entry.isEncrypted()) throw malformed();
          names.add(entry.fileName);
          if (!entry.fileName.endsWith('/') && isReadableEpubPart(entry.fileName)) {
            const max = entry.fileName === CONTAINER_PATH || entry.fileName === ENCRYPTION_PATH ? 250_000 : MAX_XML_ENTRY_BYTES;
            if (entry.uncompressedSize > max || (totalSelectedSize += entry.uncompressedSize) > MAX_EPUB_UNCOMPRESSED_BYTES) {
              throw new ImportError('INPUT_LIMIT', 'epub archive size');
            }
            selected.set(entry.fileName, await streamEntry(zip, entry, max));
          }
          if (!ended) zip.readEntry();
        })().catch(fail);
      });
      zip.on('end', () => {
        if (!ended) {
          ended = true;
          zip.close();
          resolve(selected);
        }
      });
      zip.readEntry();
    });
  });
}

function assertNoContentDrm(encryptionBytes: Uint8Array): void {
  let hasContentDrm = false;
  readXmlStrict(
    encryptionBytes,
    tag => {
      if (tag.local === 'EncryptionMethod') {
        const algo = attrValue(tag, 'Algorithm') ?? '';
        if (algo && !FONT_OBFUSCATION_ALGORITHMS.has(algo)) {
          hasContentDrm = true;
        }
      }
    },
    () => {},
    () => {},
  );
  if (hasContentDrm) {
    throw new ImportError('UNSUPPORTED_FORMAT', 'epub drm');
  }
}

function parseContainerOpfPath(containerBytes: Uint8Array): string {
  let opfPath: string | null = null;
  readXmlStrict(
    containerBytes,
    tag => {
      if (tag.local === 'rootfile' && opfPath === null) {
        const fullPath = attrValue(tag, 'full-path');
        const mediaType = attrValue(tag, 'media-type');
        if (fullPath && (!mediaType || mediaType === 'application/oebps-package+xml')) {
          opfPath = fullPath;
        }
      }
    },
    () => {},
    () => {},
  );
  if (!opfPath) throw malformed();
  const normalized = normalizeArchivePath('', opfPath);
  if (!normalized) throw malformed();
  return normalized;
}

interface ManifestItem {
  readonly href: string;
  readonly mediaType: string;
}

function parseOpf(opfBytes: Uint8Array, opfPath: string): readonly string[] {
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
  const manifest = new Map<string, ManifestItem>();
  const spineIds: string[] = [];

  readXmlStrict(
    opfBytes,
    tag => {
      if (tag.local === 'item') {
        const id = attrValue(tag, 'id');
        const href = attrValue(tag, 'href');
        const mediaType = (attrValue(tag, 'media-type') ?? '').toLowerCase();
        const properties = (attrValue(tag, 'properties') ?? '').toLowerCase();
        if (id && href && !properties.split(/\s+/).includes('nav')) {
          manifest.set(id, { href, mediaType });
        }
      } else if (tag.local === 'itemref') {
        const idref = attrValue(tag, 'idref');
        const linear = (attrValue(tag, 'linear') ?? 'yes').toLowerCase();
        if (idref && linear !== 'no') {
          spineIds.push(idref);
        }
      }
    },
    () => {},
    () => {},
  );

  const spinePaths: string[] = [];
  const seen = new Set<string>();
  for (const idref of spineIds) {
    const item = manifest.get(idref);
    if (!item) continue;
    const isText = TEXT_MEDIA_TYPES.has(item.mediaType) || /\.(?:xhtml|html|htm|txt)$/i.test(item.href);
    if (!isText) continue;
    const resolved = normalizeArchivePath(opfDir, item.href);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      spinePaths.push(resolved);
    }
  }
  return spinePaths;
}

/** Decode chapter bytes safely as UTF-8, falling back to UTF-8 replacement if legacy EPUB contains minor encoding glitches. */
function decodeChapterBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(bytes);
  }
}

/**
 * EPUB text extraction: validates OCF ZIP archive with strict size/entry/DRM guards,
 * reads spine XHTML/HTML chapters in reading order, and applies chapter heading recognition.
 */
export async function importEpub(bytes: Uint8Array): Promise<ImportedDocument> {
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw new ImportError('INVALID_INPUT', 'epub bytes');
  if (bytes.length > MAX_EBOOK_BYTES) throw new ImportError('INPUT_LIMIT', 'epub compressed bytes');
  const captured = Uint8Array.from(bytes);
  try {
    const parts = await readEpubParts(captured);
    const encryption = parts.get(ENCRYPTION_PATH);
    if (encryption) assertNoContentDrm(encryption);

    const container = parts.get(CONTAINER_PATH);
    if (!container) throw malformed();
    const opfPath = parseContainerOpfPath(container);
    const opfBytes = parts.get(opfPath);
    if (!opfBytes) throw malformed();

    const spinePaths = parseOpf(opfBytes, opfPath);
    if (!spinePaths.length) throw malformed();

    const sections: string[] = [];
    let totalChars = 0;
    for (const partPath of spinePaths) {
      const chapterBytes = parts.get(partPath);
      if (!chapterBytes) continue;
      const decoded = decodeChapterBytes(chapterBytes);
      const sectionText = partPath.toLowerCase().endsWith('.txt')
        ? sanitizeExtractedText(decoded, 'epub')
        : extractTextFromHtml(decoded, 'epub', MAX_DOCUMENT_CHARACTERS - totalChars);
      if (!sectionText) continue;
      totalChars += sectionText.length + 2;
      if (totalChars > MAX_DOCUMENT_CHARACTERS) {
        throw new ImportError('INPUT_LIMIT', 'epub extracted characters');
      }
      sections.push(sectionText);
    }

    const fullText = sanitizeExtractedText(sections.join('\n\n'), 'epub');
    if (!fullText) throw malformed();

    const parsed = importNovel(fullText);
    const warnings = [
      'EPUB_TEXT_EXTRACTION',
      'EPUB_NON_TEXT_CONTENT_NOT_IMPORTED',
      ...parsed.warnings,
    ];
    return freeze({
      ...parsed,
      format: 'epub',
      originalDigest: textDigest(captured),
      warnings,
    });
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw malformed();
  }
}
