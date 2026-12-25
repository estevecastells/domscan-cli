import { ensureTrailingSlash, normalizeLookupToken, toKebabCase } from './strings.js';
import type {
  HttpMethod,
  OpenApiSpec,
  OperationDescriptor,
  OperationIndex,
} from './types.js';

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export async function fetchOpenApiSpec(baseUrl: string, fetchImpl: typeof fetch): Promise<OpenApiSpec> {
  const base = new URL(baseUrl);
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new Error(
      `Unsupported URL protocol "${base.protocol}" in "${baseUrl}". Only http: and https: are supported.`,
    );
  }
  base.pathname = ensureTrailingSlash(base.pathname);
  base.search = '';
  base.hash = '';

  const specUrl = new URL('v1/openapi.json', base);
  const response = await fetchImpl(specUrl, {
    headers: {
      accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch OpenAPI spec from ${specUrl} (${response.status} ${response.statusText})`);
  }

  const spec = (await response.json()) as OpenApiSpec;
  if (!spec || typeof spec !== 'object' || !spec.paths || typeof spec.paths !== 'object') {
    throw new Error(`OpenAPI spec from ${specUrl} is missing a valid "paths" object`);
  }

  return spec;
}

export function buildOperationIndex(spec: OpenApiSpec): OperationIndex {
  const operations: OperationDescriptor[] = [];
  const byLookup = new Map<string, OperationDescriptor>();

  for (const [path, pathItem] of Object.entries(spec.paths)) {
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method.toLowerCase() as Lowercase<HttpMethod>];
      if (!operation) {
        continue;
      }

      if (!operation.operationId) {
        throw new Error(`OpenAPI operation ${method} ${path} is missing operationId`);
      }

      const descriptor: OperationDescriptor = {
        operationId: operation.operationId,
        command: toKebabCase(operation.operationId),
        method,
        path,
        summary: operation.summary,
        description: operation.description,
        parameters: operation.parameters ?? [],
        requestBodySchema: operation.requestBody?.content?.['application/json']?.schema,
        requestBodyRequired: Boolean(operation.requestBody?.required),
        requiresAuth: !Array.isArray(operation.security)
          ? Array.isArray(spec.security) && spec.security.length > 0
          : operation.security.length > 0,
      };

      operations.push(descriptor);

      for (const alias of buildAliases(descriptor)) {
        const key = normalizeLookupToken(alias);
        const existing = byLookup.get(key);
        if (existing && existing.operationId !== descriptor.operationId) {
          throw new Error(`Duplicate CLI alias "${alias}" for ${existing.operationId} and ${descriptor.operationId}`);
        }
        byLookup.set(key, descriptor);
      }
    }
  }

  operations.sort((left, right) => left.command.localeCompare(right.command));

  return { operations, byLookup };
}

export function findOperation(index: OperationIndex, lookup: string): OperationDescriptor | undefined {
  return index.byLookup.get(normalizeLookupToken(lookup));
}

function buildAliases(operation: OperationDescriptor): string[] {
  return [
    operation.operationId,
    operation.command,
    `${operation.method}:${operation.path}`,
    `${operation.method} ${operation.path}`,
  ];
}
