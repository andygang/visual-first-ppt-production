# Visual System Dual-Artifact Contract

Create both files after visual-direction approval:

- `<project>-visual-system.md`: complete human-readable specification and approval evidence.
- `<project>-visual-system.json`: deterministic machine contract consumed by both production routes.

The JSON artifact must use this minimum shape:

```json
{
  "schemaVersion": "visual-first-ppt-visual-system/v1",
  "themeName": "Industrial Editorial",
  "direction": "approved visual direction",
  "colors": {
    "accent1": "#E86A24", "accent2": "#1F6F8B",
    "bg1": "#F4F1EA", "bg2": "#E7E2D8",
    "tx1": "#17212B", "tx2": "#53606D"
  },
  "fonts": { "title": "Microsoft YaHei", "body": "Microsoft YaHei", "mono": "Cascadia Mono" },
  "spacing": { "marginX": 72, "marginY": 56, "gutter": 24 },
  "chrome": {
    "title": {}, "pageNumber": {}, "footer": {}, "logo": {},
    "safeMargin": {}, "backgroundId": "standard-bg", "chromeId": "standard-chrome"
  },
  "pageSystems": { "bookend": {}, "standard": {}, "chapter": {} },
  "chartLanguage": {}, "diagramLanguage": {}, "imageLanguage": {},
  "smartArtLanguage": {
    "defaultStyle": "polished-flat", "colorPolicy": "brand-sequence",
    "fontFamily": "Microsoft YaHei", "minimumFontSize": 14
  }
}
```

Rules:

- Use uppercase six-digit `#RRGGBB` values.
- Keep page-system and page-recipe names stable and semantic.
- Make every numeric value executable, not an approximation such as `large`.
- Keep the Markdown explanation richer, but never let it contradict the JSON values.
- Pass the JSON path to `compile_storyboard`; retain the Markdown path in workflow provenance.
- Run `scripts/validate-visual-system.js --markdown <file.md> --json <file.json>` before either production route.
