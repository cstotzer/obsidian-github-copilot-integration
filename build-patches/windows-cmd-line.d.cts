// Types for windows-cmd-line.cjs, so src/adapters/node/cli-version.ts can import
// the one cmd.exe quoting the build patch injects into the SDK.
export declare function quoteCmdLine(file: string, args: readonly string[]): string;
