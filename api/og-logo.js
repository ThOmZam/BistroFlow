import {
  fetchRestaurantSettings,
  parseDataImageUri,
  renderFallbackSvgLogo,
} from './_seo-helper.js';

export default async function handler(req, res) {
  try {
    const bypassCache = req.query?.refresh === '1';
    const settings = await fetchRestaurantSettings({ bypassCache });
    const rawLogo = typeof settings.logoUrl === 'string' ? settings.logoUrl.trim() : '';

    // 1. Uploaded Base64 Data URI -> decode and serve as real image binary for WhatsApp/Twitter/OG crawlers
    if (rawLogo.startsWith('data:image/')) {
      const parsed = parseDataImageUri(rawLogo);
      if (parsed && parsed.buffer.length > 0) {
        res.setHeader('Content-Type', parsed.mimeType);
        res.setHeader('Content-Length', String(parsed.buffer.length));
        res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=600');
        return res.status(200).send(parsed.buffer);
      }
    }

    // 2. External HTTP(S) Logo URL -> proxy bytes (or redirect) so social bots always get the image cleanly
    if (rawLogo.startsWith('https://') || rawLogo.startsWith('http://')) {
      try {
        const imgRes = await fetch(rawLogo, { signal: AbortSignal.timeout(3000) });
        if (imgRes.ok) {
          const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
          const arrayBuffer = await imgRes.arrayBuffer();
          const buf = Buffer.from(arrayBuffer);
          res.setHeader('Content-Type', contentType);
          res.setHeader('Content-Length', String(buf.length));
          res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=600');
          return res.status(200).send(buf);
        }
      } catch {
        res.setHeader('Location', rawLogo);
        return res.status(302).end();
      }
    }

    // 3. Fallback branded SVG emblem using restaurant initial & brandColor
    const svg = renderFallbackSvgLogo(settings.restaurantName, settings.brandColor);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120');
    return res.status(200).send(svg);
  } catch (err) {
    console.error('[SEO] /api/og-logo error:', err);
    const svg = renderFallbackSvgLogo('POS', '#2563eb');
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    return res.status(200).send(svg);
  }
}
