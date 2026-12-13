# Chat Archive Viewer

Read your exported WhatsApp and Telegram chats in a single offline HTML file.
No upload, no account, no server — your chats never leave your device.

**[Download `chat-archive-viewer.html`](https://github.com/dreamsOverlord/chat-archive-viewer/releases/download/1.0.1/chat-archive-viewer.html)**,
open it in any modern browser, and pick your export file. That is the whole
installation: one file, about 120 KB, works fully offline (including from
`file://` on a phone).

<p align="center">
  <img src="assets/chat-view.jpg" width="320" alt="Chat view on a phone">
  <img src="assets/hide-names.jpg" width="320" alt="Hide Names mode (Person A/B)">
</p>

## Privacy

- The viewer is a single self-contained HTML file. It makes **zero network
  requests**: no CDN, no fonts, no analytics, no favicon fetch.
- Your export is read locally in the browser and never uploaded anywhere.
- No account, no sign-up, nothing to install.
- Bookmarks are kept in your browser's local storage when available, and can
  be exported/imported as JSON so you stay in control of them.

## Supported exports

- **WhatsApp** — `.zip` export (with media) or plain `.txt` chat file.
  Android and iOS formats, US/EU date orders (with a D/M toggle when
  ambiguous), and localized exports including Persian/Arabic ones
  (year-first dates, Persian digits, day-part words such as شب).
- **Telegram Desktop** — `result.json` account export (multi-chat picker)
  and HTML export (`messages.html`), either as a `.zip` or a single file.
- **Nested ZIP** — a ZIP inside a ZIP is opened automatically.

## Features

- Chat bubbles with photos, videos, voice notes, files and links rendered
  inline; consecutive media grouped into albums; fullscreen lightbox.
- **Persian/Arabic RTL** rendering and Persian-aware search (Arabic/Persian
  letter and digit variants are unified, so عليك finds علیک).
- Full-text search with a results list and jump-to-message.
- **Jump to date** with a month timeline — built for huge chats
  (tested with 40,001 messages and a 107 MB export on a phone).
- **Filters** by sender, media type (photos/videos/voice/links/files) and
  date range; filters compose with search and pagination.
- **Bookmarks** with one-tap marking, a bookmark list, and
  JSON export/import.
- **Export** the whole chat, the current filter, or a date range to
  CSV (Excel-friendly, UTF-8 BOM), Markdown, or a standalone HTML file,
  plus a clean print view for saving as PDF via the browser.
- **Chat statistics**: messages per person, first/last message, busiest
  day and hour, a day×hour heatmap, top emoji and words, who starts
  conversations, median response time, longest daily streak, and
  media/voice/link counts — with a **Hide Names** toggle (Person A/B)
  for sharing screenshots, and a copyable text summary.
- Tap a message to copy it; choose which participant is "me" for
  right-aligned bubbles.

## How to use

1. Download [`chat-archive-viewer.html`](https://github.com/dreamsOverlord/chat-archive-viewer/releases/download/1.0.1/chat-archive-viewer.html).
2. Open it in your browser (double-tap / double-click is enough).
3. Tap **Open export…** and choose your WhatsApp `.zip`/`.txt` or Telegram
   export `.zip`/`result.json`/`messages.html`.
4. For Telegram account exports, pick a chat from the list.

Getting an export:

- WhatsApp: open a chat → ⋮ / chat name → **Export chat** → with or without
  media. Save the `.zip` (or the `.txt` inside it).
- Telegram Desktop: **Settings → Advanced → Export Telegram data** (JSON),
  or right-click a chat → **Export chat history** (HTML).

## Building from source

The distributable is assembled from `src/` by inlining two files into
`src/app.html`: `src/fflate.js` (ZIP, MIT-licensed, by 101arrowz) replaces
the `/*__FFLATE__*/` placeholder and `src/parser.js` replaces
`/*__PARSER__*/`. With Node.js:

```sh
node -e "const fs=require('fs');let h=fs.readFileSync('src/app.html','utf8');h=h.replace('/*__FFLATE__*/',()=>fs.readFileSync('src/fflate.js','utf8')).replace('/*__PARSER__*/',()=>fs.readFileSync('src/parser.js','utf8'));fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/chat-archive-viewer.html',h);"
```


## Browser support

Any relatively modern browser: Chrome, Edge, Firefox and Safari on desktop
and mobile. The viewer uses standard file-reading APIs (`File.arrayBuffer`,
Blob URLs), so very old browsers are not supported. Verified on Chrome for
Android with a 40,001-message, 107 MB export.

## Limitations

- WhatsApp itself caps exports (about 40,000 messages without media,
  10,000 with media) and silently drops older messages beyond that. The
  viewer can only show what the export contains.
- Deleted messages appear as "This message was deleted" — the original
  text is not in any export and cannot be recovered.
- WhatsApp `.txt` exports contain no replies or reactions, so those can
  only be shown for Telegram exports.
- PDF output uses the browser's Print → Save as PDF with a print-friendly
  layout; there is no bundled PDF library (keeping the single file small).
- The standalone HTML export lists media file names but does not embed the
  media itself.
- Bookmarks in local storage may not persist for `file://` pages in some
  mobile browsers — use the JSON export to back them up.

## License

MIT — see [LICENSE](LICENSE). Bundled `src/fflate.js` is MIT-licensed by
its author (101arrowz).
