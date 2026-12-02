// Settings tab sections (ADR 0014): each capability with settings in the tab
// has one section. Core holds what defines a section and its place; the UI in
// src/ui/settings/ renders it.

export interface TabSectionInfo {
  /** The owning capability, e.g. `runtime-connection`. */
  id: string;
  /** The section heading in the tab. */
  heading: string;
  /** Position in the tab, ascending; gaps leave room for later capabilities. */
  order: number;
}

/** The sections to show: sorted by order, then id; without those that don't apply. */
export function orderTabSections<T extends { info: TabSectionInfo }>(
  sections: readonly T[],
  applies: (section: T) => boolean,
): T[] {
  return sections
    .filter((section) => applies(section))
    .slice()
    .sort((a, b) => a.info.order - b.info.order || (a.info.id < b.info.id ? -1 : a.info.id > b.info.id ? 1 : 0));
}
