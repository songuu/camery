import { z } from 'zod';
import { ImportError, maxBytesForFormat } from '../types.js';
import { validateImportedDocument } from '../document.js';
import { importFountain, importScriptTable } from '../screenplay.js';
import { importDocx } from './docx.js';
import { importEpub } from './epub.js';
import { importMobi } from './mobi.js';
import { importPdf } from './pdf.js';

const Format = z.enum(['docx', 'fountain', 'csv', 'tsv', 'epub', 'mobi', 'pdf']);

/** Preview and persistence must interpret the same bytes with the same parser. */
export async function parseScriptDocument(bytes: Uint8Array, format: unknown) {
  const parsed = Format.safeParse(format);
  if (!parsed.success || !(bytes instanceof Uint8Array) || !bytes.length) throw new ImportError('INVALID_INPUT', 'script import');
  if (bytes.length > maxBytesForFormat(parsed.data)) throw new ImportError('INPUT_LIMIT', 'script bytes');
  // Own the bytes across asynchronous extraction boundaries.
  const original = Uint8Array.from(bytes);
  if (parsed.data === 'docx') return validateImportedDocument(await importDocx(original));
  if (parsed.data === 'epub') return validateImportedDocument(await importEpub(original));
  if (parsed.data === 'mobi') return validateImportedDocument(importMobi(original));
  if (parsed.data === 'pdf') return validateImportedDocument(await importPdf(original));
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(original); }
  catch { throw new ImportError('MALFORMED_DOCUMENT', 'script encoding'); }
  return validateImportedDocument(parsed.data === 'fountain' ? importFountain(text) : importScriptTable(text, parsed.data === 'tsv' ? '\t' : ','));
}
