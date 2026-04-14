export function toKebabCase(value) {
    return value
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replace(/[_\s]+/g, '-')
        .replace(/-+/g, '-')
        .toLowerCase();
}
export function normalizeLookupToken(value) {
    return toKebabCase(value).replace(/[^a-z0-9]/g, '');
}
export function padRight(value, width) {
    if (value.length >= width) {
        return value;
    }
    return value + ' '.repeat(width - value.length);
}
export function ensureTrailingSlash(value) {
    return value.endsWith('/') ? value : `${value}/`;
}
export function truncate(value, max) {
    if (value.length <= max) {
        return value;
    }
    if (max <= 1) {
        return value.slice(0, max);
    }
    return `${value.slice(0, max - 1)}…`;
}
//# sourceMappingURL=strings.js.map