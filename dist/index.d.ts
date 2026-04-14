import type { CliRuntime } from './types.js';
export declare function runCli(argv: string[], runtime?: CliRuntime): Promise<number>;
export * from './args.js';
export * from './openapi.js';
export * from './request.js';
export * from './types.js';
