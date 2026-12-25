export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface JsonSchema {
    type?: string;
    description?: string;
    properties?: Record<string, JsonSchema>;
    items?: JsonSchema;
    required?: string[];
    enum?: string[];
    default?: unknown;
}
export interface OpenApiParameter {
    name: string;
    in: 'query' | 'path' | 'header' | 'cookie';
    required?: boolean;
    description?: string;
    schema?: JsonSchema;
}
export interface OpenApiOperationObject {
    operationId?: string;
    summary?: string;
    description?: string;
    parameters?: OpenApiParameter[];
    requestBody?: {
        required?: boolean;
        content?: Record<string, {
            schema?: JsonSchema;
        }>;
    };
    security?: Array<Record<string, unknown>>;
}
export type OpenApiPathItem = Partial<Record<Lowercase<HttpMethod>, OpenApiOperationObject>>;
export interface OpenApiSpec {
    info?: {
        title?: string;
        version?: string;
    };
    paths: Record<string, OpenApiPathItem>;
    security?: Array<Record<string, unknown>>;
}
export interface OperationDescriptor {
    operationId: string;
    command: string;
    method: HttpMethod;
    path: string;
    summary?: string;
    description?: string;
    parameters: OpenApiParameter[];
    requestBodySchema?: JsonSchema;
    requestBodyRequired: boolean;
    requiresAuth: boolean;
}
export interface OperationIndex {
    operations: OperationDescriptor[];
    byLookup: Map<string, OperationDescriptor>;
}
export interface ParsedArgv {
    positionals: string[];
    flags: Map<string, string[]>;
}
export interface CliRuntime {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    stdout?: (text: string) => void;
    stderr?: (text: string) => void;
    cwd?: () => string;
}
export interface GlobalOptions {
    baseUrl: string;
    apiKey?: string;
    ambientAuth?: boolean;
    headers: Headers;
    raw: boolean;
    compact: boolean;
    debug: boolean;
    outputPath?: string;
    force: boolean;
}
