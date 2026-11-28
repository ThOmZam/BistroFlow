export interface SEOConfig {
  title: string;
  description: string;
  siteName?: string;
  image?: string;
  imageAlt?: string;
  url?: string;
  type?: string;
  favicon?: string;
  themeColor?: string;
  jsonLd?: object;
}

export interface SEOMetadataParams {
  title?: string;
  description?: string;
  image?: string;
  url?: string;
  type?: string;
  favicon?: string;
  restaurantName?: string;
  slogan?: string;
  logoUrl?: string;
  restaurantAddress?: string;
  restaurantPhone?: string;
  brandColor?: string;
  price?: number;
  currency?: string;
  category?: string;
}

function quickHash(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Dynamically updates document head metadata (title, description, OpenGraph, Twitter cards,
 * canonical URL, theme-color, favicon, and Schema.org JSON-LD).
 */
export function updateMetaTags(config: SEOConfig) {
  if (typeof document === 'undefined') return;

  // 1. Document Title
  if (config.title) {
    document.title = config.title;
  }

  const setMeta = (attrName: 'name' | 'property', attrValue: string, contentValue?: string) => {
    if (!contentValue) return;
    let element = document.querySelector(`meta[${attrName}="${attrValue}"]`);
    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(attrName, attrValue);
      document.head.appendChild(element);
    }
    element.setAttribute('content', contentValue);
  };

  const setLink = (relValue: string, hrefValue?: string) => {
    if (!hrefValue) return;
    let element = document.querySelector(`link[rel="${relValue}"]`);
    if (!element) {
      element = document.createElement('link');
      element.setAttribute('rel', relValue);
      document.head.appendChild(element);
    }
    element.setAttribute('href', hrefValue);
  };

  // 2. Standard Meta & Theme
  setMeta('name', 'description', config.description);
  if (config.themeColor) {
    setMeta('name', 'theme-color', config.themeColor);
  }

  // 3. Canonical & OpenGraph Tags
  const currentUrl =
    config.url ||
    (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '');

  if (currentUrl) {
    setLink('canonical', currentUrl);
    setMeta('property', 'og:url', currentUrl);
  }

  setMeta('property', 'og:type', config.type || 'website');
  setMeta('property', 'og:locale', 'es_VE');
  if (config.siteName) {
    setMeta('property', 'og:site_name', config.siteName);
  }
  setMeta('property', 'og:title', config.title);
  setMeta('property', 'og:description', config.description);

  if (config.image) {
    setMeta('property', 'og:image', config.image);
    setMeta('property', 'og:image:secure_url', config.image);
    setMeta('property', 'og:image:alt', config.imageAlt || config.siteName || config.title);
    setMeta('name', 'twitter:image', config.image);
    setMeta('name', 'twitter:image:alt', config.imageAlt || config.siteName || config.title);
  }

  // 4. Twitter / X Cards
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', config.title);
  setMeta('name', 'twitter:description', config.description);

  // 5. Favicon / App Icon
  if (config.favicon) {
    setLink('icon', config.favicon);
    setLink('apple-touch-icon', config.favicon);
  }

  // 6. Schema.org JSON-LD Structured Data
  if (config.jsonLd) {
    let script = document.querySelector('script[type="application/ld+json"]');
    if (!script) {
      script = document.createElement('script');
      script.setAttribute('type', 'application/ld+json');
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(config.jsonLd);
  }
}

/**
 * High-level SEO updater for restaurant and menu item metadata.
 * Converts uploaded data-URI logos to the /api/og-logo HTTPS endpoint for OG/Twitter tags.
 */
export function updateSEOMetadata(params: SEOMetadataParams) {
  const restName = (params.restaurantName || '').trim() || "Q' Sandwich";
  const slogan = (params.slogan || '').trim() || 'Menú Digital & Pedidos en Línea';
  const address = (params.restaurantAddress || '').trim();
  const phone = (params.restaurantPhone || '').trim();

  const defaultTitle = !slogan.toLowerCase().includes(restName.toLowerCase())
    ? `${restName} – ${slogan}`
    : restName;

  const descParts = [/[.!?]$/.test(slogan) ? slogan : `${slogan}.`];
  if (address) descParts.push(`Encuéntranos en ${address}.`);
  descParts.push(`Explora el menú digital de ${restName} y realiza tu pedido en línea de forma rápida y sencilla.`);
  const rawDesc = descParts.join(' ').replace(/\s+/g, ' ').trim();
  const defaultDesc = rawDesc.length > 165 ? `${rawDesc.slice(0, 162).trimEnd()}...` : rawDesc;

  const title = params.title
    ? params.title.includes(restName)
      ? params.title
      : `${params.title} | ${restName}`
    : defaultTitle;
  const description = params.description || defaultDesc;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const rawImage = (params.image || params.logoUrl || '').trim();
  let ogImage = '';
  if (rawImage.startsWith('http://') || rawImage.startsWith('https://')) {
    ogImage = rawImage;
  } else if (rawImage.startsWith('data:image/')) {
    const hash = quickHash(rawImage);
    ogImage = origin ? `${origin}/api/og-logo?v=${hash}` : `/api/og-logo?v=${hash}`;
  } else if (origin) {
    ogImage = `${origin}/api/og-logo?v=default`;
  }

  const favicon = params.logoUrl || params.favicon || (origin ? `${origin}/api/og-logo` : '/api/og-logo');
  const canonicalUrl =
    params.url ||
    (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '');

  const jsonLd =
    params.price !== undefined
      ? {
          '@context': 'https://schema.org',
          '@type': 'MenuItem',
          name: params.title || 'Plato del Menú',
          description,
          image: ogImage || undefined,
          offers: {
            '@type': 'Offer',
            price: params.price,
            priceCurrency: params.currency || 'USD',
            availability: 'https://schema.org/InStock',
          },
        }
      : {
          '@context': 'https://schema.org',
          '@type': 'Restaurant',
          name: restName,
          description,
          image: ogImage || undefined,
          url: canonicalUrl || origin,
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

  updateMetaTags({
    title,
    description,
    siteName: restName,
    image: ogImage,
    imageAlt: restName,
    url: canonicalUrl,
    type: params.price !== undefined ? 'product' : 'website',
    favicon,
    themeColor: params.brandColor || '#2563eb',
    jsonLd,
  });
}
