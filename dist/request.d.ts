import type { CliRuntime, GlobalOptions, OperationDescriptor } from './types.js';
interface PreparedRequest {
    url: string;
    init: RequestInit;
}
export declare function buildOperationRequest(operation: OperationDescriptor, flags: Map<string, string[]>, options: GlobalOptions, runtime: Required<Pick<CliRuntime, 'cwd'>>): PreparedRequest;
export declare function buildGenericRequest(pathOrUrl: string, flags: Map<string, string[]>, options: GlobalOptions, runtime: Required<Pick<CliRuntime, 'cwd'>>): PreparedRequest;
export declare function hasAuthHeader(headers: Headers): boolean;
export {};
