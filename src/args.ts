import type { ParsedArgv } from './types.js';

export const FLAG_PRESENT = '__domscan_flag_present__';
export const FLAG_NEGATED = '__domscan_flag_negated__';

const SHORT_FLAGS: Record<string, string> = {
  h: 'help',
  v: 'version',
};

export const GLOBAL_FLAG_NAMES = [
  'help',
  'version',
  'base-url',
  'local',
  'prod',
  'api-key',
  'header',
  'raw',
  'compact',
  'debug',
  'output',
  'force',
];

const BOOLEAN_FLAG_NAMES = new Set([
  'help',
  'version',
  'local',
  'prod',
  'raw',
  'compact',
  'debug',
  'force',
]);

export function parseArgv(argv: string[]): ParsedArgv {
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (token === '--') {
      positionals.push(...argv.slice(index + 1));
      break;
    }

    if (token.startsWith('--')) {
      const [rawName, inlineValue] = splitFlagToken(token.slice(2));

      if (rawName.startsWith('no-') && inlineValue === undefined) {
        appendFlag(flags, rawName.slice(3), FLAG_NEGATED);
        continue;
      }

      if (inlineValue !== undefined) {
        appendFlag(flags, rawName, inlineValue);
        continue;
      }

      if (BOOLEAN_FLAG_NAMES.has(rawName)) {
        appendFlag(flags, rawName, FLAG_PRESENT);
        continue;
      }

      const next = argv[index + 1];
      if (next !== undefined && !looksLikeFlag(next)) {
        appendFlag(flags, rawName, next);
        index += 1;
      } else {
        appendFlag(flags, rawName, FLAG_PRESENT);
      }
      continue;
    }

    if (token.startsWith('-') && token !== '-') {
      const shortFlags = token.slice(1).split('');
      for (const shortFlag of shortFlags) {
        appendFlag(flags, SHORT_FLAGS[shortFlag] ?? shortFlag, FLAG_PRESENT);
      }
      continue;
    }

    positionals.push(token);
  }

  return { positionals, flags };
}

export function hasFlag(flags: Map<string, string[]>, ...names: string[]): boolean {
  const value = getLastFlagValue(flags, ...names);
  if (value === undefined) {
    return false;
  }

  return parseBooleanFlagValue(value, `--${names[0]}`);
}

export function isFlagSentinel(value: string): boolean {
  return value === FLAG_PRESENT || value === FLAG_NEGATED;
}

export function getRequiredFlagValue(
  flags: Map<string, string[]>,
  name: string,
  errorMessage: string,
): string | undefined {
  const value = getLastFlagValue(flags, name);
  if (value === undefined) {
    return undefined;
  }

  if (isFlagSentinel(value) || value.trim().length === 0) {
    throw new Error(errorMessage);
  }

  return value;
}

function parseBooleanFlagValue(value: string, label: string): boolean {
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

export function getFlagValues(flags: Map<string, string[]>, ...names: string[]): string[] {
  const values: string[] = [];
  for (const name of names) {
    values.push(...(flags.get(name) ?? []));
  }
  return values;
}

export function getLastFlagValue(flags: Map<string, string[]>, ...names: string[]): string | undefined {
  const values = getFlagValues(flags, ...names);
  return values.length > 0 ? values[values.length - 1] : undefined;
}

function splitFlagToken(token: string): [string, string | undefined] {
  const separator = token.indexOf('=');
  if (separator === -1) {
    return [token, undefined];
  }

  return [token.slice(0, separator), token.slice(separator + 1)];
}

function appendFlag(flags: Map<string, string[]>, name: string, value: string): void {
  const existing = flags.get(name);
  if (existing) {
    existing.push(value);
  } else {
    flags.set(name, [value]);
  }
}

function looksLikeFlag(value: string): boolean {
  if (value === '-') {
    return false;
  }

  if (!value.startsWith('-')) {
    return false;
  }

  return !/^-\d/.test(value);
}
