// Command-line arguments: positionals and --flags, strictly. A mistyped flag is an error, never ignored.
import { parseArgs } from "node:util";
import { UsageError } from "./env.ts";

export interface ParsedArgs {
  positionals: string[];
  values: Record<string, string | boolean | undefined>;
}

/** Parses `args` against the known flags: `strings` take a value, `booleans` don't. */
export function parseFlags(args: string[], flags: { strings?: string[]; booleans?: string[] }, usage: string): ParsedArgs {
  const options: Record<string, { type: "string" | "boolean" }> = {};
  for (const name of flags.strings ?? []) options[name] = { type: "string" };
  for (const name of flags.booleans ?? []) options[name] = { type: "boolean" };
  try {
    const { positionals, values } = parseArgs({ args, options, allowPositionals: true, strict: true });
    return { positionals, values: values as ParsedArgs["values"] };
  } catch (error) {
    const flag = /'(-[^' ]*)/.exec((error as Error).message)?.[1];
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") throw new UsageError(`unknown flag ${flag}\n${usage}`);
    if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") throw new UsageError(`${flag} needs a value\n${usage}`);
    throw new UsageError(`${(error as Error).message}\n${usage}`);
  }
}
