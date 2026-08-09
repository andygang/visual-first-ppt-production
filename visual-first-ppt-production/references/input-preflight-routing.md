# Input Preflight and Reader Routing

Run this prerequisite before reading user-provided local files.

## Preflight

The preflight has two nonduplicating layers. First lock the original-source registry. Then, only for content sources that remain metadata-only, run the routed native reader once and hydrate its output back onto the same original source fingerprint.

1. Collect the explicit local input files in scope.
2. When a connected app or native capability already supplies authoritative file-type metadata and content access, use it and skip the bundled detector.
3. Otherwise, execute the already validated bundled script once with all inputs: `node ../scripts/inspect-input-files.js --inspect-and-index "<task-path>/<project>-source-index.json" "<path-1>" "<path-2>"`. Do not reread the script source during normal execution and do not generate a project-specific detector.
4. The call must store metadata and complete validated `content` for every detected Markdown, TXT, JSON, YAML, XML, or HTML file in the task-local index. Treat extension as a hint and file signature as stronger evidence.
5. Use only the compact returned type-signal candidates at the first approval gate. A metadata-only PDF may proceed through an explicit request-driven type decision, but must be hydrated and pass `source-readiness` before narrative work.
6. Do not use PowerShell `Get-Content`, shell redirection, a generic text reader, or any command without an explicit encoding to read local text source content.
7. Select native readers for non-text files from the same result. Do not first attempt a generic text read and wait for failure.

## Routing matrix

| Detected input | Reader |
|---|---|
| Markdown, TXT, JSON, YAML, XML, HTML | Bundled one-call `inspect-input-files.js --inspect-and-index` result and task-local machine index |
| CSV or TSV | Spreadsheet capability with detected encoding and delimiter |
| DOCX or legacy DOC | Documents capability |
| PPTX or legacy PPT | Presentations capability |
| XLSX or legacy XLS | Spreadsheets capability |
| PDF | PDF capability |
| PNG, JPEG, GIF, WebP, TIFF, BMP, SVG | Image inspection capability; use ImageGen only for requested generation or editing |
| Unknown or extension/signature conflict | Safe binary inspection, then request clarification only if type remains unresolved |

For PDF, index the extracted UTF-8 page text separately, map it to the original PDF source ID with `hydrate-source-index.js`, and record the resulting hydrated index. Do not pass both the original PDF and extracted TXT as independent presentation sources.

## Encoding safeguards

- Decode Markdown and other local text only through `inspect-input-files.js --inspect-and-index`; `.md` does not imply UTF-8.
- Prefer BOM and strict decoding evidence. Do not rely on PowerShell or terminal default encoding.
- After decoding, check for replacement characters, abnormal control characters, or typical mojibake before analysis.
- Treat any nonzero safe-reader exit as a hard stop for that file. Return to the original bytes and inspect the reported encoding problem; never pass failed output into analysis or repair Chinese by guessing from corrupted text.
- Create all new Markdown storyboard files as UTF-8.

## Scope

- Indexed mode reads a known plain or structured text file once, stores its type, encoding, validation result, complete decoded content, headings, evidence candidates, and type candidates in a task-local JSON index, and returns only a compact first-gate summary. It does not rewrite the source.
- Run one combined batch call per task unless the user adds new input files later.
- Do not rerun preflight between workflow stages for unchanged files.
- Read the bundled script source only when modifying it, debugging an execution failure, or revalidating a changed version.
