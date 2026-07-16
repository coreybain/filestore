export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type CommandRunner = (
  command: string,
  args: string[],
  options?: { cwd?: string },
) => Promise<CommandResult>;

export interface CliOutput {
  write(message: string): void;
}

export type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface CliDependencies {
  fetch: Fetcher;
  runCommand: CommandRunner;
  stdout: CliOutput;
  stderr: CliOutput;
  cwd: string;
  env: Record<string, string | undefined>;
  homeDir: string;
  stateDir?: string;
}
