import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { runCli } from '../src/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  const { rm } = await import('node:fs/promises');
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  );
});

async function makeTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'domscan-cli-output-'));
  temporaryDirectories.push(directory);
  return directory;
}

function createRuntime(directory: string, responseBody = 'domain,rank\nexample.com,1\n') {
  const stdout: string[] = [];
  const requestedUrls: string[] = [];

  return {
    stdout,
    requestedUrls,
    runtime: {
      cwd: () => directory,
      stdout: (text: string) => stdout.push(text),
      fetchImpl: async (input: string | URL | Request) => {
        requestedUrls.push(String(input));
        return new Response(responseBody, {
          status: 200,
          headers: { 'content-type': 'text/csv' },
        });
      },
    },
  };
}

describe('file output', () => {
  test('saves a successful response without forwarding output flags to the API', async () => {
    const directory = await makeTemporaryDirectory();
    const { runtime, stdout, requestedUrls } = createRuntime(directory);

    const exitCode = await runCli(
      [
        'call',
        '/v1/batches/job_123/results',
        '--query',
        'format=csv',
        '--output',
        'results.csv',
      ],
      runtime
    );

    expect(exitCode).toBe(0);
    expect(await readFile(path.join(directory, 'results.csv'), 'utf8')).toBe(
      'domain,rank\nexample.com,1\n'
    );
    expect(requestedUrls[0]).toContain('format=csv');
    expect(requestedUrls[0]).not.toContain('output=');
    expect(stdout.join('')).toContain('Saved 26 bytes');
  });

  test('refuses to replace an existing file unless force is set', async () => {
    const directory = await makeTemporaryDirectory();
    const destination = path.join(directory, 'results.csv');
    await writeFile(destination, 'keep me');
    const { runtime, requestedUrls } = createRuntime(directory);

    await expect(
      runCli(['call', '/v1/status', '--output', 'results.csv'], runtime)
    ).rejects.toThrow('Pass --force to replace it');
    expect(await readFile(destination, 'utf8')).toBe('keep me');
    expect(requestedUrls).toHaveLength(0);
  });

  test('replaces an existing output file when force is set', async () => {
    const directory = await makeTemporaryDirectory();
    const destination = path.join(directory, 'results.csv');
    await writeFile(destination, 'old data');
    const { runtime } = createRuntime(directory, 'new data');

    const exitCode = await runCli(
      ['call', '/v1/status', '--output', 'results.csv', '--force'],
      runtime
    );

    expect(exitCode).toBe(0);
    expect(await readFile(destination, 'utf8')).toBe('new data');
  });

  test('validates output and force arguments', async () => {
    const directory = await makeTemporaryDirectory();
    const { runtime } = createRuntime(directory);

    await expect(runCli(['call', '/v1/status', '--output'], runtime)).rejects.toThrow(
      '--output expects a file path'
    );
    await expect(runCli(['call', '/v1/status', '--force'], runtime)).rejects.toThrow(
      '--force can only be used with --output'
    );
  });
});
