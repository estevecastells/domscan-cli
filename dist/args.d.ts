import type { ParsedArgv } from './types.js';
export declare const FLAG_PRESENT = "__domscan_flag_present__";
export declare const FLAG_NEGATED = "__domscan_flag_negated__";
export declare const GLOBAL_FLAG_NAMES: string[];
export declare function parseArgv(argv: string[]): ParsedArgv;
export declare function hasFlag(flags: Map<string, string[]>, ...names: string[]): boolean;
export declare function getFlagValues(flags: Map<string, string[]>, ...names: string[]): string[];
export declare function getLastFlagValue(flags: Map<string, string[]>, ...names: string[]): string | undefined;
