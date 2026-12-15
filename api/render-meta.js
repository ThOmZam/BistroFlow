import fs from 'fs';
import path from 'path';
import {
  fetchRestaurantSettings,
  getRequestOrigin,
  buildSeoPayload,
  injectMetaTagsIntoHtml,
} from './_seo-helper.js';

let cachedTemplateHtml = null;

async function loadIndexHtml() {
  if (cachedTemplateHtml) return cachedTemplateHtml;

  const candidatePaths = [
    path.join(process.cwd(), 'dist', 'index.html'),
    path.join(process.cwd(), 'index.html'),
  ];

  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        cachedTemplateHtml = fs.readFileSync(filePath, 'utf8');
        return cachedTemplateHtml;
      }
    } catch {
      // Try next candidate
    }
  }

  // Fallback: fetch static /index.html only from trusted deployment env URL (never untrusted request Host header)
  const trustedBase =
    (process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL) ? process.env.APP_URL.replace(/\/+$/, '') : '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}` : '');

  if (trustedBase) {
    try {
      const res = await fetch(`${trustedBase}/index.html`, {
        headers: { Accept: 'text/html' },
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const html = await res.text();
        if (html && html.includes('<div id="root">')) {
          cachedTemplateHtml = html;
          return html;
        }
      }
    } catch (err) {
      console.warn('[SEO] Fallback index.html fetch failed:', err?.message || err);
    }
  }

  return null;
}

export default async function handler(req, res) {
  try {
    const origin = getRequestOrigin(req);
    const rawUrl = typeof req.url === 'string' ? req.url : '/';
    const pathname = rawUrl.split('?')[0] || '/';
    const bypassCache = req.query?.refresh === '1';

    const [templateHtml, settings] = await Promise.all([
      loadIndexHtml(),
      fetchRestaurantSettings({ bypassCache }),
    ]);

    if (!templateHtml) {
      res.setHeader('Location', '/index.html');
      return res.status(302).end();
    }

    const seo = buildSeoPayload(settings, origin, pathname === '/api/render-meta' ? '/' : pathname);
    const enrichedHtml = injectMetaTagsIntoHtml(templateHtml, seo);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
    return res.status(200).send(enrichedHtml);
  } catch (err) {
    console.error('[SEO] /api/render-meta error:', err);
    res.setHeader('Location', '/index.html');
    return res.status(302).end();
  }
}
