// Who is signed in to the Copilot CLI, and how (runtime-connection; ADR 0007,
// ADR 0017; design.md of runtime-health-checks, Decision 1). The SDK adapter
// maps the SDK's authType to AuthKind; core owns the texts.

/** How the CLI is signed in. Other SDK kinds pass through under their own name. */
export type AuthKind = 'environment-token' | 'copilot-login' | 'github-cli' | (string & {});

export interface AuthStatus {
  signedIn: boolean;
  kind: AuthKind | null;
  login?: string;
  host?: string;
  /** The CLI's own status text, e.g. "<login> (via gh)". */
  message?: string;
}

export const ENVIRONMENT_TOKEN_NOTE = 'GH_TOKEN or GITHUB_TOKEN from the environment is used instead of copilot login.';

/** The kind of sign-in as words for Status ("Signed in as <login> through <kind>"). */
export function describeAuthKind(kind: AuthKind | null): string {
  switch (kind) {
    case 'environment-token': return 'a token from the environment';
    case 'copilot-login': return 'copilot login';
    case 'github-cli': return 'the GitHub CLI';
    case null: return 'an unknown method';
    default: return kind;
  }
}
