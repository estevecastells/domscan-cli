export function toKebabCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase();
}

export function normalizeLookupToken(value: string): string {
  return toKebabCase(value).replace(/[^a-z0-9]/g, '');
}

export function padRight(value: string, width: number): string {
  if (value.length >= width) {
    return value;
  }
  return value + ' '.repeat(width - value.length);
}

export function ensureTrailingSlash(value: string): string {
  return value.endsWith('/') ? value : `${value}/`;
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) {
    return value;
  }

  if (max <= 1) {
    return value.slice(0, max);
  }

  return `${value.slice(0, max - 1)}…`;
}
