const CARACAS_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Caracas',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

function formatPartsCaracas(date: Date): string {
  const parts = CARACAS_DATE_FORMATTER.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (year && month && day) {
    return `${year}-${month}-${day}`;
  }
  return CARACAS_DATE_FORMATTER.format(date);
}

/**
 * Returns YYYY-MM-DD in Venezuela local time (America/Caracas, UTC-4).
 * Preserves pure calendar date strings ('YYYY-MM-DD') without timezone shift.
 */
export function getCaracasIsoDate(
  input?: Date | string | number | { toDate?: () => Date; seconds?: number } | null
): string {
  if (input === undefined || input === null || input === '') {
    return formatPartsCaracas(new Date());
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return formatPartsCaracas(parsed);
    }
    return formatPartsCaracas(new Date());
  }

  if (input instanceof Date) {
    if (!Number.isNaN(input.getTime())) {
      return formatPartsCaracas(input);
    }
    return formatPartsCaracas(new Date());
  }

  if (typeof input === 'number') {
    const parsed = new Date(input);
    if (!Number.isNaN(parsed.getTime())) {
      return formatPartsCaracas(parsed);
    }
    return formatPartsCaracas(new Date());
  }

  if (typeof input === 'object') {
    if (typeof input.toDate === 'function') {
      const d = input.toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) {
        return formatPartsCaracas(d);
      }
    }
    if (typeof input.seconds === 'number') {
      const d = new Date(input.seconds * 1000);
      if (!Number.isNaN(d.getTime())) {
        return formatPartsCaracas(d);
      }
    }
  }

  const fallback = new Date(input as any);
  if (!Number.isNaN(fallback.getTime())) {
    return formatPartsCaracas(fallback);
  }
  return formatPartsCaracas(new Date());
}
