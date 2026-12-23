# Just diagram

A small tool for drawing user flows and diagrams in the browser. No accounts and no server: your diagram stays in your browser until you download it.

## Using it

- **Add a shape:** drag it from the left, click it and then click the canvas, or double-click it to place it in the middle.
- **Connect:** hover near a shape's edge, click the circle, then click a circle on another shape. Click empty canvas instead to create a connected shape there.
- **Reconnect:** drag either end of a connector to another shape, or leave it loose.
- **Color:** select shapes or connectors and use the color buttons above them.
- **More actions:** right-click a shape, a connector or the canvas.
- **Write:** double-click a shape or connector, or select it and start typing. Shapes grow taller to fit their text, and wider to keep a long word whole.
- **Untangle:** leads connectors around shapes and each other, so they don't cross, run through shapes or cover each other. Shapes stay where you put them. Connectors may share a line only from a common start or into a common end. Select several shapes to untangle only their connectors.
- **Export:** "Download diagram" saves a PNG or SVG.

| Shortcut | Action |
| --- | --- |
| Scroll, or Space + drag | Pan |
| Pinch, or ⌘/Ctrl + scroll | Zoom |
| ⇧1, ⌘0 | Zoom to fit, 100% |
| ⌘Z, ⇧⌘Z | Undo, redo |
| ⌘C, ⌘X, ⌘V, ⌘D | Copy, cut, paste, duplicate |
| ⌘A, ⇧ + click | Select all, add to selection |
| ⌥/Alt + drag | Duplicate |
| ⌥/Alt + ⇧ + drag | Duplicate with its connections |
| ⇧ while resizing | Keep proportions |
| ⌘/Ctrl while dragging | Turn off snapping |
| Arrows, ⇧ + arrows | Move by 1 or 10 |
| Enter, Esc | Edit text, finish or cancel |

Your diagram is saved in this browser only. Clearing site data removes it.

## Development

```sh
npm install
npm run dev     # local server
npm test        # unit tests
npm run build   # production build in dist/
```

Every push to `main` is tested and deployed to GitHub Pages.

The font is [Open Sans](https://fonts.google.com/specimen/Open+Sans), under the SIL Open Font License.
