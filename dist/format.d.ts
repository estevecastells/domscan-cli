import type { OperationDescriptor } from './types.js';
export declare function renderGeneralHelp(version: string): string;
export declare function renderOperationHelp(operation: OperationDescriptor): string;
export declare function renderOperationList(operations: OperationDescriptor[], searchTerm?: string): string;
export declare function formatResponseBody(body: string, contentType: string | null, compact: boolean): string;
