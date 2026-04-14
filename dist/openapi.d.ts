import type { OpenApiSpec, OperationDescriptor, OperationIndex } from './types.js';
export declare function fetchOpenApiSpec(baseUrl: string, fetchImpl: typeof fetch): Promise<OpenApiSpec>;
export declare function buildOperationIndex(spec: OpenApiSpec): OperationIndex;
export declare function findOperation(index: OperationIndex, lookup: string): OperationDescriptor | undefined;
