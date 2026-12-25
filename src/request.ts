import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { FLAG_NEGATED, FLAG_PRESENT, GLOBAL_FLAG_NAMES, getFlagValues, getRequiredFlagValue } from './args.js';
import { ensureTrailingSlash, normalizeLookupToken } from './strings.js';
import type { CliRuntime, GlobalOptions, JsonSchema, OpenApiParameter, OperationDescriptor } from './types.js';

interface PreparedRequest {
  url: string;
  init: RequestInit;
}

export function buildOperationRequest(
  operation: OperationDescriptor,
  flags: Map<string, string[]>,
  options: GlobalOptions,
  runtime: Required<Pick<CliRuntime, 'cwd'>>,
): PreparedRequest {
  const usedFlags = new Set<string>();
  let path = operation.path;

  for (const parameter of operation.parameters.filter((item) => item.in === 'path')) {
    const value = getFieldValue(parameter.name, flags, usedFlags, parameter.schema, runtime.cwd());
    if (value === undefined || value === null || value === '') {
      throw new Error(`Missing required path parameter --${toFlagName(parameter.name)}`);
    }

    const stringValue = String(value);
    if (stringValue === '.' || stringValue === '..') {
      throw new Error(`Invalid path parameter --${toFlagName(parameter.name)}: "." and ".." are not allowed`);
    }

    const encoded = encodeURIComponent(stringValue);
    path = path.replaceAll(`{${parameter.name}}`, () => encoded);
  }

  const base = parseBaseUrl(options.baseUrl);
  const url = resolveRelativeUrl(path, base, `operation ${operation.command}`);
  for (const parameter of operation.parameters.filter((item) => item.in === 'query')) {
    const value = getFieldValue(parameter.name, flags, usedFlags, parameter.schema, runtime.cwd());
    if (value === undefined) {
      if (parameter.required) {
        throw new Error(`Missing required query parameter --${toFlagName(parameter.name)}`);
      }
      continue;
    }

    url.searchParams.set(parameter.name, serializeQueryValue(value));
  }

  const requestInit: RequestInit = {
    method: operation.method,
    headers: new Headers(options.headers),
  };

  const bodyOverride = getRequiredFlagValue(flags, 'body', '--body expects a JSON payload');
  const bodyFile = getRequiredFlagValue(flags, 'body-file', '--body-file expects a file path');
  if (bodyOverride && bodyFile) {
    throw new Error('Use either --body or --body-file, not both');
  }

  const bodyProperties = operation.requestBodySchema?.properties ?? {};
  const requiredBodyFields = new Set(operation.requestBodySchema?.required ?? []);

  if (bodyOverride || bodyFile) {
    const raw = readBodyOverride(bodyOverride ?? `@${bodyFile}`, runtime.cwd());
    const parsed = parseJson(raw, '--body');
    requestInit.body = JSON.stringify(parsed);
    (requestInit.headers as Headers).set('content-type', 'application/json');
  } else if (Object.keys(bodyProperties).length > 0) {
    const body: Record<string, unknown> = {};

    for (const [name, schema] of Object.entries(bodyProperties)) {
      const value = getFieldValue(name, flags, usedFlags, schema, runtime.cwd());
      if (value !== undefined) {
        body[name] = value;
      }
    }

    for (const requiredField of requiredBodyFields) {
      if (!(requiredField in body)) {
        throw new Error(`Missing required JSON body field --${toFlagName(requiredField)}`);
      }
    }

    if (Object.keys(body).length > 0 || operation.requestBodyRequired) {
      requestInit.body = JSON.stringify(body);
      (requestInit.headers as Headers).set('content-type', 'application/json');
    }
  }

  assertNoUnknownFlags(flags, usedFlags, ['body', 'body-file']);

  return {
    url: url.toString(),
    init: requestInit,
  };
}

export function buildGenericRequest(
  pathOrUrl: string,
  flags: Map<string, string[]>,
  options: GlobalOptions,
  runtime: Required<Pick<CliRuntime, 'cwd'>>,
): PreparedRequest {
  const usedFlags = new Set<string>();
  const trimmedTarget = pathOrUrl.trim();
  if (!trimmedTarget) {
    throw new Error('call expects a path or full URL');
  }

  const base = parseBaseUrl(options.baseUrl);
  let url: URL;

  if (looksLikeUrl(trimmedTarget)) {
    url = new URL(trimmedTarget);
    assertHttpProtocol(url, pathOrUrl);
  } else if (hasUrlScheme(trimmedTarget)) {
    const candidate = new URL(trimmedTarget);
    assertHttpProtocol(candidate, pathOrUrl);
    url = candidate;
  } else {
    url = resolveRelativeUrl(trimmedTarget, base, 'call target');
  }

  const queryPairs = getFlagValues(flags, 'query');
  for (const pair of queryPairs) {
    usedFlags.add('query');
    const [name, value] = parsePair(pair, '--query');
    url.searchParams.set(name, value);
  }

  const bodyOverride = getRequiredFlagValue(flags, 'body', '--body expects a JSON payload');
  const bodyFile = getRequiredFlagValue(flags, 'body-file', '--body-file expects a file path');
  const dataPairs = getFlagValues(flags, 'data');

  if (bodyOverride && bodyFile) {
    throw new Error('Use either --body or --body-file, not both');
  }

  if ((bodyOverride || bodyFile) && dataPairs.length > 0) {
    throw new Error('Use either --body/--body-file or --data, not both');
  }

  const methodFlag = getRequiredFlagValue(flags, 'method', '--method expects an HTTP method');
  if (methodFlag) {
    usedFlags.add('method');
  }

  let method = methodFlag?.trim().toUpperCase();
  if (!method) {
    method = bodyOverride || bodyFile || dataPairs.length > 0 ? 'POST' : 'GET';
  }

  const headers = new Headers(options.headers);
  if (options.ambientAuth && url.origin !== base.origin) {
    headers.delete('authorization');
  }

  const requestInit: RequestInit = {
    method,
    headers,
  };

  if (bodyOverride || bodyFile) {
    const raw = readBodyOverride(bodyOverride ?? `@${bodyFile}`, runtime.cwd());
    requestInit.body = JSON.stringify(parseJson(raw, '--body'));
    (requestInit.headers as Headers).set('content-type', 'application/json');
  } else if (dataPairs.length > 0) {
    usedFlags.add('data');
    const body: Record<string, unknown> = {};
    for (const pair of dataPairs) {
      const [name, rawValue] = parsePair(pair, '--data');
      body[name] = parseLooseValue(rawValue, runtime.cwd());
    }
    requestInit.body = JSON.stringify(body);
    (requestInit.headers as Headers).set('content-type', 'application/json');
  }

  assertNoUnknownFlags(flags, usedFlags, ['query', 'method', 'body', 'body-file', 'data']);

  return {
    url: url.toString(),
    init: requestInit,
  };
}

export function hasAuthHeader(headers: Headers): boolean {
  return headers.has('authorization') || headers.has('x-api-key');
}

function getFieldValue(
  name: string,
  flags: Map<string, string[]>,
  usedFlags: Set<string>,
  schema: JsonSchema | undefined,
  cwd: string,
): unknown {
  const matches = collectMatchingFlags(name, flags, usedFlags);
  if (matches.length === 0) {
    return undefined;
  }

  return coerceValue(matches, schema, `--${toFlagName(name)}`, cwd);
}

function collectMatchingFlags(
  name: string,
  flags: Map<string, string[]>,
  usedFlags: Set<string>,
): string[] {
  const normalized = normalizeLookupToken(name);
  const values: string[] = [];

  for (const [flagName, flagValues] of flags.entries()) {
    if (normalizeLookupToken(flagName) === normalized) {
      usedFlags.add(flagName);
      values.push(...flagValues);
    }
  }

  return values;
}

function coerceValue(values: string[], schema: JsonSchema | undefined, label: string, cwd: string): unknown {
  const targetType = schema?.type ?? (schema?.properties ? 'object' : 'string');

  if (targetType === 'array') {
    const items = schema?.items;
    return values.flatMap((value) => expandArrayValue(value, items, label, cwd));
  }

  if (targetType === 'object') {
    if (values.length !== 1) {
      throw new Error(`${label} expects a single JSON object value`);
    }

    const raw = readMaybeFile(values[0], cwd);
    const parsed = parseJson(raw, label);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`${label} must be a JSON object`);
    }
    return parsed;
  }

  const value = values[values.length - 1];
  return coerceScalar(value, targetType, schema, label);
}

function expandArrayValue(
  value: string,
  items: JsonSchema | undefined,
  label: string,
  cwd: string,
): unknown[] {
  if (value === FLAG_PRESENT || value === FLAG_NEGATED) {
    throw new Error(`${label} expects one or more values`);
  }

  const raw = readMaybeFile(value, cwd);
  const trimmed = raw.trim();

  if (trimmed.startsWith('[')) {
    const parsed = parseJson(raw, label);
    if (!Array.isArray(parsed)) {
      throw new Error(`${label} must be a JSON array`);
    }
    return parsed.map((entry) => coerceParsedValue(entry, items, label));
  }

  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => coerceScalar(entry, items?.type ?? 'string', items, label));
}

function coerceParsedValue(value: unknown, schema: JsonSchema | undefined, label: string): unknown {
  if (schema?.type === 'integer') {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new Error(`${label} array entries must be integers`);
    }
    return value;
  }

  if (schema?.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`${label} array entries must be numbers`);
    }
    return value;
  }

  if (schema?.type === 'boolean') {
    if (typeof value !== 'boolean') {
      throw new Error(`${label} array entries must be booleans`);
    }
    return value;
  }

  if (schema?.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`${label} array entries must be objects`);
    }
    return value;
  }

  return String(value);
}

function coerceScalar(
  value: string,
  targetType: string,
  schema: JsonSchema | undefined,
  label: string,
): string | number | boolean {
  if ((value === FLAG_PRESENT || value === FLAG_NEGATED) && targetType !== 'boolean') {
    throw new Error(`${label} expects a value`);
  }

  switch (targetType) {
    case 'boolean': {
      const parsed = parseBooleanValue(value, label);
      validateEnum(parsed, schema, label);
      return parsed;
    }
    case 'integer': {
      const trimmed = value.trim();
      if (!/^[+-]?\d+$/.test(trimmed)) {
        throw new Error(`${label} must be an integer`);
      }
      const parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed)) {
        throw new Error(`${label} must be an integer`);
      }
      validateEnum(parsed, schema, label);
      return parsed;
    }
    case 'number': {
      const trimmed = value.trim();
      if (trimmed.length === 0) {
        throw new Error(`${label} must be a number`);
      }
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) {
        throw new Error(`${label} must be a number`);
      }
      validateEnum(parsed, schema, label);
      return parsed;
    }
    default: {
      validateEnum(value, schema, label);
      return value;
    }
  }
}

function parseBooleanValue(value: string, label: string): boolean {
  if (value === FLAG_PRESENT) {
    return true;
  }

  if (value === FLAG_NEGATED) {
    return false;
  }

  const normalized = value.toLowerCase();
  if (['true', '1', 'yes', 'y', 'on'].includes(normalized)) {
    return true;
  }
  if (['false', '0', 'no', 'n', 'off'].includes(normalized)) {
    return false;
  }

  throw new Error(`${label} must be a boolean`);
}

function validateEnum(value: string | number | boolean, schema: JsonSchema | undefined, label: string): void {
  if (!schema?.enum?.length) {
    return;
  }

  if (!schema.enum.includes(String(value))) {
    throw new Error(`${label} must be one of: ${schema.enum.join(', ')}`);
  }
}

function parseLooseValue(value: string, cwd: string): unknown {
  const raw = readMaybeFile(value, cwd).trim();
  if (raw.startsWith('{') || raw.startsWith('[')) {
    return parseJson(raw, '--data');
  }
  if (raw === 'true') {
    return true;
  }
  if (raw === 'false') {
    return false;
  }
  if (/^-?\d+$/.test(raw)) {
    return Number.parseInt(raw, 10);
  }
  if (/^-?\d+\.\d+$/.test(raw)) {
    return Number(raw);
  }
  return raw;
}

function parseJson(raw: string, label: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown JSON parse error';
    throw new Error(`${label} must contain valid JSON: ${message}`);
  }
}

function readBodyOverride(rawValue: string, cwd: string): string {
  return readMaybeFile(rawValue, cwd);
}

function readMaybeFile(rawValue: string, cwd: string): string {
  if (!rawValue.startsWith('@')) {
    return rawValue;
  }

  const filePath = resolve(cwd, rawValue.slice(1));
  return readFileSync(filePath, 'utf8');
}

function serializeQueryValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value.join(',');
  }
  return String(value);
}

function parsePair(raw: string, flagName: string): [string, string] {
  const separator = raw.indexOf('=');
  if (separator === -1) {
    throw new Error(`${flagName} expects name=value`);
  }

  const name = raw.slice(0, separator).trim();
  const value = raw.slice(separator + 1);

  if (!name) {
    throw new Error(`${flagName} expects a non-empty name`);
  }

  return [name, value];
}

function assertNoUnknownFlags(
  flags: Map<string, string[]>,
  usedFlags: Set<string>,
  commandSpecificFlags: string[],
): void {
  const allowed = new Set([...GLOBAL_FLAG_NAMES, ...commandSpecificFlags]);
  const unknown = [...flags.keys()].filter((flag) => !usedFlags.has(flag) && !allowed.has(flag));

  if (unknown.length > 0) {
    throw new Error(`Unknown option(s): ${unknown.map((flag) => `--${flag}`).join(', ')}`);
  }
}

function toFlagName(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/_/g, '-')
    .toLowerCase();
}

function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function hasUrlScheme(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(value);
}

function parseBaseUrl(baseUrl: string): URL {
  const url = new URL(baseUrl);
  assertHttpProtocol(url, baseUrl);
  url.pathname = ensureTrailingSlash(url.pathname);
  url.search = '';
  url.hash = '';
  return url;
}

function assertHttpProtocol(url: URL, rawInput: string): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(
      `Unsupported URL protocol "${url.protocol}" in "${rawInput}". Only http: and https: are supported.`,
    );
  }
}

function resolveRelativeUrl(path: string, base: URL, label: string): URL {
  const trimmed = path.trim();

  if (/^[/\\]{2}/.test(trimmed)) {
    throw new Error(`Protocol-relative URLs are not allowed in ${label}: "${path}"`);
  }

  if (hasUrlScheme(trimmed)) {
    throw new Error(`Full URLs are not allowed in ${label}: "${path}"`);
  }

  const relativePath = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
  const resolved = new URL(relativePath, base);
  assertHttpProtocol(resolved, path);

  if (resolved.origin !== base.origin || !resolved.pathname.startsWith(base.pathname)) {
    throw new Error(`Resolved path "${path}" escapes base URL "${base.toString()}"`);
  }

  return resolved;
}
