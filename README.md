# Paper Reading for Inkdrop

Read a PDF beside the Inkdrop note you already have open. Drag the page with the middle mouse button, select text with the left button and translate just the passage you need into Traditional Chinese.

![A PDF docked on the right of a sample Inkdrop editor](docs/dock.png)

## Install

Tested with Inkdrop 6.5.1 on Linux x86-64 and Node.js 26. Reading, highlighting and writing work without an AI service.

```bash
git clone https://github.com/shironek0o/inkdrop-paper-reading.git
cd inkdrop-paper-reading
npm ci
npm run build
npm run install:local
```

Fully quit Inkdrop and reopen it. The installer puts the built plugin in `~/.config/inkdrop/packages/paper-reading/` by default. Set `INKDROP_DIR` to the Inkdrop profile directory if yours is elsewhere.

## Open a paper

Click **Papers** below **Templates** in the sidebar or the folded document icon just left of **…** in the note toolbar. You can also use **Plugins → Paper Reading**.

![The Papers sidebar item and the toolbar document icon in Inkdrop with Solarized Dark](docs/controls.png)

If only the shortcut works after an update, save your work and choose **Quit** in Inkdrop, then reopen it. Closing the window can leave the previous plugin version running in the background.

Click **Choose PDF** or drop a PDF into the [reading pane](docs/welcome.png). Your current note stays editable. The PDF starts on the right. The reader remembers the last paper and reading position. Opening it from a linked note brings up that paper.

- Drag the divider to resize the panes. Double-click it to reset the split. **More → Swap sides** moves the PDF to the other side. The reader remembers your preference. With less than 760 px available for the two panes, they stack vertically.
- Click the paper title or document icon to switch papers. Click **×** to close the reader. The welcome screen also closes with **Esc**.
- **Expand reader** gives the PDF the whole window. **Restore window** returns to the split. **More → Focus mode** hides the toolbar until the pointer reaches the top edge.
- **Show notes** opens the optional [paper draft and highlights](docs/reading.png). In a [narrow pane](docs/narrow.png), the draft moves below the PDF. You can resize it separately.

If an Inkdrop layout has no editor slot, the reader opens in a separate dialog.

### Move around a magnified page

Hold the **middle mouse button** and drag in any direction. Release to resume selecting or highlighting. Without a middle button, choose **More → Hand tool**, drag with the left button and click the active hand icon to return to selection.

Use **Ctrl + mouse wheel** to zoom around the pointer. Click the zoom percentage and choose **Fit text** to center the text on the current page. The measured column width adapts as you drag the divider. Wider figures or margins on other pages may extend beyond the pane. **Fit width** restores the full page width and works with scanned pages too.

## Highlight and write

Select text and pick a color. For several passages, turn on the highlighter in the toolbar. Click an existing highlight to change its color, remove it or add a note.

**Add note** highlights the selection and saves a quote to the paper's own note. While docked, the paper note can stay closed. Click **Open** in the confirmation or choose **More → Open paper note** to edit the saved note in Inkdrop.

To quote in your current note just once, select the passage and click the **arrow beside Add note → Current note**. Check the [destination name](docs/destination.png) before you click. The quote goes at the end of that note, keeping the existing text and cursor in place. The next **Add note** still goes to the paper note. The current note must be open in an editable, private Markdown editor.

After you add a quote to the open Inkdrop editor, keyboard focus stays in the PDF. Use **Undo** in the confirmation to remove that quote or **Go to note** to start writing below it. After further edits, use Inkdrop's own undo history. When you explicitly open the built-in draft using **Show notes**, **Add note** inserts at the draft cursor and focuses that editor.

Each quote includes a page link. Click it in Inkdrop's preview or the paper draft to jump back to the passage. Use the return arrow to continue reading. The **Highlights** tab can add the remaining quotes to the paper draft in reading order.

For a chart, equation or scanned page, choose **More → Mark a figure or equation** and draw a rectangle. The link records the location. It does not capture an image or perform OCR.

## Translate only what you select

![A Traditional Chinese translation next to the selected English paragraph](docs/translation.png)

1. Select a word, sentence or paragraph and click **Translate**. The first time, confirm the service. The default is Gemini through the local `agy` command.
2. Click the arrow beside **Translate** to choose another service before sending anything. The reader remembers the last service that succeeded. It never switches automatically on failure.
3. Choose **Explain** or ask a question if you need help with the passage. **Include context** shows the surrounding text before you send it. It starts unchecked for each request and is available when the passage can be located unambiguously.
4. Click **Add to notes** to keep the quote and the labeled AI response. Check technical terms, formulas and numbers against the PDF.

On a two-column page, start and end your selection in the same column. When the reader detects a clear gap between columns, it keeps the highlight, copied text, translation and quote in that column. For unusual layouts, check the highlighted text before sending it.

The translation follows the passage as you scroll. Click **×** on the translation to keep the text selected for a highlight or a note. Press **Esc** to clear the selection.

With no selection, the translation shortcut does nothing. The default request contains the instructions and up to 3,500 characters of selected text. Questions and additional context are sent only when you choose them.

### Choose a service

| Service     | Requirement                      | Where it runs |
| ----------- | -------------------------------- | ------------- |
| Gemini      | Sign in to `agy`                 | Cloud         |
| Codex       | Sign in to `codex`               | Cloud         |
| Claude Code | Sign in to `claude`              | Cloud         |
| Qwen3 4B    | Run `npm run setup:offline` once | Local CPU     |

The plugin starts the selected command on your computer. The cloud commands use their respective accounts, network connections, logging policies and quotas. Inkdrop may ask for permission to start a program. Check the path before allowing it. For material that must stay on the device, select Qwen3 4B before sending text.

The optional offline setup for Linux x86-64 downloads and verifies [Qwen3 4B Instruct Q4_K_M](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF) and [llama.cpp b13718](https://github.com/ggml-org/llama.cpp/releases/tag/b13718). It uses about 2.5 GB in the profile's `paper-reading-local/` directory. The model runs only on demand.

### Translate an entire paper

Open **More → Translate entire paper…**, check the service and page count, then click **Start translation**. The reader extracts text page by page, including references. It keeps recognizable author blocks in the original language. Reading order depends on the PDF's text layer.

Click a translated paragraph to jump to its approximate source. **Follow PDF** is optional. Hiding the panel lets the translation continue. **Stop**, switching papers or returning to Inkdrop pauses it. Completed sections stay on this device. Use **Resume** to continue, retry individual pages or export the translation as a separate Markdown file.

## Keep notes in Inkdrop

Start writing in **Show notes** or click **Add note**. The reader creates one private Markdown note for the paper in the top-level **Papers** notebook. It creates the notebook on the first save if needed. Opening a PDF, highlighting a passage or appending a quote to another note leaves the Papers notebook untouched.

![Default notebook and automatic saving in the reader settings](docs/note-settings.png)

Click the **gear** in the notes footer or choose **More → Settings**. The gear is also available before opening a PDF.

- **Default notebook** selects an existing notebook, including nested notebooks. The choice follows renames. Changing it leaves existing notes in place. If the notebook disappears, choose a new one before saving.
- **Auto-save notes to Inkdrop** is on by default. Turn it off for local drafts and use **Send to Inkdrop** or **Review** to save manually. A one-time notebook choice in the send dialog leaves your default unchanged.
- **In Inkdrop** means the reader saved the note to the Inkdrop app. Click the notebook name next to the arrow to open the note. Inkdrop handles sync between devices.

Drafts and links from versions before 1.2 keep their manual workflow. To link a note you already have, open it in Inkdrop before opening the reader. Choose **Link current note…**, preview the contents and load or merge them into the local draft. A merge puts the existing text first. These links require **Review** before updating the Inkdrop note.

With auto-save on, the docked draft follows saved edits to the paper note as long as the draft has no pending changes. If both copies change, auto-save pauses. Click **Review** to [compare versions](docs/compare.png). You can save a new note or load the Inkdrop version. Loading it backs up your previous draft. Use **More → Export draft backup** to retrieve the latest backup, or undo the import in the editor. Undo keeps the restored draft local until you review it. An empty draft never automatically clears a linked note. The plugin blocks overwrites of public, trashed or conflicting notes and checks for unsaved edits.

Moving a linked note to Trash or deleting it clears the saved text from the reader. If you have unsent changes, the reader keeps the draft locally until you choose **Save as new note**. Your PDF, reading position and highlights stay on this device.

### If a draft cannot be saved

Try **Retry** after freeing up space. If a save fails or stops responding when you close the reader, choose **Keep open** to continue editing or **Export backup…** to save the current notes and quotes as Markdown. The backup omits the highlight coordinates and full translation.

**Discard unsaved changes** closes the reader and leaves the last saved version intact. If the save is still pending, **Close anyway** may lose recent edits. A successful backup does not update the Inkdrop note.

### Local files and sync

- A copy of the PDF, reading position, highlights, draft, backup and full translation stay in the `paper-reading` IndexedDB database in this Inkdrop profile. Moving the original file does not break the local copy.
- Inkdrop syncs the Markdown saved to the notebook, including quoted text and page links. To jump to the highlighted coordinates, you need the local paper and its marks. Use **More → Export Markdown** to include uncited highlights.
- To delete a paper from this device, click its title and choose **Remove local copy…**. Export anything you want to keep first. Removal includes the local draft, backup, highlights and translation. The original PDF and notes already saved to Inkdrop are preserved.

## Optional shortcuts

| Action                                    | Shortcut             |
| ----------------------------------------- | -------------------- |
| Open the reader or return to Inkdrop      | `Ctrl+Alt+P`         |
| Open a PDF or find a recent paper         | `Ctrl+O` or `Ctrl+P` |
| Find text or go to a page                 | `Ctrl+F` or `Ctrl+G` |
| Toggle notes or quote a selection         | `N`                  |
| Translate a selection or choose a service | `T` or `Shift+T`     |
| Highlight in yellow, green or blue        | `1`, `2` or `3`      |
| Toggle highlighter or mark an area        | `H` or `R`           |
| Undo or redo a highlight                  | `Ctrl+Z` or `Ctrl+Y` |
| Go back after following a citation        | `Alt+←`              |
| Toggle focus mode                         | `F`                  |
| Dismiss a tool or leave the editor        | `Esc`                |
| Show keyboard shortcuts                   | `?`                  |

## Development

```bash
npm run check
npm run build
npm test
npx playwright install chromium --only-shell
npm run test:e2e
```

The build bundles PDF.js, its worker, fonts and CodeMirror. No local web server is needed. The tests use generated PDFs, a test Inkdrop host and simulated translation responses. To test a signed-in provider with a fixed sample sentence, run `node scripts/check-providers.mjs agy` or substitute `codex`, `claude` or `local`.

The screenshots show the built reader in a sample workspace with demonstration content. Claude Code Opus 5.6 contributed the folded paper icon and reviewed the light and dark layouts. The dock, middle-button panning, quote insertion, Undo and draft recovery were checked in an isolated Inkdrop profile using sample text and the app's own editor components.
