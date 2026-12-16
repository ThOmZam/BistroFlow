export function stripMesaPrefix(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim().replace(/^mesa\s+/i, '').trim();
}

export function formatTableLabel(
  raw: string | number | null | undefined,
  options?: { uppercase?: boolean; padZero?: boolean }
): string {
  const cleaned = stripMesaPrefix(raw);
  if (!cleaned) return options?.uppercase ? 'MESA' : 'Mesa';
  const displayVal =
    options?.padZero && /^\d+$/.test(cleaned)
      ? cleaned.padStart(2, '0')
      : cleaned;
  return options?.uppercase ? `MESA ${displayVal.toUpperCase()}` : `Mesa ${displayVal}`;
}

const BURGER_FALLBACK =
  'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&q=80&w=600';
const BEVERAGE_FALLBACK =
  'https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&q=80&w=600';
const DESSERT_FALLBACK =
  'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&q=80&w=600';
const SALAD_FALLBACK =
  'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&q=80&w=600';

export function getMenuCategoryFallbackImage(category?: string, name?: string): string {
  const haystack = `${category || ''} ${name || ''}`.toLowerCase();
  if (
    /(bebida|refresco|jugo|soda|agua|cafe|café|cerveza|coctel|cóctel|malta|te|té|batido|merengada|7up|pepsi|coca|drink|beverage)/i.test(
      haystack
    )
  ) {
    return BEVERAGE_FALLBACK;
  }
  if (/(postre|torta|helado|dulce|cake|brownie|dessert|flan)/i.test(haystack)) {
    return DESSERT_FALLBACK;
  }
  if (/(ensalada|salad|bowl|veggie|vegetariano)/i.test(haystack)) {
    return SALAD_FALLBACK;
  }
  return BURGER_FALLBACK;
}

export function resolveMenuItemImage(
  item?: { image?: string | null; category?: string; name?: string } | null
): string {
  const fallback = getMenuCategoryFallbackImage(item?.category, item?.name);
  const rawImage = typeof item?.image === 'string' ? item.image.trim() : '';
  if (!rawImage) return fallback;
  if (/photo-1568901346375-23c9450c58cd/i.test(rawImage) && fallback !== BURGER_FALLBACK) {
    return fallback;
  }
  return rawImage;
}

