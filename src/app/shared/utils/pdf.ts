const DATA_URL_PREFIX = /^data:[^,]*?;base64,/i;
const PDF_MIME = 'application/pdf';

/**
 * Brings PDF content from the backend to a clean base64 string.
 *
 * Backend may return the content in different shapes:
 * - raw base64: `JVBERi0x...`
 * - data URL: `data:application/pdf;base64,JVBERi0x...`
 * - JSON-encoded string with quotes: `"data:application/pdf;base64,JVBERi0x..."`
 * - with line breaks / spaces inside, or in base64url alphabet (`-` and `_`).
 *
 * Returns `null` when nothing usable is left.
 */
export function normalizePdfBase64(content: string | null | undefined): string | null {
  if (!content) {
    return null;
  }

  let value = content.trim();

  // Strip wrapping quotes, including escaped ones (`\"`) from double JSON encoding.
  value = value.replace(/^[\\"'\s]+|[\\"'\s]+$/g, '');
  value = value.replace(/\\[nr]/g, '').replace(DATA_URL_PREFIX, '');
  value = value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');

  const padding = value.length % 4;

  if (padding === 1) {
    return null;
  }

  if (padding) {
    value += '='.repeat(4 - padding);
  }

  return /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : null;
}

/** `true` when the content is a link to the file, not the file itself. */
export function isPdfUrl(content: string | null | undefined): boolean {
  return /^(https?:|blob:)/i.test(content?.trim().replace(/^["']+/, '') ?? '');
}

export function toPdfDataUrl(base64: string): string {
  return `data:${PDF_MIME};base64,${base64}`;
}

/** Decodes base64 into a PDF Blob. Throws when the base64 is broken. */
export function base64ToPdfBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new Blob([bytes], { type: PDF_MIME });
}
