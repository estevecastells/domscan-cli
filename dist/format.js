import { padRight, truncate } from './strings.js';
export function renderGeneralHelp(version) {
    return [
        `DomScan CLI ${version}`,
        '',
        'Usage:',
        '  domscan [global options] <command> [command options]',
        '',
        'Core Commands:',
        '  help                         Show general help or operation help',
        '  list [--search term]         List API operations from the live OpenAPI spec',
        '  docs <operation>             Show generated docs for an operation',
        '  call <path>                  Call any path directly without using an operation alias',
        '  <operation>                  Call an OpenAPI operation by operationId or kebab-case alias',
        '',
        'Global Options:',
        '  --local                      Use http://127.0.0.1:8787',
        '  --prod                       Use https://domscan.net',
        '  --base-url <url>             Override the target base URL',
        '  --api-key <key>              Send Authorization: Bearer <key>',
        '  --header <name=value>        Add a custom request header',
        '  --raw                        Print the raw response body',
        '  --compact                    Print JSON on a single line',
        '  --output <file>              Save a successful response body to a file',
        '  --force                      Allow --output to replace an existing file',
        '  --debug                      Print request diagnostics to stderr',
        '  -h, --help                   Show help',
        '  -v, --version                Show version',
        '',
        'Examples:',
        '  domscan list --search ssl',
        '  domscan --local get-open-api-spec',
        '  domscan check-domain-availability --name acme --tlds com,io',
        '  domscan call /v1/status --query name=acme --query tlds=com,io',
        '  domscan get-api-batch-results --job-id job_123 --format csv --output results.csv',
        '  domscan docs get-domain-health',
    ].join('\n');
}
export function renderOperationHelp(operation) {
    const lines = [
        `${operation.command} (${operation.operationId})`,
        `${operation.method} ${operation.path}`,
        operation.summary ?? 'No summary available.',
        operation.requiresAuth ? 'Authentication: required' : 'Authentication: not required',
    ];
    if (operation.description) {
        lines.push('', operation.description.trim());
    }
    if (operation.parameters.length > 0) {
        lines.push('', 'Parameters:');
        for (const parameter of operation.parameters) {
            lines.push(`  ${formatField(parameter.name, parameter.schema, Boolean(parameter.required), parameter.description)}`);
        }
    }
    const properties = Object.entries(operation.requestBodySchema?.properties ?? {});
    if (properties.length > 0) {
        lines.push('', 'JSON Body:');
        const required = new Set(operation.requestBodySchema?.required ?? []);
        for (const [name, schema] of properties) {
            lines.push(`  ${formatField(name, schema, required.has(name), schema.description)}`);
        }
        lines.push('  Tip: use --body \'{...}\' or --body-file payload.json for full-body input.');
    }
    lines.push('', 'Usage:', `  domscan ${operation.command}${renderUsageParameters(operation)}`);
    return lines.join('\n');
}
export function renderOperationList(operations, searchTerm) {
    const filtered = !searchTerm
        ? operations
        : operations.filter((operation) => {
            const haystack = `${operation.command} ${operation.operationId} ${operation.path} ${operation.summary ?? ''}`.toLowerCase();
            return haystack.includes(searchTerm.toLowerCase());
        });
    const commandWidth = Math.min(32, Math.max('COMMAND'.length, ...filtered.map((operation) => operation.command.length)));
    const methodWidth = Math.max('METHOD'.length, ...filtered.map((operation) => operation.method.length));
    const pathWidth = Math.min(42, Math.max('PATH'.length, ...filtered.map((operation) => operation.path.length)));
    const lines = [
        `${padRight('COMMAND', commandWidth)}  ${padRight('METHOD', methodWidth)}  ${padRight('PATH', pathWidth)}  SUMMARY`,
        `${'-'.repeat(commandWidth)}  ${'-'.repeat(methodWidth)}  ${'-'.repeat(pathWidth)}  -------`,
    ];
    for (const operation of filtered) {
        lines.push(`${padRight(operation.command, commandWidth)}  ${padRight(operation.method, methodWidth)}  ${padRight(truncate(operation.path, pathWidth), pathWidth)}  ${operation.summary ?? ''}`);
    }
    if (filtered.length === 0) {
        lines.push('(no operations matched)');
    }
    return lines.join('\n');
}
export function formatResponseBody(body, contentType, compact) {
    if (body.length === 0) {
        return '';
    }
    if (contentType?.includes('json')) {
        try {
            const parsed = JSON.parse(body);
            return JSON.stringify(parsed, null, compact ? 0 : 2);
        }
        catch {
            return body;
        }
    }
    return body;
}
function formatField(name, schema, required, description) {
    const type = describeSchema(schema);
    const suffix = description ? ` - ${description}` : '';
    return `--${toDisplayName(name)} <${type}>${required ? ' (required)' : ''}${suffix}`;
}
function describeSchema(schema) {
    if (!schema) {
        return 'value';
    }
    if (schema.enum?.length) {
        return schema.enum.join('|');
    }
    if (schema.type === 'array') {
        return `array<${describeSchema(schema.items)}>`;
    }
    if (schema.type === 'object' || schema.properties) {
        return 'json';
    }
    return schema.type ?? 'value';
}
function renderUsageParameters(operation) {
    const parts = [];
    for (const parameter of operation.parameters) {
        parts.push(parameter.required ? ` --${toDisplayName(parameter.name)} <value>` : ` [--${toDisplayName(parameter.name)} <value>]`);
    }
    const properties = Object.entries(operation.requestBodySchema?.properties ?? {});
    const required = new Set(operation.requestBodySchema?.required ?? []);
    for (const [name] of properties) {
        parts.push(required.has(name) ? ` --${toDisplayName(name)} <value>` : ` [--${toDisplayName(name)} <value>]`);
    }
    return parts.join('');
}
function toDisplayName(name) {
    return name
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replace(/_/g, '-')
        .toLowerCase();
}
//# sourceMappingURL=format.js.map