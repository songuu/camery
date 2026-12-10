import { extractText, getDocumentProxy } from 'unpdf';
import { freeze, MAX_DOCUMENT_CHARACTERS, textDigest } from '../data.js';
import { importNovel } from '../novel.js';
import { ImportError, MAX_EBOOK_BYTES } from '../types.js';
import type { ImportedDocument } from '../types.js';
import { sanitizeExtractedText } from './html-text.js';

const MAX_PDF_PAGES = 2_000;
const PDF_HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

function malformed(): ImportError {
  return new ImportError('MALFORMED_DOCUMENT', 'pdf');
}

function hasPdfSignature(bytes: Uint8Array): boolean {
  // PDF spec allows up to 1024 leading bytes before %PDF- header.
  const searchLimit = Math.min(bytes.length, 1024);
  for (let start = 0; start + PDF_HEADER.length <= searchLimit; start++) {
    let match = true;
    for (let i = 0; i < PDF_HEADER.length; i++) {
      if (bytes[start + i] !== PDF_HEADER[i]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

function isPasswordError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  return name === 'PasswordException' || /password/i.test(message);
}

/**
 * PDF text extraction via unpdf (pdf.js): verifies PDF signature, enforces byte/page/character bounds,
 * rejects password-protected PDFs explicitly, and applies chapter heading recognition.
 */
export async function importPdf(bytes: Uint8Array): Promise<ImportedDocument> {
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw new ImportError('INVALID_INPUT', 'pdf bytes');
  if (bytes.length > MAX_EBOOK_BYTES) throw new ImportError('INPUT_LIMIT', 'pdf bytes');
  const captured = Uint8Array.from(bytes);
  if (!hasPdfSignature(captured)) throw malformed();

  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    // Pass a detached copy so pdf.js never mutates the caller/digest buffer.
    pdf = await getDocumentProxy(Uint8Array.from(captured));
    if (pdf.numPages < 1) throw malformed();
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new ImportError('INPUT_LIMIT', 'pdf pages');
    }

    const extracted = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text ?? '')];

    const sections: string[] = [];
    let totalChars = 0;
    for (const page of pages) {
      const cleanedPage = sanitizeExtractedText(page, 'pdf');
      if (!cleanedPage) continue;
      totalChars += cleanedPage.length + 2;
      if (totalChars > MAX_DOCUMENT_CHARACTERS) {
        throw new ImportError('INPUT_LIMIT', 'pdf extracted characters');
      }
      sections.push(cleanedPage);
    }

    const fullText = sanitizeExtractedText(sections.join('\n\n'), 'pdf');
    if (!fullText) {
      // Scanned/image-only PDFs contain no embedded text layer.
      throw new ImportError('MALFORMED_DOCUMENT', 'pdf no extractable text');
    }

    const parsed = importNovel(fullText);
    const warnings = [
      'PDF_TEXT_EXTRACTION',
      'PDF_NON_TEXT_CONTENT_NOT_IMPORTED',
      ...parsed.warnings,
    ];
    return freeze({
      ...parsed,
      format: 'pdf',
      originalDigest: textDigest(captured),
      warnings,
    });
  } catch (error) {
    if (error instanceof ImportError) throw error;
    if (isPasswordError(error)) throw new ImportError('UNSUPPORTED_FORMAT', 'pdf encrypted');
    throw malformed();
  } finally {
    if (pdf) {
      try {
        if ('destroy' in pdf && typeof pdf.destroy === 'function') await pdf.destroy();
        else if ('cleanup' in pdf && typeof pdf.cleanup === 'function') await pdf.cleanup();
      } catch { /* Cleanup errors do not mask extraction results. */ }
    }
  }
}
