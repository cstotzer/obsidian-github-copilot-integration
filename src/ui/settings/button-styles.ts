// Button styles of the settings tab (ADR 0014). "Warning" means Obsidian's
// destructive style: setDestructive() since Obsidian 1.13. setWarning() is
// deprecated there and renders as a filled call-to-action button
// (mod-destructive mod-cta), so it is only the fallback for older versions.

import type { ButtonComponent } from 'obsidian';

/** For a button that deletes or discards something (it asks for confirmation first). */
export function styleDestructive(button: ButtonComponent): ButtonComponent {
  const withDestructive = button as ButtonComponent & { setDestructive?: () => ButtonComponent };
  return typeof withDestructive.setDestructive === 'function' ? withDestructive.setDestructive() : button.setWarning();
}
