#!/usr/bin/env bun

import { homedir } from "node:os";
import { CommanderError } from "commander";
import { CliError, errorMessage } from "./errors.ts";
import { runCli } from "./program.ts";
import type { CliDependencies, CommandResult } from "./types.ts";

export function defaultDependencies(): CliDependencies {
  return {
    fetch: globalThis.fetch,
    runCommand: async (command, args, options): Promise<CommandResult> => {
      const process = Bun.spawn([command, ...args], {
        cwd: options?.cwd,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(process.stdout).text(),
        new Response(process.stderr).text(),
        process.exited,
      ]);
      return { stdout, stderr, exitCode };
    },
    stdout: { write: (message) => process.stdout.write(message) },
    stderr: { write: (message) => process.stderr.write(message) },
    cwd: process.cwd(),
    env: process.env,
    homeDir: homedir(),
  };
}

if (import.meta.main) {
  try {
    await runCli(process.argv.slice(2), defaultDependencies());
  } catch (error) {
    if (error instanceof CommanderError) {
      process.exitCode = error.exitCode;
    } else {
      process.stderr.write(`Error: ${errorMessage(error)}\n`);
      process.exitCode = error instanceof CliError ? error.exitCode : 1;
    }
  }
}
