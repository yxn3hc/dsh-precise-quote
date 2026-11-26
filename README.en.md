# dsh-precise-quote

[![license](https://img.shields.io/badge/license-MIT-4D6BFE?style=flat-square)](LICENSE)
[![dsh](https://img.shields.io/badge/dsh-%E2%89%A5%200.2.2--rc.1-4D6BFE?style=flat-square)](package.json)

[中文](README.md) · [Changelog](CHANGELOG.md) · [Testing and verification](docs/verification.md)

A precise quote-and-comment plugin for DeepSeek Harness: select any text in the conversation and add it, with an optional comment, to a send queue pinned above the input box; entries can be dragged to reorder, and their numbers update live. Once sent, each quote renders as a card, and `↑` takes you back to the source. Nearly everything you can select can be quoted: reasoning, tool cards, command output, error messages, search results, even sent quote cards, including across paragraphs and across messages. Quotes are located by their layered position in the message and their occurrence count, unaffected by folds opening or closing or by text still streaming in; when they no longer match, it would rather not jump than jump wrong. When jumping back, the fold containing the source, “... N more lines” and truncated quote cards open layer by layer, and early messages not yet loaded in a long conversation are loaded automatically; highlights hide with collapsed content and return when expanded, and when the source is hidden in a fold, its badge moves onto the fold button. It all holds up under themes and skins that change fonts or animate folds.

Current version: **0.7.1**

**Workflow:** select text → Quote or Comment → reorder in the composer's top strip → send → `↑` to jump back.

## Why use it

### Nearly everything you can select can be quoted

- **Anywhere in the conversation**: message bodies, reasoning, tool cards, context injections, command output, error messages, search results, file reads, file-change summaries, the bottom task list, and math.
- **Sent quote cards**: the quoted text and comment inside a card are part of that message's body. Quote them on their own, or select across them together with your own question or the previous reply.
- **Across paragraphs, list items and messages**: one drag can span several replies, including collapsed cards in between.
- **Exact round trip**: `❝` `❞` `※` `│` are the protocol marks the plugin uses when it sends a quote; text that contains them itself, or has leading spaces or leading backslashes, still comes back character for character and is never mistaken for the protocol.

### Precise jumps — it would rather not jump than jump wrong

The worst thing a quote plugin can do is silently land on another copy of the same words. The rule here: **jump only when it matches; otherwise say "The source has changed"**.

- **Repeated text, down to which occurrence**: each quote records its layered position in the message, like "chapter 3, section 2" in a book: which block, which block inside that, and so on down to the paragraph that holds it, then the character within it. Text that appears several times is matched by this position; when the position cannot be found again and the right occurrence cannot be told apart, the plugin reports it cannot locate the source rather than guessing by context, distance or "the Nth occurrence".
- **Folds and streaming don't throw it off**: a fold always counts as one block on its own level, so opening or closing reasoning and tool cards, a changing reasoning summary, and text streaming in afterwards never move the position onto another copy. In "… N more lines" the top lines are counted from the start and the bottom lines from the end, so collapsed and expanded both point at the same line.
- **Changed context still jumps**: changes in the text around a quote (a date added to the time, a status label changing) do not affect location; the context is only sent to the model with the quote.
- **Cross-message quotes are checked piece by piece**: the first piece must match the start of the quote, the last must reach its end; content that was not selected at the time (for example, expanded later) is not highlighted.
- **Found by message position only**: if the source message is gone, it is gone — no searching the whole conversation for the same words.
- **Text without a position can't be quoted**: the queue above the composer, one-line quote previews and other text that belongs to no message do not open the quote bar.

### However deep the source is buried, it gets dug out

On `↑`, the plugin opens every layer around the source:

- **Host folds**: whole-turn process, process groups, reasoning, tool cards, `<details>`, the bottom task list.
- **Nested folds**: when an outer card is collapsed its body is not rendered yet; the plugin expands the outer card, waits for the body to mount, then opens the inner fold holding the quote (such as "2 unchanged" in a task list).
- **"… N more lines"**: when search results, command output or file reads show only head and tail, the plugin switches back to the state you quoted in before locating; collapsed per-file groups in search results open too.
- **Quote card 4-line clamp**: when the source sits in clamped lines, the card expands first.
- **Early messages not yet loaded in long conversations**: "Load earlier messages" is pressed page by page until the source message appears or the conversation start is reached.

### Highlights follow folds

- The source of each pending quote stays highlighted with a clickable number badge; collapsed folds hide the highlight and restore it when opened.
- When the source is entirely inside "… N more lines", a collapsed per-file search group, or a quote card's clamped lines, **the badge moves to the fold button, the file header or the card title**, so you can see a quote is in there.
- A quote spanning "… N more lines" only highlights the head and tail you actually selected.
- The time and usage under a message fade out when the pointer leaves it; a highlight running through them fades with them and returns when the pointer comes back, leaving no blank patch, while the badge stays put at the end of the quote.

### Plays well with themes and skins

- **Presses fold buttons politely**: reveals the button, waits for page animations to finish, presses once, and retries only if the click was really lost — no toggling back and forth. Content folds ("N more lines", file groups) are switched through the button's own handler, unaffected by theme interception.
- **Badges follow reading order** to the end of the quote, so a serif title or tabular numerals cannot push them behind the title.
- **The quote bar centres on the visible part of the selection**: a long line mostly scrolled out of a code block no longer pushes the bar to the screen edge, and the bar stays inside the conversation area.
- Uses DSH semantic variables only, for light and dark themes.

## Features

### Selection

- **Selection bar**: Quote and Comment appear when you select message text. In the comment box, Enter submits, Shift+Enter adds a line, Esc closes.
- **Edge whitespace**: leading and trailing whitespace, and a lone selected space, are not quoted; whitespace inside the text is kept.
- **Text that isn't content**: code line numbers, the "From earlier" card title, screen-reader-only announcements (such as the hidden "Stopped" in front of each "Stopped" row) and a line that swaps its text on hover (such as "+6 -0 ⇄ preview hint" on file-change cards) stay out of quotes, positioning and highlighting; the quote is the same whether or not the pointer is over the card. A selection that starts or ends on such text is pulled in to the neighbouring body text.
- **Message times**: after the day ends, a date is added in front of a message's time, and a year after the year ends; quotes that run through the time are still located.
- **Math**: only KaTeX's visible layer is read; the hidden MathML layer is ignored.

### Send queue

- **Composer top strip**: a "Chat quotes N" chip on the left, one-line summaries on the right, each with number, snippet, comment and delete.
- **Drag to reorder**: drag strip items horizontally and panel entries vertically, with motion; dragging to an edge scrolls. Numbers, panel and source badges update together.
- **Detail panel**: opens on hover, pins on click. Each entry has number, selected text (click to jump back), comment, jump button and delete; Clear appears when there are several.
- **Comment editing**: edit in place, Enter saves, Shift+Enter adds a line; the panel stays open during IME composition.
- **Per-session storage**: pending quotes are kept locally per session and survive a reload.

### Jumping back

- **Automatic expansion**: see "However deep the source is buried" above. The state you quoted in is kept after the jump so the highlight is visible.
- **Layer-by-layer scrolling**: sources inside inner scroll areas are scrolled to the centre from the inside out, then the chat area scrolls, leaving room for the composer.
- **Flash highlight**: the matched range flashes and the flash layer scrolls with the text; every piece of a cross-message quote flashes.
- **During streaming**: the host's auto-follow is interrupted so the jump is not pulled back to the bottom.
- **When the exact text is not found**: if the message is found but its text changed, its fold header flashes; if the message itself is not found, "The source has changed" is shown. When the same text appears several times in that message and its position cannot be found again, the header flashes and "This text appears in several places; can't tell which one" is shown.

### Sending and drafts

- **In-memory send**: quotes are joined into the text sent to the backend while the composer keeps your text, so quote text never flashes in the UI. If the in-memory path is unavailable, quotes fold into the draft at send time; if the host refuses to send, quotes return to the queue with a notice.
- **Coordinates refreshed before sending**: while a pending quote is highlighted, its coordinates are recomputed from the highlight's real position just before sending, so shifts from formulas rendering after a message finishes or folds opening and closing are corrected before it goes out.
- **Quotes-only messages**: a zero-width placeholder keeps the send button enabled and is removed on send.
- **Draft restore**: when a message is withdrawn, rewound, pulled from the queue or forked, refilled quote text is split back into the send queue and your text stays in the composer.
- **Commands**: messages starting with `/` carry no quotes; the quotes stay on the composer with a notice.

### Sent quotes

- **Quote cards**: a thin left rule, source title, quoted text (4 lines by default, single-click to expand; double- and triple-click select text without toggling), comment and a Show-in-original button; the locator line is hidden.
- **Quoting again**: the card's quoted text and comment can be quoted, mixed with other text, or selected across messages like any other text.
- **Compact preview**: when the host collapses whitespace (`collapseWhitespace`), quotes render as a one-line summary; the summary is a preview and cannot be quoted.

## Wire format (`ref:`)

On send, each quote and your text form a plain message; the UI renders the quote part as a card and hides the locator line:

```text
> ❝ First line of the quoted text
> Second line of the quoted text
> ❞ Optional comment
> ※ │ref:14:assistant-step68:3@1504!0.0.0.0.8:12#2/5│up to 16 chars before│up to 16 chars after

Your message
```

- **Row key**: `14:assistant-step68:3` is the target message's row key. When the anchor key and node key differ it is written `key~nodeKey`; characters outside `[A-Za-z0-9:._-]` are percent-encoded.
- **Offset and count**: `@1504` is the start offset counted from the beginning of the whole message, `-` when unknown; `#2/5` means the snippet occurs 5 times in the source and this is the 2nd. Offsets count from the message body; a sent quote card's text and comment count as body, its title does not.
- **Layered position**: between `!` and `:` is a list of segments separated by `.`, and **each segment is one level**: which block it is on that level, counting from 0. The number after `:` is the character within the innermost block. The deeper the source sits, the more segments there are, so a path may have two or three segments or five or six. Location goes by the layered position; the `@` offset is only a fallback when no layered position could be computed.
  - An ordinary reply: `!0.0.0.0.8:0`. DSH wraps the body in a few single-child layers, which are all `0`; `8` is the 9th block of the body (a paragraph); `:0` means the quote starts at its first character.
  - Body text after reasoning: `!1.0.1:0`. The first segment is `1` because a reasoning fold comes first in the same message.
  - Most segments are a single number. Only two kinds of level add letters:
    - **The level holding a "… N more lines" button** reads like `10h5b`: `10` counts from the start and the `5` in `h5` counts from the end (both from 0). When collapsed, the middle lines are not on the page, so lines at the top are found by the first number and lines at the bottom by the second, and the same line is found whether the fold is open or closed. The last letter is the state when quoted: `x` expanded, `a` collapsed and before the button, `b` collapsed and after it.
    - **Search results grouped by file** add `g1_10`: file group 1 (groups count from 1; `g0` means before the first file header), the 10th block below its header (the header itself is 0).
    - Both can appear in one segment. For example, a line in a search-result card: `!1.1.10h5bg1_10.0:6`, where the third segment is the level that has both the "… N more lines" button and the file groups.
  - The `!` part is omitted when no layered position can be computed.
- **Context**: up to 16 JavaScript code units before and after, sent to the model with the quote and not used for location. Newlines and tabs become spaces, `\` is written `\\`, `│` is written `\|`.
- **Cross-message**: `ref:startKey@start!path>endKey@end!path#1/1│before│after`; the end's layered position records where the quote ends.
- **Body escaping**: lines in a quote or comment starting with `❝` `❞` `※` `│` get a leading `\`. If a line starts with backslashes followed by one of these marks, the block uses full escaping and its locator line reads `> ※ esc │ref:…`.
- **Omissions**: the `> ❞` part is omitted without a comment; without a valid anchor the line is `ref:-`, which keeps the card and draft restore but shows no jump arrow.
- **Size**: plain-text coordinates, no Base64, no repetition of the quote or comment.

## Known limitations

- **Depends on DSH's page structure**: row keys (`data-chat-anchor-key` / `data-chat-node-key`), fold headers (`data-disclosure-row`), content cards (`data-search` / `data-terminal-output` / `data-read`) and the history edge (`data-chat-history`). If the host changes them, the matching auto-expansion or auto-loading may stop working; the plugin then reports it cannot locate the source rather than jumping wrong.
- **Edited, withdrawn or rewound messages** no longer exist, so jumping back reports that the source cannot be located.

## Installation

Requires DeepSeek Harness `>= 0.2.2-rc.1` and Node.js `>= 18`, plus `pnpm` on PATH for the command line; see [package.json](package.json). Verification scope is in [docs/verification.md](docs/verification.md).

- **Desktop**: DSH Settings → Plugins, install from a local folder or a release package and enable it.
- **CLI, from GitHub**:

  ```sh
  dsh plugin --profile web add github:yxn3hc/dsh-precise-quote
  ```

- **CLI, from a local checkout** (for development): run this inside the cloned repository

  ```sh
  dsh plugin --profile web add .
  ```

Restart the profile after installing or updating. The bundled `cordis.patch.yml` inserts this plugin's Loader line and disables the built-in `message-quotes`, so there are not two selection bars.

## Tests

```bash
node --check lib/client.js
npm test
```

- `test/check.mjs`: manifest, exports, patch, bilingual dictionaries and stylesheet integrity.
- `test/quote.mjs`: `ref:` encoding and decoding, context bounds, escaping round trips and send assembly.
- `test/render.mjs`: userText ranges, quote cards, comments, jump button and compact preview.
- `test/location.mjs`: file-change card selection and positioning, the line that swaps on hover, folded groups and exact text ranges.
- `test/headtail.mjs`: positioning, highlighting and jump-time switching across "… N more lines" within one message.
- `test/crossfold.mjs`: cross-message quotes through "N more lines" and collapsed per-file search groups.
- `test/quotecard.mjs`: selection inside quote cards, mixed and cross-message selection, and the 4-line clamp.
- `test/badge.mjs`: badges follow reading order to the end of the quote.
- `test/nolocate.mjs`: text without a position cannot be quoted; mismatches are not guessed.
- `test/history.mjs`: earlier history is loaded automatically when the source is not loaded.
- `test/readfold.mjs`: tail positioning in collapsed file-read cards.
- `test/foldpress.mjs`: pressing folds when a theme intercepts, delays or loses the click.
- `test/nestedfold.mjs`: opening inner folds after the outer card expands.
- `test/content.mjs`: screen-reader-only text, dates in front of times, changed context, no jump when repeated text can't be told apart, and faded text.
- `test/badgekeep.mjs`: badges are reused in place on redraw, so a hovered badge never flickers.
- `test/blockpath.mjs`: the layered-position format and round trip, no wrong jump when a fold changes while text streams in, "… N more lines" counted from both ends, task lists and grouped search results, both ends of a cross-message quote, and refreshing coordinates before sending.

## Origins and collaboration

This project is an independent fork of **[Yhx888/dsh-quote-context](https://github.com/Yhx888/dsh-quote-context)** (MIT). The upstream quote format and test shims drew on **[YHX/dsh-quote-deck](https://github.com/YHX/dsh-quote-deck)** and **[BangBang-03/dsh-client-ui-quote](https://github.com/BangBang-03/dsh-client-ui-quote)**, and its interaction was inspired by **[OpenChamber](https://github.com/openchamber/openchamber)**; these acknowledgements are kept.

The project is maintained by the repository author and developed together with these AI assistants:

- **Claude Opus 5.5**
- **Claude Sonnet 5.5**
- **Gemini 4 Carbon**
- **Gemini 4 Neon**


## License

[MIT](LICENSE)
