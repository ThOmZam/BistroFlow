/**
 * URL and HTML sanitization helpers for untrusted customer/settings fields.
 */

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[a-zA-Z0-9+/=\s]+$/i;

/**
 * Validates that an external link uses only http: or https: protocols.
 * Rejects javascript:, data:, vbscript:, file:, etc.
 */
export function sanitizeExternalHttpUrl(rawUrl?: string | null): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Validates payment receipt hrefs: allows http:/https: URLs or strict raster data:image URIs.
 * Blocks javascript: and executable data:text/html or data:image/svg+xml payloads.
 */
export function sanitizeReceiptHref(rawValue?: string | null): string | null {
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }

  return sanitizeExternalHttpUrl(trimmed);
}

/**
 * Escapes HTML special characters for safe interpolation inside print popups.
 */
export function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
