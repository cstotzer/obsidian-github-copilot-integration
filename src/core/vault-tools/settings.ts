// Settings of vault-tools (design.md of vault-read-tools, Decision 7).

export interface VaultToolsSettings {
  /** "Vault tools in chat"; default on. */
  vaultToolsEnabled: boolean;
  /** "Allowed folders": vault folders as typed, one per entry; empty means the whole vault. */
  vaultToolsFolders: string[];
}
