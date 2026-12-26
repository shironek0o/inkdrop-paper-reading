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

Click **Choose PDF** or drop a PDF into the [reading pane](https://github.com/shironek0o/inkdrop-paper-reading/blob/main/docs/welcome.png). Your current note stays editable. The PDF starts on the right. The reader remembers the last paper and reading position. Opening it from a linked note brings up that paper.

- Drag the divider to resize the panes. Double-click it to reset the split. **More → Swap sides** moves the PDF to the other side. The reader remembers your preference. With less than 760 px available for the two panes, they stack vertically.
- Click the paper title or document icon to switch papers. Click **×** to close the reader. The welcome screen also closes with **Esc**.
- **Expand reader** gives the PDF the whole window. **Restore window** returns to the split. **More → Focus mode** hides the toolbar until the pointer reaches the top edge.
- **Show notes** opens the optional [paper draft and highlights](https://github.com/shironek0o/inkdrop-paper-reading/blob/main/docs/reading.png). In a [narrow pane](https://github.com/shironek0o/inkdrop-paper-reading/blob/main/docs/narrow.png), the draft moves below the PDF. You can resize it separately.

If an Inkdrop layout has no editor slot, the reader opens in a separate dialog.

### Move around a magnified page

Hold the **middle mouse button** and drag in any direction. Release to resume selecting or highlighting. Without a middle button, choose **More → Hand tool**, drag with the left button and click the active hand icon to return to selection.

Use **Ctrl + mouse wheel** to zoom around the pointer. Click the zoom percentage and choose **Fit text** to center the text on the current page. The measured column width adapts as you drag the divider. Wider figures or margins on other pages may extend beyond the pane. **Fit width** restores the full page width and works with scanned pages too.

## Highlight and write

Select text and pick a color. For several passages, turn on the highlighter in the toolbar. Click an existing highlight to change its color, remove it or add a note.

**Add note** highlights the selection and saves a quote to the paper's own note. While docked, the paper note can stay closed. Click **Open** in the confirmation or choose **More → Open paper note** to edit the saved note in Inkdrop.

To quote in your current note just once, select the passage and click the **arrow beside Add note → Current note**. Check the [destination name](https://github.com/shironek0o/inkdrop-paper-reading/blob/main/docs/destination.png) before you click. The quote goes at the end of that note, keeping the existing text and cursor in place. The next **Add note** still goes to the paper note. The current note must be open in an editable, private Markdown editor.

After you add a quote to the open Inkdrop editor, keyboard focus stays in the PDF. Use **Undo** in the confirmation to remove that quote or **Go to note** to start writing below it. After further edits, use Inkdrop's own undo history. When you explicitly open the built-in draft using **Show notes**, **Add note** inserts at the draft cursor and focuses that editor.

Each quote includes a page link. Click it in Inkdrop's preview or the paper draft to jump back to the passage. Use the return arrow to continue reading. The **Highlights** tab can add the remaining quotes to the paper draft in reading order.

For a chart, equation or scanned page, choose **More → Mark a figure or equation** and draw a rectangle. The link records the location. It does not capture an image or perform OCR.

## Translate only what you select

![The selected phrase and its Traditional Chinese translation in a two-column paper](docs/translation.png)

1. Select a word, phrase or paragraph and click **Translate**. Confirm the service on first use. Gemini runs through the local `agy` command by default.
2. For a short phrase, try **Retry with sentence**. Read the [sentence preview](https://github.com/shironek0o/inkdrop-paper-reading/blob/main/docs/sentence.png) and choose **Send sentence** to let the model use it for context. The reply still translates just the selection.
3. Click the service name to change agents or translate again. The arrow beside **Translate** opens the same choices before you send anything. A successful choice becomes the default. A failed request never switches services automatically.
4. Choose **Explain** or **Ask** for help with the passage. Check **Include context** to preview nearby text before sending it. A short phrase uses just its sentence when available.
5. Click **Add to notes** to keep the quote and the labeled AI response. Check technical terms, formulas and numbers against the PDF.

On a two-column page, start and end your selection in the same column. When the reader detects a clear gap between columns, it keeps the highlight, copied text, translation and quote in that column. For unusual layouts, check the highlighted text before sending it.

The translation follows the passage as you scroll. Click **×** on the translation to keep the text selected for a highlight or a note. Press **Esc** to clear the selection.

### Connect your agent

Open **Papers → More → Settings → AI & translation**. Before opening a PDF, use the gear on the welcome screen. There is also a gear in the service picker.

![Local command, Gemini model, connection test and short translation preferences](docs/ai-settings.png)

Choose a service and click **Test connection**. It runs the selected local command with a built-in sentence about 92% accuracy. The test excludes your paper, selection, glossary and notes. It may use your account quota. **Connected** means the command returned a Chinese translation of the sample. Choose **Save settings** to keep your changes.

| Service        | Local program | Text processed by |
| -------------- | ------------- | ----------------- |
| Gemini via agy | `agy`         | Google            |
| Codex          | `codex`       | OpenAI            |
| Claude Code    | `claude`      | Anthropic         |
| Qwen3 4B       | `read-local`  | Your CPU, offline |

The reader starts a fresh command on your computer for each new request. It uses the command's existing sign-in. It does not attach to an open conversation. Online services use their own network connections, logging policies and account quotas. Choose **Qwen3 4B** for material that must stay on your computer.

- **Local command** shows the executable. On a standard Linux profile the reader checks `~/.local/bin` first, then uses Inkdrop's `PATH`. If it cannot find your agent, enter the full path to its executable, without arguments. Leave the field blank to resume automatic detection.
- If Inkdrop asks to run the command, verify the path before allowing it. If the test fails, check the program permission and the CLI sign-in from the same desktop session. For Gemini, run `agy login --status` and check that your desktop keyring is unlocked.
- **Model** selects the Gemini Neon model used by agy. Changing the model or choosing **Translate again** requests a new answer.

The optional offline setup for Linux x86-64 downloads and verifies [Qwen3 4B Instruct Q4_K_M](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF) and [llama.cpp b13718](https://github.com/ggml-org/llama.cpp/releases/tag/b13718). Run `npm run setup:offline` once. It uses about 2.5 GB in the profile's `paper-reading-local/` directory. The model runs only on demand.

### Tune short translations

- **Plain language** gives a brief meaning in Taiwanese Traditional Chinese. **Academic terms** favors established technical translations. Sentences and paragraphs use a faithful translation in either mode.
- **Preview before retry** is the default. The first translation uses just the selection. **Automatic for short phrases** also sends one sentence around a short selection without a preview when the reader can locate it. If the match is ambiguous, the reader skips that sentence. **Selection only** hides the context controls, including in Ask.
- **Personal glossary** accepts one `term = translation` per line, for example `gradient descent = 梯度下降`. The glossary stays in this Inkdrop profile. The reader includes matching entries with requests for the selected text or a whole-paper section.

The translation shortcut does nothing without a selection. A standard request includes instructions and up to 3,500 characters of selected text. No PDF, notes or other pages are sent with it. Use the separate whole-paper command below when you need a complete translation.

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

With auto-save on, the docked draft follows saved edits to the paper note as long as the draft has no pending changes. If both copies change, auto-save pauses. Click **Review** to [compare versions](https://github.com/shironek0o/inkdrop-paper-reading/blob/main/docs/compare.png). You can save a new note or load the Inkdrop version. Loading it backs up your previous draft. Use **More → Export draft backup** to retrieve the latest backup, or undo the import in the editor. Undo keeps the restored draft local until you review it. An empty draft never automatically clears a linked note. The plugin blocks overwrites of public, trashed or conflicting notes and checks for unsaved edits.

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
