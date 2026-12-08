import { z } from 'zod';
import { ImportError } from '../types.js';
import { validateImportedDocument } from '../document.js';
import { importFountain, importScriptTable } from '../screenplay.js';
import { importDocx } from './docx.js';

const Format = z.enum(['docx', 'fountain', 'csv', 'tsv']);

/** Preview and persistence must interpret the same bytes with the same parser. */
export async function parseScriptDocument(bytes: Uint8Array, format: unknown) {
  const parsed = Format.safeParse(format);
  if (!parsed.success || !(bytes instanceof Uint8Array) || !bytes.length) throw new ImportError('INVALID_INPUT', 'script import');
  if (bytes.length > 8_000_000) throw new ImportError('INPUT_LIMIT', 'script bytes');
  // Own the bytes across the asynchronous DOCX extraction boundary.
  const original = Uint8Array.from(bytes);
  if (parsed.data === 'docx') return validateImportedDocument(await importDocx(original));
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(original); }
  catch { throw new ImportError('MALFORMED_DOCUMENT', 'script encoding'); }
  return validateImportedDocument(parsed.data === 'fountain' ? importFountain(text) : importScriptTable(text, parsed.data === 'tsv' ? '\t' : ','));
}
