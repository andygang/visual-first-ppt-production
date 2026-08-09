# Workflow State Machine

## Production routing (v10)

Use scope `presentation-production` for new workflows. Legacy `pdf-only` states remain readable and are fixed to `visual_pdf_selective`.

After `visual_direction_approved`, resolve one route:

```text
default or explicit visual-first:
visual_direction_approved → pdf_production → pdf_generated → pdf_presented → pdf_approved → selective handoff → handoff_complete

explicit native:
visual_direction_approved → native_production → native_generated → native_presented → native_approved
```

- Resolve `native_ppt` only from a current explicit user instruction.
- If the user gives no route, the `pdf-production` gate records `visual_pdf_selective` with `resolutionSource=default`; do not add a confirmation gate.
- The first production command locks the route. A later route change creates a new branch and preserves prior artifacts.
- The PDF production, approval, and Selective handoff rules below apply only to `visual_pdf_selective`.
- The native route compiles the approved storyboard and visual system, builds and renders the PPTX, requires a passing structural and visual audit, presents it, and records explicit acceptance as `native_approved`.

Use this executable state machine for every production task. Store the state at `<task-path>/<project>-workflow-state.json`. Execute the bundled scripts directly; never create a project-specific replacement.

## Simulation boundary

- A walkthrough,演绎, dry run, hypothetical example, or “assume everything is approved” request is read-only.
- Do not initialize or mutate a production workflow-state file during a simulation.
- Simulated, automatic, default, inferred, pre-authorized, or global approvals never carry into a real task.
- When real production begins, start a new state at `initialized` and require the user's explicit decision at every current gate.

## Initialization

The legacy initialization example below is retained for compatibility. New tasks use `presentation-production`.

Initialize once:

```text
node ../scripts/workflow-state.js init --state "<state.json>" --scope presentation-production --source-mode local --project "<project>"
node ../scripts/workflow-state.js record-source-cache --state "<state.json>" --source-cache "<project>-source-registry-index.json" --evidence "<original source registry locked; directly decoded content recorded when complete>"
```

For metadata-only routed content after type approval:

```text
node ../scripts/hydrate-source-index.js --registry "<project>-source-registry-index.json" --content-index "<project>-extracted-content-index.json" --map "<project>-hydration-map.json" --output "<project>-source-index.json"
node ../scripts/workflow-state.js hydrate-source-cache --state "<state.json>" --source-cache "<project>-source-index.json" --evidence "<content hydrated against unchanged original SHA-256>"
node ../scripts/validate-workflow-gate.js --state "<state.json>" --gate source-readiness
```

Do not overwrite or silently reinitialize an existing state file.

## Strict forward path

The only normal forward path is:

```text
initialized
→ type_approved
→ narrative_approved
→ storyboard_approved
→ visual_direction_approved
→ pdf_production
→ pdf_generated
→ pdf_presented
→ pdf_approved
→ selective_workbench_starting
→ selective_workbench_opened
→ selective_pdf_importing
→ selective_pdf_imported
→ handoff_complete
```

`handoff_failed` is the only retryable side state and is governed by `selective-handoff.md`.

Record each of the first four approvals immediately after the user's explicit approval:

```text
node ../scripts/workflow-state.js approve --state "<state.json>" --stage "<approved-stage>" --evidence "<exact user approval>"
```

After `type_approved`, record the cache-only bounded context before narrative analysis:

```text
node ../scripts/workflow-state.js record-narrative-context --state "<state.json>" --narrative-context "<project>-narrative-context.json" --evidence "<cache hit; bounded context generated without source read>"
```

Workflow state schema v11 separates the locked source registry from hydrated source content, preserves type approval during same-fingerprint hydration, and records the locked production route, execution profile, SHA-bound page inspections, content-addressed revisions, repair queues, recovery state, and latest mandatory scheduler assignments.

At the visual-direction gate, a user instruction that explicitly designates a specific PNG/JPEG as the visual reference may use this direct transition instead:

```text
node ../scripts/workflow-state.js approve-visual-reference --state "<state.json>" --reference "<image.png>" --evidence "<exact user instruction>"
```

This command validates and hashes the reference, records the approval mode, and moves directly from `storyboard_approved` to `visual_direction_approved`. It must not be used for a merely attached asset or an image not explicitly designated as the visual reference.

Never infer an approval from silence, an earlier global approval, another gate's approval, or an existing artifact.
The state script rejects approval evidence described as automatic, default, simulated,演绎, inferred, pre-approved, “all approved,” or equivalent.

## PDF production and presentation

Before any ImageGen PDF production, require:

```text
node ../scripts/validate-workflow-gate.js --state "<state.json>" --gate pdf-production
```

Start one locked production run using the storyboard's exact slide count:

```text
node ../scripts/workflow-state.js start-pdf --state "<state.json>" --expected-pages <n> --packets "<packets.json>" --output-dir "<pages-dir>" --execution-profile <standard|terra-stable> --evidence "<visual approval recorded; complete PDF production started>"
```

After every successful ImageGen page, validate generated geometry, normalize to delivery geometry when needed, then record the accepted delivery image immediately:

```text
node ../scripts/validate-generated-page.js --image "<generated-page>" --min-width 1600 --min-height 900 --delivery-width 1920 --delivery-height 1080 --ratio "16:9" --ratio-tolerance 0.005 --record "<geometry-record.json>"
node ../scripts/workflow-state.js record-page --state "<state.json>" --slide <n> --image "<accepted-image-returned-by-validator>" --geometry-record "<geometry-record.json>" --page-class "<class>" --page-system "<system>" --agent <imagegen_a|imagegen_b> --attempt <initial|retry|local-edit|full-regenerate> [--repair-id "<id>"] --started-at "<ISO>" --retries <n> --concurrency <n> --batch "<id>" --evidence "<ImageGen page completed with generated and delivery geometry recorded>"

`terra-stable` accepts only `imagegen_a`; `standard` accepts both named generation lines.
```

After every recorded page, have the current inspection agent record a SHA-bound result:

```text
node ../scripts/workflow-state.js inspect-page --state "<state.json>" --slide <n> --page-sha256 "<current-page-sha256>" --status <pass|repair-local|regenerate-full|upstream-fix|user-review> --agent "checker" --details "<findings>" [--defects "<defects.json>"] --evidence "<inspection completed>"
```

The state machine enforces a `critical`-only action threshold. If every supplied defect is `low`, `medium`, or `high`, it preserves those findings under `ignoredDefects`, normalizes the result to `pass`, and creates no repair, regeneration, upstream-fix, or review queue item.

For a localized repair, build the repair packet, edit the original with ImageGen, record it with its repair ID, and compare the original and edit:

```text
node ../scripts/build-page-repair-packet.js --state "<state.json>" --repair-id "<id>" --output "<repair.json>"
node ../scripts/workflow-state.js verify-repair --state "<state.json>" --repair-id "<id>" --page-sha256 "<edited-sha256>" --status <accept|reject> --details "<original-versus-edit findings>" --evidence "<comparison completed>"
```

After correcting a repeated shared cause in the production packet or locked page system:

```text
node ../scripts/workflow-state.js resolve-upstream-fix --state "<state.json>" --fix-id "<id>" --evidence "<shared rule corrected>"
```

The state remains `pdf_production` until every expected current image is inspected and no local repair, full regeneration, or upstream fix remains queued. Re-recording a slide changes its current revision/hash and requires a new inspection or repair verification.

If a later assistant turn finds `pdf_production`, do not request approval again. Validate resumability and continue only the missing pages:

```text
node ../scripts/validate-workflow-gate.js --state "<state.json>" --gate pdf-resume
```

Assemble the PDF with a persistent record:

```text
node ../scripts/assemble-image-pdf.js --output "<deck.pdf>" --record "<assembly.json>" --width 1920 --height 1080 --ratio "16:9" <ordered-images>
```

After the scheduler reports `assemblyReady:true`, enter assembly lock and record the technically validated artifact without viewing any image or PDF. This is a provenance-and-integrity check of the already inspected current revisions, not a repeated page-content or visual review:

```text
node ../scripts/workflow-state.js record-pdf --state "<state.json>" --pdf "<deck.pdf>" --assembly-record "<assembly.json>" --evidence "<completed PDF result>"
node ../scripts/validate-workflow-gate.js --state "<state.json>" --gate pdf-completion
node ../scripts/validate-workflow-gate.js --state "<state.json>" --gate pdf-presentation
```

`record-pdf` must fail unless the recorded ImageGen-page manifest is complete, numbered from 1 through the expected count, and matches the assembly record's ordered source paths and SHA-256 hashes, including the current SHA-256 of every accepted repair. A technical mismatch returns only the affected scope to production; it does not trigger another deck-wide visual inspection.

Then present the complete PDF in the final response and stop. Keep the state at `pdf_generated` during that response. The final approval question must disclose the automatic Selective Editable PPT import.

## PDF production turn lock

- After `start-pdf`, do not send a final response while the state is `pdf_production`.
- Anchor pages and batches are internal retained pages, not deliverables or approval gates.
- Use commentary for brief progress updates while continuing tool calls in the same turn.
- Before any final response, require the `pdf-completion` gate. A failed gate means continue generation or assembly.
- Do not ask whether to continue after visual-direction approval.
- Queueing, reconnect, rate limiting, latency, or an ordinary page failure requires backoff and retry rather than user confirmation.
- End early only if the user explicitly pauses or cancels, or a real blocker requires new user-provided authority, credentials, source material, or a safety decision.
- Never state that pages continue in the background unless a real persistent task was started.

At the beginning of the next user turn only, after confirming that the preceding assistant final response actually displayed the PDF, record:

```text
node ../scripts/workflow-state.js mark-pdf-presented --state "<state.json>" --evidence "<preceding final response displayed PDF path and hash>"
```

This sequencing prevents a model from marking a PDF presented before the user could have seen it.

## Human review outcomes

If the user requests PDF changes, record the exact request and reopen only the PDF branch:

```text
node ../scripts/workflow-state.js reopen-pdf --state "<state.json>" --slides "<affected-slide-numbers>" --evidence "<exact user revision request>"
```

This returns to `visual_direction_approved`, removes only the affected recorded pages, preserves unaffected page files and hashes, clears the prior PDF presentation, and requires a new validated PDF, presentation, and review.

If the user accepts the displayed PDF, read and follow `selective-handoff.md`. Record `pdf_approved`, execute the plugin handoff in the same turn, and report completion only after `handoff_complete`. Do not generate a PPTX directly in this skill.
