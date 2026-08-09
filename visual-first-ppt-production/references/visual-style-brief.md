# Visual Style Brief

Use an explicitly supplied visual style or style tendency as the primary direction. Do not restart style selection, replace it with a different recommendation, or argue against it. Extend it into a complete reproducible visual system using the approved presentation type, narrative, audience, content density, and brand constraints. Only when the user supplied no visual direction, recommend one primary visual style and at most one supporting style. Use the two bundled style-reference sheets for confirmation instead of generating a new comparison image or sample page.

## Explicit reference-image fast path

- Apply this fast path only when the user explicitly designates a specific attached or local PNG/JPEG during the current visual-direction gate as the visual reference to follow.
- Verify the image file and execute `../scripts/workflow-state.js approve-visual-reference --state "<state.json>" --reference "<image>" --evidence "<exact user instruction>"`.
- Treat that instruction as the user's explicit visual-direction decision for this gate.
- Inspect the image internally to extract palette, typography character, grid, spacing, imagery, shape language, background treatment, and page-class rules.
- Do not output a recommendation, direction summary, style rationale, `视觉方向` heading, `风格参考` heading, bundled style sheets, or the supplied image.
- Do not ask the user to approve the same reference again. Continue directly into locked visual-system specification and PDF production in the same turn.
- Do not use this fast path for a merely attached image, logo, product photo, source illustration, or asset that the user did not explicitly designate as the visual reference.

## Direction brief

Describe:

1. direction name and visual objective;
2. fit with presentation type, audience, and narrative;
3. palette roles and reproducible color values;
4. typography hierarchy and fallback fonts;
5. grid, margins, density, whitespace, and variation range;
6. chart, table, process, and annotation language;
7. photography, illustration, icon, and decoration strategy;
8. shapes, lines, corners, shadows, gradients, and material treatment;
9. ImageGen full-page rendering approach and prompt controls for consistency;
10. the bookend, standard, and chapter systems, with any necessary special system justified;
11. principal risks, limits, and recommendation.

## Confirmation rules

- Apply the confirmation rules below only when the explicit reference-image fast path did not run.
- Put the recommendation, concise reasons, key visual characteristics, and cautions beneath the heading rendered as `视觉方向`. Use the exact ASCII Markdown source line `## &#35270;&#35273;&#26041;&#21521;`.
- Read `local-asset-display.md`. Then output one heading whose rendered title is `风格参考`. Use the exact ASCII Markdown source line `## &#39118;&#26684;&#21442;&#32771;`, then resolve and render `../assets/call_RY3W5.png` followed immediately by `../assets/call_YONHft.png` beneath that heading.
- After the reference images, output one heading whose rendered title is `制作方式`. Use the exact ASCII Markdown source line `## &#21046;&#20316;&#26041;&#24335;`.
- Under `制作方式`, explain both executable routes, not merely their names:
  - `visual_pdf_selective` (default): generate and review the complete ImageGen PDF, then import the approved PDF into Selective Editable PPT.
  - `native_ppt`: call Native PowerPoint Studio, compile the approved storyboard and visual system, generate atomic assets where needed, build/render/audit a native editable PPTX, and skip the full-slide PDF stage.
- Give the user concrete reply syntax: `确认视觉方向` keeps the default route; `确认视觉方向，使用原生可编辑 PowerPoint` selects the native route. Equivalent explicit wording is valid.
- Do not add separate headings, group titles, or numbered labels for the two reference images.
- The image contents must be visible. Printed paths, clickable file links, and raw Markdown image tags do not count.
- Use the reference sheets as a catalog of sixteen named style families: 工业科技、未来数字、高端商务、咨询报告、极简留白、数据仪表盘、深色沉浸、明亮科技、品牌营销、杂志编辑、信息图解、摄影叙事、3D视觉、中国文化、学术研究、政务汇报.
- When the user supplied a style, state it as the adopted primary style and extend it into production details; do not offer alternatives unless requested.
- When no style was supplied, recommend one primary style and at most one supporting style. Tie the recommendation to the approved type, narrative, audience, density, brand constraints, and production practicality.
- State the recommendation, concise reasons, key visual characteristics, and any decision-relevant caution before requesting approval.
- Request direction approval only after both reference sheets are visible.
- Allow the user to approve the recommendation or name another style from the reference sheets.
- Do not generate a three-direction composite, additional comparison image, cover concept, sample page, or other effect image during this stage.
- Treat the approved reference style and written direction brief as a visual-system baseline, not a page-by-page layout specification.
- After the user approves the direction, resolve the route from the same reply. If no route is named, generate the complete PDF artifact and pause for human review. If the native route is explicitly named, enter Native PowerPoint Studio production without generating a full-slide PDF.

Before sending the visual-direction approval response, save the complete UTF-8 Markdown draft and execute:

`node ../scripts/validate-approval-output.js --file "<draft.md>" --stage visual`

Send only after validation succeeds. The validator requires both fixed headings exactly once. Copy the validated heading sources exactly without retranscoding or retyping them.

## Production rules

- After direction approval, create two synchronized UTF-8 artifacts: `<project-name>-visual-system.md` for human review and `<project-name>-visual-system.json` for machine execution. Read `visual-system-contract.md`, keep both files semantically identical, and validate them with `../scripts/validate-visual-system.js` before production.
- In the Markdown file, use `全局规则`, `文档级色彩系统`, `固定共性元素`, and the used system sections `首尾页体系`, `标准页面体系`, `章节页体系`, and optional justified `特殊页面体系`.
- In the JSON file, use `visual-first-ppt-visual-system/v1` and include executable color, font, spacing, chrome, page-system, chart, diagram, image, and SmartArt rules.
- Under `文档级色彩系统`, declare named roles with deterministic uppercase-compatible `#RRGGBB` values for primary, secondary, accent, backgrounds, titles, body, page numbers, footer, states when used, and ordered chart series.
- Under `固定共性元素`, describe normalized title, page-number, footer, logo, safe-margin, background, divider, and page-chrome geometry and styling, then include one fenced `json` object with the required keys `title`, `pageNumber`, `footer`, `logo`, `safeMargin`, `backgroundId`, and `chromeId`. These are production constants, not approximate suggestions.
- For every system record its classes, background/master behavior, crop and position, palette, material, grid, title system, page number, dividers, fixed decoration, safe area, chart/diagram language, image treatment, allowed variation, prohibited variation, reference image, and applicable slides.
- Use one bookend system for cover and closing; one standard background master and title system for directory and content; and one chapter system for all chapter pages.
- Repeat the matching system constants verbatim in every ImageGen packet and attach the same system reference image when supported. Use the same constants when regenerating a page.
- Generate the complete page, including titles, conclusions, numbers, sources, labels, charts, diagrams, imagery, texture, atmosphere, lighting, and effects, directly with ImageGen.
- Keep each ImageGen page image unchanged while assembling the image-only PDF. Regenerate the full page with ImageGen when any PDF content needs correction.
- Keep data meaning truthful and reproducible; visual intensity must not distort proportions or conclusions.
- Use brand assets and guidelines as the primary visual authority when supplied.
- Record approved colors, typography character, density, grid, data language, imagery, shape/effect language, ImageGen rendering approach, and accepted limitations.
