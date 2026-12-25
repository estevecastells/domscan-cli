import { mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { runCli } from '../src/index.js';
import type { OpenApiSpec } from '../src/types.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  const { rm } = await import('node:fs/promises');
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

async function makeTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'domscan-cli-args-'));
  temporaryDirectories.push(directory);
  return directory;
}

const SAMPLE_SPEC: OpenApiSpec = {
  paths: {
    '/v1/search': {
      post: {
        operationId: 'searchDomains',
        parameters: [
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer' },
          },
          {
            name: 'minScore',
            in: 'query',
            schema: { type: 'number' },
          },
        ],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  ports: {
                    type: 'array',
                    items: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

function createRuntime(directory?: string) {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const stdout: string[] = [];
  const stderr: string[] = [];

  return {
    requests,
    stdout,
    stderr,
    runtime: {
      env: {},
      cwd: directory ? () => directory : undefined,
      stdout: (text: string) => stdout.push(text),
      stderr: (text: string) => stderr.push(text),
      fetchImpl: async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });

        if (url.endsWith('/v1/openapi.json')) {
          return new Response(JSON.stringify(SAMPLE_SPEC), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }

        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    },
  };
}

describe('boolean flag negation and parsing', () => {
  test('does not overwrite existing files when --no-force or --force=false is passed', async () => {
    const directory = await makeTemporaryDirectory();
    const destination = path.join(directory, 'results.csv');
    await writeFile(destination, 'preserve me');
    const { runtime, requests } = createRuntime(directory);

    await expect(
      runCli(['call', '/v1/status', '--output', 'results.csv', '--no-force'], runtime),
    ).rejects.toThrow('Pass --force to replace it');

    await expect(
      runCli(['call', '/v1/status', '--output', 'results.csv', '--force=false'], runtime),
    ).rejects.toThrow('Pass --force to replace it');

    await expect(
      runCli(['call', '/v1/status', '--output', 'results.csv', '--force', '--no-force'], runtime),
    ).rejects.toThrow('Pass --force to replace it');

    expect(await readFile(destination, 'utf8')).toBe('preserve me');
    expect(requests).toHaveLength(0);
  });

  test('honors negated and inline-false global boolean flags', async () => {
    const { runtime, requests, stdout, stderr } = createRuntime();

    const exitCode = await runCli(
      [
        '--no-version',
        '--no-help',
        '--no-debug',
        '--raw=false',
        '--compact=false',
        '--local',
        '--no-local',
        'call',
        '/v1/status',
      ],
      runtime,
    );

    expect(exitCode).toBe(0);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://domscan.net/v1/status');
    expect(stderr.join('')).toBe('');
    expect(stdout.join('')).toBe('{\n  "ok": true\n}\n');
  });

  test('rejects invalid inline boolean flag values', async () => {
    const directory = await makeTemporaryDirectory();
    const { runtime } = createRuntime(directory);

    await expect(
      runCli(['call', '/v1/status', '--output', 'out.json', '--force=maybe'], runtime),
    ).rejects.toThrow('--force must be a boolean');
  });
});

describe('missing and empty flag value validation', () => {
  test('rejects missing or empty values for global and command flags instead of leaking sentinels', async () => {
    const directory = await makeTemporaryDirectory();
    const { runtime, requests } = createRuntime(directory);

    await expect(runCli(['call', '/v1/status', '--api-key'], runtime)).rejects.toThrow(
      '--api-key expects a value',
    );
    await expect(runCli(['call', '/v1/status', '--api-key='], runtime)).rejects.toThrow(
      '--api-key expects a value',
    );
    await expect(runCli(['call', '/v1/status', '--base-url'], runtime)).rejects.toThrow(
      '--base-url expects a URL',
    );
    await expect(runCli(['call', '/v1/status', '--base-url='], runtime)).rejects.toThrow(
      '--base-url expects a URL',
    );
    await expect(runCli(['call', '/v1/status', '--output='], runtime)).rejects.toThrow(
      '--output expects a file path',
    );
    await expect(runCli(['call', '/v1/status', '--method'], runtime)).rejects.toThrow(
      '--method expects an HTTP method',
    );
    await expect(runCli(['call', '/v1/status', '--body'], runtime)).rejects.toThrow(
      '--body expects a JSON payload',
    );
    await expect(runCli(['call', '/v1/status', '--body-file'], runtime)).rejects.toThrow(
      '--body-file expects a file path',
    );
    await expect(runCli(['list', '--search'], runtime)).rejects.toThrow(
      '--search expects a search term',
    );

    expect(requests).toHaveLength(0);
  });

  test('rejects combining --body and --body-file in generic call requests', async () => {
    const directory = await makeTemporaryDirectory();
    const payloadFile = path.join(directory, 'payload.json');
    await writeFile(payloadFile, '{"a":1}');
    const { runtime, requests } = createRuntime(directory);

    await expect(
      runCli(['call', '/v1/status', '--body', '{"a":2}', '--body-file', 'payload.json'], runtime),
    ).rejects.toThrow('Use either --body or --body-file, not both');
    expect(requests).toHaveLength(0);
  });

  test('rejects dangling symlink output paths before sending a request', async () => {
    const directory = await makeTemporaryDirectory();
    const danglingLink = path.join(directory, 'results.csv');
    await symlink(path.join(directory, 'missing-target.csv'), danglingLink);
    const { runtime, requests } = createRuntime(directory);

    await expect(
      runCli(['call', '/v1/status', '--output', 'results.csv'], runtime),
    ).rejects.toThrow('Pass --force to replace it');
    expect(requests).toHaveLength(0);
  });
});

describe('strict numeric parameter validation', () => {
  test('rejects non-integer and non-finite numeric values instead of silently coercing them', async () => {
    const { runtime, requests } = createRuntime();

    await expect(runCli(['search-domains', '--limit', '1.5'], runtime)).rejects.toThrow(
      '--limit must be an integer',
    );
    await expect(runCli(['search-domains', '--limit', '10abc'], runtime)).rejects.toThrow(
      '--limit must be an integer',
    );
    await expect(runCli(['search-domains', '--min-score', ''], runtime)).rejects.toThrow(
      '--min-score must be a number',
    );
    await expect(runCli(['search-domains', '--min-score', 'Infinity'], runtime)).rejects.toThrow(
      '--min-score must be a number',
    );
    await expect(
      runCli(['search-domains', '--ports', '[80, 443.5]'], runtime),
    ).rejects.toThrow('--ports array entries must be integers');

    expect(requests.filter((request) => !request.url.endsWith('/v1/openapi.json'))).toHaveLength(0);

    const validExit = await runCli(
      ['search-domains', '--limit', '25', '--min-score', '0.75', '--ports', '[80, 443]'],
      runtime,
    );
    expect(validExit).toBe(0);
    const apiRequests = requests.filter((request) => !request.url.endsWith('/v1/openapi.json'));
    expect(apiRequests[0].url).toBe('https://domscan.net/v1/search?limit=25&minScore=0.75');
    expect(apiRequests[0].init?.body).toBe('{"ports":[80,443]}');
  });
});
