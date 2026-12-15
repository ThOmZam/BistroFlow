import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';

const CACHE_TTL_MS = 60 * 1000;
let cachedSettings = null;
let cachedAt = 0;

const ALLOWED_RASTER_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const MAX_EXTERNAL_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB strict streaming cap

function cleanStr(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function resolveServerFirebaseConfig() {
  try {
    if (process.env.VITE_FIREBASE_CONFIG_JSON) {
      const parsed = JSON.parse(process.env.VITE_FIREBASE_CONFIG_JSON);
      if (parsed?.projectId && parsed?.apiKey) {
        return {
          projectId: cleanStr(parsed.projectId),
          apiKey: cleanStr(parsed.apiKey),
          databaseId: cleanStr(parsed.firestoreDatabaseId || parsed.databaseId) || '(default)',
        };
      }
    }

    const projectId = cleanStr(process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID);
    const apiKey = cleanStr(process.env.VITE_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY);
    const databaseId = cleanStr(
      process.env.VITE_FIREBASE_DATABASE_ID ||
      process.env.FIREBASE_DATABASE_ID ||
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID
    ) || '(default)';

    if (projectId && apiKey) {
      return { projectId, apiKey, databaseId };
    }

    const configPaths = [
      path.join(process.cwd(), 'firebase-applet-config.json'),
      path.resolve('firebase-applet-config.json'),
    ];
    for (const cfgPath of configPaths) {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (parsed?.projectId && parsed?.apiKey) {
          return {
            projectId: cleanStr(parsed.projectId),
            apiKey: cleanStr(parsed.apiKey),
            databaseId: cleanStr(parsed.firestoreDatabaseId) || '(default)',
          };
        }
      }
    }
  } catch (err) {
    console.warn('[SEO] Firebase config resolve warning:', err?.message || err);
  }
  return null;
}

function decodeFirestoreValue(field) {
  if (!field || typeof field !== 'object') return undefined;
  if ('stringValue' in field) return field.stringValue;
  if ('booleanValue' in field) return field.booleanValue;
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return Number(field.doubleValue);
  if ('nullValue' in field) return null;
  return undefined;
}

function parseFirestoreDocument(docJson) {
  const fields = docJson?.fields;
  if (!fields || typeof fields !== 'object') return {};
  const result = {};
  for (const [key, val] of Object.entries(fields)) {
    const decoded = decodeFirestoreValue(val);
    if (decoded !== undefined) {
      result[key] = decoded;
    }
  }
  return result;
}

export async function fetchRestaurantSettings({ bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && cachedSettings && now - cachedAt < CACHE_TTL_MS) {
    return cachedSettings;
  }

  const cfg = resolveServerFirebaseConfig();
  if (!cfg) {
    return cachedSettings || {};
  }

  try {
    const dbName = encodeURIComponent(cfg.databaseId || '(default)');
    const project = encodeURIComponent(cfg.projectId);
    const key = encodeURIComponent(cfg.apiKey);
    const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/${dbName}/documents/settings/general?key=${key}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(2500),
    });

    if (res.ok) {
      const json = await res.json();
      const parsed = parseFirestoreDocument(json);
      cachedSettings = parsed;
      cachedAt = now;
      return parsed;
    }
  } catch (err) {
    console.warn('[SEO] Firestore settings fetch warning:', err?.message || err);
  }

  return cachedSettings || {};
}

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // "this", private 10/8, loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp) {
  const ip = cleanStr(rawIp).replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  const ipVer = net.isIP(ip);
  if (ipVer === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (ipVer === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const mappedV4 = ip.slice(7);
      if (net.isIP(mappedV4) === 4) return isPrivateOrReservedIpv4(mappedV4);
      return true;
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // link-local fe80::/10
    if (ip.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

export async function fetchSafeExternalImage(rawUrl, maxBytes = MAX_EXTERNAL_IMAGE_BYTES) {
  const candidate = cleanStr(rawUrl);
  if (!candidate) return null;

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return null;
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) return null;
  } else {
    let records;
    try {
      records = await dns.lookup(hostname, { all: true, verbatim: true });
    } catch {
      return null;
    }
    if (!Array.isArray(records) || records.length === 0) return null;
    for (const rec of records) {
      if (!rec?.address || isPrivateOrReservedIp(rec.address)) {
        return null;
      }
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const imgRes = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual', // Block redirect-based SSRF to internal networks
      signal: controller.signal,
    });

    if (!imgRes.ok || (imgRes.status >= 300 && imgRes.status < 400)) {
      return null;
    }

    const rawContentType = cleanStr(imgRes.headers.get('content-type')).split(';')[0].toLowerCase();
    if (!ALLOWED_RASTER_IMAGE_MIMES.has(rawContentType)) {
      return null;
    }

    const declaredLen = Number(imgRes.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      return null;
    }

    if (!imgRes.body || typeof imgRes.body.getReader !== 'function') {
      return null;
    }

    const reader = imgRes.body.getReader();
    const chunks = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(Buffer.from(value));
    }

    if (totalBytes === 0) return null;
    return {
      contentType: rawContentType,
      buffer: Buffer.concat(chunks, totalBytes),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function getRequestOrigin(req) {
  const protoHeader = req?.headers?.['x-forwarded-proto'];
  const rawProto = cleanStr(Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';

  const hostHeader = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  const rawHost = cleanStr(Array.isArray(hostHeader) ? hostHeader[0] : hostHeader)
    .split(',')[0]
    .trim();

  if (rawHost && /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) && !rawHost.includes('..')) {
    return `${proto}://${rawHost}`;
  }
  return cleanStr(process.env.APP_URL) || 'https://bocadossc.vercel.app';
}

export function computeLogoHash(logoUrl) {
  const raw = cleanStr(logoUrl);
  if (!raw) return 'default';
  return crypto.createHash('md5').update(raw).digest('hex').slice(0, 10);
}

export function parseDataImageUri(dataUri) {
  const raw = cleanStr(dataUri);
  const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  if (!ALLOWED_RASTER_IMAGE_MIMES.has(mimeType)) return null;
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length > MAX_EXTERNAL_IMAGE_BYTES) return null;
  return {
    mimeType,
    buffer,
  };
}

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildDescription(settings, restaurantName, slogan) {
  const address = cleanStr(settings.restaurantAddress);
  const parts = [];
  if (slogan) {
    parts.push(/[.!?]$/.test(slogan) ? slogan : `${slogan}.`);
  }
  if (address) {
    parts.push(`Encuéntranos en ${address}.`);
  }
  parts.push(`Explora el menú digital de ${restaurantName} y realiza tu pedido en línea de forma rápida y sencilla.`);
  const combined = parts.join(' ').replace(/\s+/g, ' ').trim();
  return combined.length > 165 ? `${combined.slice(0, 162).trimEnd()}...` : combined;
}

export function buildSeoPayload(settings = {}, origin = '', pathname = '/') {
  const restaurantName = cleanStr(settings.restaurantName) || "Q' Sandwich";
  const slogan = cleanStr(settings.slogan || settings.tagline) || 'Menú Digital & Pedidos en Línea';
  const brandColor = /^#[0-9a-fA-F]{6}$/.test(cleanStr(settings.brandColor))
    ? cleanStr(settings.brandColor)
    : '#2563eb';
  const rawLogo = cleanStr(settings.logoUrl);
  const phone = cleanStr(settings.restaurantPhone);
  const address = cleanStr(settings.restaurantAddress);

  const title = slogan && !slogan.toLowerCase().includes(restaurantName.toLowerCase())
    ? `${restaurantName} – ${slogan}`
    : restaurantName;
  const description = buildDescription(settings, restaurantName, slogan);

  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const canonicalUrl = cleanOrigin ? `${cleanOrigin}${cleanPath === '/' ? '/' : cleanPath}` : '';

  const logoHash = computeLogoHash(rawLogo);
  let imageUrl = '';
  let imageType = 'image/jpeg';

  if (rawLogo.startsWith('https://') || rawLogo.startsWith('http://')) {
    imageUrl = rawLogo;
    if (/\.png(\?|$)/i.test(rawLogo)) imageType = 'image/png';
    else if (/\.webp(\?|$)/i.test(rawLogo)) imageType = 'image/webp';
  } else if (rawLogo.startsWith('data:image/')) {
    const parsed = parseDataImageUri(rawLogo);
    imageType = parsed?.mimeType || 'image/jpeg';
    imageUrl = cleanOrigin ? `${cleanOrigin}/api/og-logo?v=${logoHash}` : `/api/og-logo?v=${logoHash}`;
  } else {
    imageType = 'image/svg+xml';
    imageUrl = cleanOrigin ? `${cleanOrigin}/api/og-logo?v=default` : '/api/og-logo?v=default';
  }

  const faviconUrl = cleanOrigin ? `${cleanOrigin}/api/og-logo?v=${logoHash}` : `/api/og-logo?v=${logoHash}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: restaurantName,
    description,
    url: canonicalUrl || cleanOrigin,
    image: imageUrl,
    ...(phone ? { telephone: phone } : {}),
    ...(address
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: address,
          },
        }
      : {}),
  };

  return {
    restaurantName,
    slogan,
    title,
    description,
    brandColor,
    canonicalUrl,
    imageUrl,
    imageType,
    faviconUrl,
    jsonLd,
  };
}

export function injectMetaTagsIntoHtml(html, seo) {
  if (!html || typeof html !== 'string') return html;

  // Strip existing managed metadata tags so there are never duplicate tags
  let cleaned = html
    .replace(/<title[^>]*>[\s\S]*?<\/title>\s*/gi, '')
    .replace(/<meta\s+[^>]*name=["'](?:description|theme-color|twitter:[^"']+)["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+[^>]*property=["']og:[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<link\s+[^>]*rel=["'](?:canonical|icon|shortcut icon|apple-touch-icon)["'][^>]*>\s*/gi, '')
    .replace(/<script\s+[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, '');

  const safeTitleText = escapeHtmlText(seo.title);
  const safeTitleAttr = escapeHtmlAttr(seo.title);
  const safeSiteName = escapeHtmlAttr(seo.restaurantName);
  const safeDesc = escapeHtmlAttr(seo.description);
  const safeImage = escapeHtmlAttr(seo.imageUrl);
  const safeImageType = escapeHtmlAttr(seo.imageType || 'image/jpeg');
  const safeFavicon = escapeHtmlAttr(seo.faviconUrl);
  const safeUrl = escapeHtmlAttr(seo.canonicalUrl);
  const safeTheme = escapeHtmlAttr(seo.brandColor || '#2563eb');
  const safeJsonLd = JSON.stringify(seo.jsonLd).replace(/<\/script>/gi, '<\\/script>');

  const headTags = [
    `    <title>${safeTitleText}</title>`,
    `    <meta name="description" content="${safeDesc}" />`,
    `    <meta name="theme-color" content="${safeTheme}" />`,
    safeUrl ? `    <link rel="canonical" href="${safeUrl}" />` : '',
    safeFavicon ? `    <link rel="icon" href="${safeFavicon}" />` : '',
    safeFavicon ? `    <link rel="apple-touch-icon" href="${safeFavicon}" />` : '',
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:locale" content="es_VE" />`,
    `    <meta property="og:site_name" content="${safeSiteName}" />`,
    `    <meta property="og:title" content="${safeTitleAttr}" />`,
    `    <meta property="og:description" content="${safeDesc}" />`,
    safeUrl ? `    <meta property="og:url" content="${safeUrl}" />` : '',
    safeImage ? `    <meta property="og:image" content="${safeImage}" />` : '',
    safeImage ? `    <meta property="og:image:secure_url" content="${safeImage}" />` : '',
    safeImage ? `    <meta property="og:image:type" content="${safeImageType}" />` : '',
    safeImage ? `    <meta property="og:image:alt" content="${safeSiteName}" />` : '',
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${safeTitleAttr}" />`,
    `    <meta name="twitter:description" content="${safeDesc}" />`,
    safeImage ? `    <meta name="twitter:image" content="${safeImage}" />` : '',
    safeImage ? `    <meta name="twitter:image:alt" content="${safeSiteName}" />` : '',
    `    <script type="application/ld+json">${safeJsonLd}</script>`,
  ]
    .filter(Boolean)
    .join('\n');

  if (/<meta\s+[^>]*name=["']viewport["'][^>]*>/i.test(cleaned)) {
    return cleaned.replace(/(<meta\s+[^>]*name=["']viewport["'][^>]*>)/i, `$1\n${headTags}`);
  }
  if (/<head[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/(<head[^>]*>)/i, `$1\n${headTags}\n`);
  }
  return cleaned;
}

export function renderFallbackSvgLogo(restaurantName = 'POS', brandColor = '#2563eb') {
  const cleanName = cleanStr(restaurantName) || 'POS';
  const initial = escapeHtmlText(cleanName.charAt(0).toUpperCase());
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(cleanStr(brandColor)) ? cleanStr(brandColor) : '#2563eb';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="${safeColor}"/>
  <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="260" font-weight="800">${initial}</text>
</svg>`;
}
