import { MAX_DOCUMENT_CHARACTERS } from '../data.js';
import { ImportError } from '../types.js';

const NAMED_ENTITIES: Readonly<Record<string, string>> = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: '\u3000',
  thinsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  laquo: '«',
  raquo: '»',
  middot: '·',
  bull: '•',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  divide: '÷',
  plusmn: '±',
  deg: '°',
  sect: '§',
  para: '¶',
});

const SKIP_CONTENT_TAGS = new Set(['script', 'style', 'head', 'svg', 'noscript', 'title', 'nav']);
const BLOCK_TAGS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'li', 'ul', 'ol', 'tr', 'table', 'blockquote', 'pre',
  'section', 'article', 'header', 'footer', 'aside', 'main',
  'dt', 'dd', 'dl', 'figure', 'figcaption', 'hr', 'br', 'mbp:pagebreak',
]);

/** Decode standard HTML/XML character references in linear time without executing external entities. */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  let out = '';
  let index = 0;
  while (index < input.length) {
    const amp = input.indexOf('&', index);
    if (amp === -1) {
      out += input.slice(index);
      break;
    }
    out += input.slice(index, amp);
    const semi = input.indexOf(';', amp + 1);
    if (semi === -1 || semi - amp > 16) {
      out += '&';
      index = amp + 1;
      continue;
    }
    const entity = input.slice(amp + 1, semi);
    let replacement: string | null = null;
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const hex = entity.slice(2);
      if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
        const code = Number.parseInt(hex, 16);
        if (code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
          replacement = String.fromCodePoint(code);
        }
      }
    } else if (entity.startsWith('#')) {
      const dec = entity.slice(1);
      if (/^[0-9]{1,7}$/.test(dec)) {
        const code = Number.parseInt(dec, 10);
        if (code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
          replacement = String.fromCodePoint(code);
        }
      }
    } else if (Object.hasOwn(NAMED_ENTITIES, entity)) {
      replacement = NAMED_ENTITIES[entity]!;
    } else {
      const lower = entity.toLowerCase();
      if (Object.hasOwn(NAMED_ENTITIES, lower)) {
        replacement = NAMED_ENTITIES[lower]!;
      }
    }
    if (replacement !== null) {
      out += replacement;
      index = semi + 1;
    } else {
      out += '&';
      index = amp + 1;
    }
  }
  return out;
}

/** Normalize extracted document text: remove NULs, repair ill-formed surrogates, collapse excessive blank lines. */
export function sanitizeExtractedText(raw: string, operation: string): string {
  const cleaned = raw
    .replaceAll('\0', '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .toWellFormed();
  if (cleaned.length > MAX_DOCUMENT_CHARACTERS) {
    throw new ImportError('INPUT_LIMIT', `${operation} extracted characters`);
  }
  return cleaned;
}

/**
 * Linear-time HTML/XHTML to plain text extractor for EPUB/MOBI chapters.
 * Strips non-body containers (head/script/style/svg/nav) while preserving paragraph and heading boundaries.
 */
export function extractTextFromHtml(html: string, operation: string, maxChars = MAX_DOCUMENT_CHARACTERS): string {
  const parts: string[] = [];
  let length = 0;
  let skipTag: string | null = null;
  let skipDepth = 0;
  let inPre = false;
  let index = 0;

  const push = (chunk: string) => {
    if (!chunk) return;
    length += chunk.length;
    if (length > maxChars + 65_536) {
      throw new ImportError('INPUT_LIMIT', `${operation} extracted text`);
    }
    parts.push(chunk);
  };

  while (index < html.length) {
    const lt = html.indexOf('<', index);
    if (lt === -1) {
      if (skipTag === null) {
        const text = decodeHtmlEntities(html.slice(index));
        push(inPre ? text : text.replace(/[\r\n\t ]+/g, ' '));
      }
      break;
    }
    if (lt > index && skipTag === null) {
      const text = decodeHtmlEntities(html.slice(index, lt));
      push(inPre ? text : text.replace(/[\r\n\t ]+/g, ' '));
    }

    // HTML comments <!-- ... -->
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    // CDATA sections <![CDATA[ ... ]]>
    if (html.startsWith('<![CDATA[', lt)) {
      const end = html.indexOf(']]>', lt + 9);
      const body = end === -1 ? html.slice(lt + 9) : html.slice(lt + 9, end);
      if (skipTag === null) push(body);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    // Processing instructions or DOCTYPE
    if (html.startsWith('<?', lt) || html.startsWith('<!', lt)) {
      const gt = html.indexOf('>', lt + 2);
      index = gt === -1 ? html.length : gt + 1;
      continue;
    }

    // Find closing '>' respecting single/double quoted attribute values
    let cursor = lt + 1;
    let quote: string | null = null;
    while (cursor < html.length) {
      const ch = html[cursor]!;
      if (quote !== null) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      cursor++;
    }
    if (cursor >= html.length) break;

    const rawTag = html.slice(lt + 1, cursor).trim();
    index = cursor + 1;
    if (!rawTag) continue;

    const closing = rawTag.startsWith('/');
    const selfClosing = !closing && rawTag.endsWith('/');
    const nameSlice = closing ? rawTag.slice(1).trimStart() : rawTag;
    let nameEnd = 0;
    while (nameEnd < nameSlice.length && !/[\s/>]/.test(nameSlice[nameEnd]!)) nameEnd++;
    const tagName = nameSlice.slice(0, nameEnd).toLowerCase();
    if (!tagName) continue;

    if (skipTag !== null) {
      if (tagName === skipTag) {
        if (closing) {
          skipDepth--;
          if (skipDepth <= 0) {
            skipTag = null;
            skipDepth = 0;
          }
        } else if (!selfClosing) {
          skipDepth++;
        }
      }
      continue;
    }

    if (!closing && !selfClosing && SKIP_CONTENT_TAGS.has(tagName)) {
      skipTag = tagName;
      skipDepth = 1;
      continue;
    }

    if (tagName === 'pre') {
      inPre = !closing && !selfClosing;
    }

    if (tagName === 'br' || tagName === 'hr' || tagName === 'mbp:pagebreak') {
      push('\n');
    } else if (closing && (tagName === 'td' || tagName === 'th')) {
      push('\t');
    } else if (BLOCK_TAGS.has(tagName)) {
      push('\n');
    }
  }

  return sanitizeExtractedText(parts.join(''), operation);
}
