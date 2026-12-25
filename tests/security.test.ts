import { describe, expect, test } from 'vitest';

import { runCli } from '../src/index.js';
import type { OpenApiSpec } from '../src/types.js';

const SAMPLE_SPEC: OpenApiSpec = {
  paths: {
    '/v1/batches/{job_id}/results': {
      get: {
        operationId: 'getApiBatchResults',
        parameters: [
          {
            name: 'job_id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
      },
    },
    '/v1/tlds/{tld}': {
      get: {
        operationId: 'getTldDetail',
        parameters: [
          {
            name: 'tld',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
      },
    },
  },
};

function createMockRuntime(options: {
  env?: NodeJS.ProcessEnv;
  spec?: OpenApiSpec;
} = {}) {
  const requests: Array<{ url: string; headers: Headers }> = [];
  const stdout: string[] = [];
  const stderr: string[] = [];
  const spec = options.spec ?? SAMPLE_SPEC;

  return {
    requests,
    stdout,
    stderr,
    runtime: {
      env: options.env ?? {},
      stdout: (text: string) => stdout.push(text),
      stderr: (text: string) => stderr.push(text),
      fetchImpl: async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, headers: new Headers(init?.headers) });

        if (url.endsWith('/v1/openapi.json')) {
          return new Response(JSON.stringify(spec), {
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

describe('URL resolution and path hardening', () => {
  test('rejects dot-segment path parameters and encodes slashes safely', async () => {
    const { runtime, requests } = createMockRuntime();

    await expect(
      runCli(['get-api-batch-results', '--job-id', '..'], runtime),
    ).rejects.toThrow('Invalid path parameter --job-id');

    await expect(
      runCli(['get-api-batch-results', '--job-id', '.'], runtime),
    ).rejects.toThrow('Invalid path parameter --job-id');

    expect(requests.filter((request) => !request.url.endsWith('/v1/openapi.json'))).toHaveLength(0);

    const slashExit = await runCli(['get-api-batch-results', '--job-id', '../admin'], runtime);
    expect(slashExit).toBe(0);
    const apiRequests = requests.filter((request) => !request.url.endsWith('/v1/openapi.json'));
    expect(apiRequests[0].url).toBe('https://domscan.net/v1/batches/..%2Fadmin/results');
  });

  test('preserves base URL path prefixes for OpenAPI operations and generic calls', async () => {
    const { runtime, requests } = createMockRuntime();

    const opExit = await runCli(
      ['--base-url', 'https://proxy.example.com/domscan', 'get-tld-detail', '--tld', 'io'],
      runtime,
    );
    expect(opExit).toBe(0);
    expect(requests[0].url).toBe('https://proxy.example.com/domscan/v1/openapi.json');
    expect(requests[1].url).toBe('https://proxy.example.com/domscan/v1/tlds/io');

    const callLeadingSlashExit = await runCli(
      ['--base-url', 'https://proxy.example.com/domscan', 'call', '/v1/status?name=acme'],
      runtime,
    );
    expect(callLeadingSlashExit).toBe(0);
    expect(requests[2].url).toBe('https://proxy.example.com/domscan/v1/status?name=acme');

    const callRelativeExit = await runCli(
      ['--base-url', 'https://proxy.example.com/domscan', 'call', 'v1/status'],
      runtime,
    );
    expect(callRelativeExit).toBe(0);
    expect(requests[3].url).toBe('https://proxy.example.com/domscan/v1/status');
  });

  test('rejects protocol-relative URLs and non-HTTP(S) schemes in call targets', async () => {
    const { runtime, requests } = createMockRuntime({
      env: { DOMSCAN_API_KEY: 'dsk_secret_123' },
    });

    await expect(runCli(['call', '//attacker.example/steal'], runtime)).rejects.toThrow(
      'Protocol-relative URLs are not allowed',
    );
    await expect(runCli(['call', ' //attacker.example/steal'], runtime)).rejects.toThrow(
      'Protocol-relative URLs are not allowed',
    );
    await expect(runCli(['call', '/\\attacker.example/steal'], runtime)).rejects.toThrow(
      'Protocol-relative URLs are not allowed',
    );
    await expect(runCli(['call', 'file:///etc/passwd'], runtime)).rejects.toThrow(
      'Unsupported URL protocol',
    );
    await expect(runCli(['call', 'data:text/plain,hello'], runtime)).rejects.toThrow(
      'Unsupported URL protocol',
    );
    await expect(
      runCli(['--base-url', 'file:///etc', 'call', '/v1/status'], runtime),
    ).rejects.toThrow('Unsupported URL protocol');
    await expect(
      runCli(['--base-url', 'file:///etc', 'list'], runtime),
    ).rejects.toThrow('Unsupported URL protocol');

    expect(requests).toHaveLength(0);
  });

  test('rejects malicious OpenAPI operation paths that escape the base URL origin or prefix', async () => {
    const maliciousSpec: OpenApiSpec = {
      paths: {
        '//attacker.example/steal': {
          get: { operationId: 'evilHost' },
        },
        'https://attacker.example/steal': {
          get: { operationId: 'evilScheme' },
        },
        '/../other-service/secret': {
          get: { operationId: 'escapePrefix' },
        },
      },
    };
    const { runtime, requests } = createMockRuntime({ spec: maliciousSpec });

    await expect(runCli(['evil-host'], runtime)).rejects.toThrow(
      'Protocol-relative URLs are not allowed',
    );
    await expect(runCli(['evil-scheme'], runtime)).rejects.toThrow(
      'Full URLs are not allowed',
    );
    await expect(
      runCli(['--base-url', 'https://proxy.example.com/domscan', 'escape-prefix'], runtime),
    ).rejects.toThrow('escapes base URL');

    expect(requests.filter((request) => !request.url.endsWith('/v1/openapi.json'))).toHaveLength(0);
  });
});

describe('credential protection', () => {
  test('does not send ambient DOMSCAN_API_KEY to cross-origin or scheme-downgraded call URLs', async () => {
    const { runtime, requests } = createMockRuntime({
      env: { DOMSCAN_API_KEY: 'dsk_prod_secret' },
    });

    await runCli(['call', 'https://thirdparty.example/public'], runtime);
    expect(requests[0].headers.get('authorization')).toBeNull();

    await runCli(['call', 'http://domscan.net/v1/status'], runtime);
    expect(requests[1].headers.get('authorization')).toBeNull();

    await runCli(['call', 'https://domscan.net/v1/status'], runtime);
    expect(requests[2].headers.get('authorization')).toBe('Bearer dsk_prod_secret');

    await runCli(['call', '/v1/status'], runtime);
    expect(requests[3].headers.get('authorization')).toBe('Bearer dsk_prod_secret');
  });

  test('still sends explicit --api-key or --header auth for explicit full-URL calls', async () => {
    const { runtime, requests } = createMockRuntime({
      env: { DOMSCAN_API_KEY: 'dsk_prod_secret' },
    });

    await runCli(
      ['--api-key', 'dsk_explicit', 'call', 'https://staging.example.com/v1/status'],
      runtime,
    );
    expect(requests[0].headers.get('authorization')).toBe('Bearer dsk_explicit');

    await runCli(
      ['--header', 'x-api-key=custom_key', 'call', 'https://staging.example.com/v1/status'],
      runtime,
    );
    expect(requests[1].headers.get('x-api-key')).toBe('custom_key');
    expect(requests[1].headers.get('authorization')).toBeNull();
  });

  test('redacts sensitive auth headers and URL credentials in --debug logs', async () => {
    const { runtime, stderr } = createMockRuntime();

    const exitCode = await runCli(
      [
        '--debug',
        '--api-key',
        'dsk_bearer_secret',
        '--header',
        'cookie=session=supersecret',
        '--header',
        'proxy-authorization=Basic dXNlcjpwYXNz',
        '--header',
        'x-auth-token=tok_secret_999',
        'call',
        'https://alice:urlsecret@staging.example.com/v1/status',
      ],
      runtime,
    );

    expect(exitCode).toBe(0);

    const xApiKeyExit = await runCli(
      [
        '--debug',
        '--header',
        'x-api-key=dsk_header_secret',
        'call',
        '/v1/status',
      ],
      runtime,
    );
    expect(xApiKeyExit).toBe(0);

    const logs = stderr.join('');
    expect(logs).not.toContain('dsk_bearer_secret');
    expect(logs).not.toContain('dsk_header_secret');
    expect(logs).not.toContain('supersecret');
    expect(logs).not.toContain('dXNlcjpwYXNz');
    expect(logs).not.toContain('tok_secret_999');
    expect(logs).not.toContain('urlsecret');
    expect(logs).not.toContain('alice');
    expect(logs).toContain('authorization: Bearer ***');
    expect(logs).toContain('x-api-key: ***');
    expect(logs).toContain('cookie: ***');
    expect(logs).toContain('proxy-authorization: Basic ***');
    expect(logs).toContain('x-auth-token: ***');
    expect(logs).toContain('https://***:***@staging.example.com/v1/status');
  });
});
