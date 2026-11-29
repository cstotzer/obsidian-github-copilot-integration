// The settings tab shell (ADR 0014): renders the registered sections in core's
// order, each under its heading, and holds state that must survive a redraw
// (the model catalog's loading state).

import { Notice, PluginSettingTab, Setting, type App, type Plugin } from 'obsidian';
import { orderTabSections } from '../../core/settings/tab-sections';
import { isReady } from '../../core/runtime/state';
import type { CatalogState, SettingsTabContext, SettingsTabSection, SettingsTabShell } from './context';

export class CopilotSettingTab extends PluginSettingTab implements SettingsTabShell {
  catalog: CatalogState = { state: 'idle' };
  showCatalogLoading?: () => void;
  private cleanups: (() => void)[] = [];

  constructor(
    app: App,
    plugin: Plugin,
    private readonly context: SettingsTabContext,
    private readonly sections: readonly SettingsTabSection[],
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    this.runCleanups();
    containerEl.empty();
    this.showCatalogLoading = undefined;

    const visible = orderTabSections(this.sections, (section) => section.applies?.(this.context) ?? true);
    for (const section of visible) {
      new Setting(containerEl).setName(section.info.heading).setHeading();
      section.render(containerEl, this.context, this);
    }

    // An empty catalog with a connection loads in the background (only from idle,
    // so a failed load is not retried in a loop).
    if (this.catalog.state === 'idle' && this.context.models().length === 0 && isReady(this.context.runtimeState())) {
      void this.reloadCatalog();
    }
  }

  hide(): void {
    this.runCleanups();
    // The last Retry result is only reported while the tab stays open.
    if (this.catalog.state !== 'loading') this.catalog = { state: 'idle' };
  }

  redraw(): void {
    this.display();
  }

  onCleanup(cleanup: () => void): void {
    this.cleanups.push(cleanup);
  }

  private runCleanups(): void {
    const cleanups = this.cleanups;
    this.cleanups = [];
    for (const cleanup of cleanups) cleanup();
  }

  async reloadCatalog(): Promise<void> {
    if (this.catalog.state === 'loading') return;
    this.catalog = { state: 'loading' };
    this.showCatalogLoading?.();
    try {
      const count = await this.context.loadCatalog();
      this.catalog = { state: 'loaded', count };
    } catch (e) {
      this.context.log.error('Failed to fetch available models:', e);
      const message = e instanceof Error ? e.message : 'Unknown error';
      new Notice(`Copilot could not load models: ${message}`, 8000);
      this.catalog = { state: 'failed', error: message };
    }
    this.display();
  }
}
