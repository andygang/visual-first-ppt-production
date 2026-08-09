# Approved PDF Handoff

This file is the authoritative contract for the post-review handoff to Selective Editable PPT. It does not authorize direct PPTX generation inside this skill.

## State chain

```text
pdf_generated
→ pdf_presented
→ pdf_approved
→ selective_workbench_starting
→ selective_workbench_opened
→ selective_pdf_importing
→ selective_pdf_imported
→ handoff_complete
```

`handoff_failed` is a retryable side state reached only from a handoff stage. It preserves the exact PDF approval.

## Approval binding

- Record `pdf_presented` only at the beginning of the turn after the complete PDF was actually displayed.
- Record `pdf_approved` only from the user's explicit current response to that displayed PDF.
- Bind approval to the PDF's absolute path, SHA-256, and page count.
- Before every handoff transition, verify that the file exists and still has the approved SHA-256.
- A missing or changed file invalidates continued handoff. Present the current PDF and obtain a new explicit approval.
- Prior global authorization, visual approval, storyboard approval, silence, or approval of another PDF is not PDF approval.

## Same-turn automatic handoff

After explicit PDF approval, immediately execute:

```text
node ../scripts/workflow-state.js mark-pdf-presented --state "<state.json>" --evidence "<preceding final response displayed the complete PDF>"
node ../scripts/workflow-state.js approve-pdf --state "<state.json>" --evidence "<exact current user approval>"
node ../scripts/validate-workflow-gate.js --state "<state.json>" --gate selective-handoff
node ../scripts/handoff-selective-ppt.js --state "<state.json>" --plugin-root "<installed-plugin-root>" --quality balanced
node ../scripts/validate-workflow-gate.js --state "<state.json>" --gate handoff-completion
```

The handoff script executes the plugin's official `scripts/start.cmd` entry. The plugin interface receives the approved absolute PDF path and SHA-256, starts or reuses the loopback workbench, passes health checking, imports every page in original order, persists a lightweight local project, and returns machine-readable JSON.

Default quality is `balanced` (about 2200 px on the long edge). Use `fast` or `high-quality` only when the user requests it or the source clearly requires it.

Opening the workbench alone is not success. `handoff_complete` requires an imported page count equal to the approved PDF page count, original ordering, a loopback workbench URL, and a successful plugin result.

## Failure and recovery

- Record `handoff_failed`, failed step, error, and retryability.
- Keep `pdf_approved`; do not regenerate the PDF or request repeat approval for the same path and hash.
- Retry only the workbench or import operation. The plugin must deduplicate the same path and SHA-256 and resume its page manifest.
- Do not repeat pages already persisted by the plugin.
- If the PDF path or hash changes, stop the retry and invalidate the old approval.

## Revision

When the user requests PDF changes before handoff completion, run `reopen-pdf` with the affected slide numbers. Preserve unaffected page images and hashes, clear the old PDF artifact, PDF presentation, PDF approval, and handoff record, then generate and present a new PDF. The new PDF requires a new explicit approval.
