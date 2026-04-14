import { getFlagValues, getLastFlagValue, hasFlag, parseArgv } from './args.js';
import { formatResponseBody, renderGeneralHelp, renderOperationHelp, renderOperationList } from './format.js';
import { fetchOpenApiSpec, buildOperationIndex, findOperation } from './openapi.js';
import { getPackageVersion } from './package-info.js';
import { buildGenericRequest, buildOperationRequest, hasAuthHeader } from './request.js';
import { normalizeLookupToken } from './strings.js';
const LOCAL_BASE_URL = 'http://127.0.0.1:8787';
const PRODUCTION_BASE_URL = 'https://domscan.net';
export async function runCli(argv, runtime = {}) {
    const env = runtime.env ?? process.env;
    const fetchImpl = runtime.fetchImpl ?? fetch;
    const stdout = runtime.stdout ?? ((text) => process.stdout.write(text));
    const stderr = runtime.stderr ?? ((text) => process.stderr.write(text));
    const cwd = runtime.cwd ?? (() => process.cwd());
    const parsed = parseArgv(argv);
    const version = getPackageVersion();
    if (hasFlag(parsed.flags, 'version')) {
        writeLine(stdout, version);
        return 0;
    }
    const command = parsed.positionals[0];
    const commandArg = parsed.positionals[1];
    if (!command) {
        writeLine(stdout, renderGeneralHelp(version));
        return 0;
    }
    const options = buildGlobalOptions(parsed.flags, env);
    if (normalizeLookupToken(command) === normalizeLookupToken('help')) {
        if (!commandArg) {
            writeLine(stdout, renderGeneralHelp(version));
            return 0;
        }
        const spec = await fetchSpec(options.baseUrl, fetchImpl);
        const operation = resolveOperation(buildOperationIndex(spec), commandArg);
        writeLine(stdout, renderOperationHelp(operation));
        return 0;
    }
    if (hasFlag(parsed.flags, 'help')) {
        if (isBuiltInCommand(command)) {
            writeLine(stdout, renderGeneralHelp(version));
            return 0;
        }
        const spec = await fetchSpec(options.baseUrl, fetchImpl);
        const operation = resolveOperation(buildOperationIndex(spec), command);
        writeLine(stdout, renderOperationHelp(operation));
        return 0;
    }
    if (normalizeLookupToken(command) === normalizeLookupToken('list')) {
        const spec = await fetchSpec(options.baseUrl, fetchImpl);
        const searchTerm = commandArg ?? getLastFlagValue(parsed.flags, 'search');
        writeLine(stdout, renderOperationList(buildOperationIndex(spec).operations, searchTerm));
        return 0;
    }
    if (normalizeLookupToken(command) === normalizeLookupToken('docs')) {
        if (!commandArg) {
            throw new Error('docs expects an operation name, alias, or METHOD:/path target');
        }
        const spec = await fetchSpec(options.baseUrl, fetchImpl);
        const operation = resolveOperation(buildOperationIndex(spec), commandArg);
        writeLine(stdout, renderOperationHelp(operation));
        return 0;
    }
    const prepared = await prepareRequest(command, parsed.positionals.slice(1), parsed.flags, options, fetchImpl, cwd);
    if (options.debug) {
        logRequest(stderr, prepared.url, prepared.init);
    }
    const response = await fetchImpl(prepared.url, prepared.init);
    const body = await response.text();
    const formatted = options.raw ? body : formatResponseBody(body, response.headers.get('content-type'), options.compact);
    if (response.ok) {
        if (formatted.length > 0) {
            writeLine(stdout, formatted);
        }
        return 0;
    }
    if (formatted.length > 0) {
        writeLine(stderr, `HTTP ${response.status} ${response.statusText}`);
        writeLine(stderr, formatted);
    }
    else {
        writeLine(stderr, `HTTP ${response.status} ${response.statusText}`);
    }
    return response.status > 0 && response.status <= 255 ? response.status : 1;
}
function buildGlobalOptions(flags, env) {
    const baseUrl = resolveBaseUrl(flags, env);
    const headers = new Headers({
        accept: 'application/json',
        'user-agent': `domscan-cli/${getPackageVersion()}`,
    });
    const headerValues = getFlagValues(flags, 'header');
    for (const headerValue of headerValues) {
        const separator = headerValue.indexOf('=');
        if (separator === -1) {
            throw new Error('--header expects name=value');
        }
        const name = headerValue.slice(0, separator).trim();
        const value = headerValue.slice(separator + 1);
        if (!name) {
            throw new Error('--header expects a non-empty header name');
        }
        headers.set(name, value);
    }
    const apiKey = getLastFlagValue(flags, 'api-key') ?? env.DOMSCAN_API_KEY;
    if (apiKey && !hasAuthHeader(headers)) {
        headers.set('authorization', `Bearer ${apiKey}`);
    }
    return {
        baseUrl,
        apiKey,
        headers,
        raw: hasFlag(flags, 'raw'),
        compact: hasFlag(flags, 'compact'),
        debug: hasFlag(flags, 'debug'),
    };
}
async function prepareRequest(command, commandArgs, flags, options, fetchImpl, cwd) {
    if (normalizeLookupToken(command) === normalizeLookupToken('call')) {
        const target = commandArgs[0];
        if (!target) {
            throw new Error('call expects a path or full URL');
        }
        return buildGenericRequest(target, flags, options, { cwd });
    }
    const spec = await fetchSpec(options.baseUrl, fetchImpl);
    const operationIndex = buildOperationIndex(spec);
    const operation = resolveOperation(operationIndex, command);
    if (operation.requiresAuth && !hasAuthHeader(options.headers)) {
        throw new Error(`${operation.command} requires authentication. Pass --api-key or set DOMSCAN_API_KEY.`);
    }
    return buildOperationRequest(operation, flags, options, { cwd });
}
function resolveOperation(operationIndex, lookup) {
    const operation = findOperation(operationIndex, lookup);
    if (operation) {
        return operation;
    }
    const suggestions = operationIndex.operations
        .filter((candidate) => {
        const normalizedCandidate = normalizeLookupToken(candidate.command);
        const normalizedLookup = normalizeLookupToken(lookup);
        return (normalizedCandidate.includes(normalizedLookup) ||
            candidate.path.includes(lookup) ||
            normalizeLookupToken(candidate.operationId).includes(normalizedLookup));
    })
        .slice(0, 5)
        .map((candidate) => candidate.command);
    const suffix = suggestions.length > 0 ? `\nDid you mean: ${suggestions.join(', ')}` : '';
    throw new Error(`Unknown operation "${lookup}". Run "domscan list" to inspect available commands.${suffix}`);
}
async function fetchSpec(baseUrl, fetchImpl) {
    try {
        return await fetchOpenApiSpec(baseUrl, fetchImpl);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Unable to load the DomScan OpenAPI spec: ${message}`);
    }
}
function resolveBaseUrl(flags, env) {
    if (hasFlag(flags, 'local')) {
        return LOCAL_BASE_URL;
    }
    if (hasFlag(flags, 'prod')) {
        return PRODUCTION_BASE_URL;
    }
    return getLastFlagValue(flags, 'base-url') ?? env.DOMSCAN_BASE_URL ?? PRODUCTION_BASE_URL;
}
function isBuiltInCommand(command) {
    const normalized = normalizeLookupToken(command);
    return ['help', 'list', 'docs', 'call'].some((builtIn) => normalizeLookupToken(builtIn) === normalized);
}
function logRequest(stderr, url, init) {
    writeLine(stderr, `> ${init.method ?? 'GET'} ${url}`);
    const headers = new Headers(init.headers);
    if (headers.has('authorization')) {
        headers.set('authorization', 'Bearer ***');
    }
    headers.forEach((value, name) => {
        writeLine(stderr, `> ${name}: ${value}`);
    });
    if (typeof init.body === 'string' && init.body.length > 0) {
        writeLine(stderr, `> body: ${init.body}`);
    }
}
function writeLine(writer, text) {
    if (text.endsWith('\n')) {
        writer(text);
    }
    else {
        writer(`${text}\n`);
    }
}
export * from './args.js';
export * from './openapi.js';
export * from './request.js';
export * from './types.js';
//# sourceMappingURL=index.js.map