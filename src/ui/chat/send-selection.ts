import type { Editor, EventRef, MarkdownView, Menu } from 'obsidian';
import type { ChatViews } from './chat-views';

export type WorkspaceWithEditorMenu = {
  on(
    name: 'editor-menu',
    callback: (menu: Menu, editor: Editor, view: MarkdownView) => void,
  ): EventRef;
};

/** Opens the chat and pins the selection of `view` to it (vault-context "Selected text can be sent to the chat"). */
export async function sendSelectionToChat(
  views: Pick<ChatViews, 'activate' | 'firstLeafView'>,
  selection: string,
  view: MarkdownView,
  lines: { fromLine: number; toLine: number },
): Promise<void> {
  await views.activate();

  const chatView = await views.firstLeafView();
  if (!chatView) return;
  const fileName = view.file?.basename || 'unknown';
  chatView.setContextAndFocus({ text: selection, sourceFile: fileName, path: view.file?.path ?? '', ...lines });
}

/** The editor menu handler: "Send to Kinetic chat" when the editor has a selection. `selectionLines` comes from the Obsidian adapter. */
export function sendSelectionMenu(
  views: Pick<ChatViews, 'activate' | 'firstLeafView'>,
  selectionLines: (editor: Editor) => { fromLine: number; toLine: number },
): (menu: Menu, editor: Editor, view: MarkdownView) => void {
  return (menu, editor, view) => {
    const selection = editor.getSelection();
    if (selection.trim() !== '') {
      menu.addItem((item) => {
        item
          .setTitle('Send to Kinetic chat')
          .setIcon('message-square')
          .onClick(() => {
            void sendSelectionToChat(views, selection, view, selectionLines(editor));
          });
      });
    }
  };
}
