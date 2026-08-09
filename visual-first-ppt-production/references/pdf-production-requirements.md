# PDF Production Requirements

This file is the authority for the complete ImageGen-to-PDF production stage. Enter it only after `visual_direction_approved` and a passing `pdf-production` gate. The approved storyboard is the only baseline for page count, order, class, visible copy, data, sources, layout, reading order, presentation method, limitations, and binding user requirements.

## Performance contract

Count active processing from the successful PDF-production gate until the complete PDF can be presented. User approval waits and user pauses are excluded. Explicit service-wide outages and complete network outages may be excluded only when their duration and cause are recorded.

| Slides | Normal-condition active-time target |
|---|---:|
| 1–5 | 15 minutes |
| 6–10 | 25 minutes |
| 11–20 | 40 minutes |
| 21–30 | 60 minutes |
| More than 30 | Dynamic estimate from complexity and recent measured throughput |

These are production targets, not permission to reduce quality. Preserve successful pages and report the cause, real progress, and revised estimate when complexity, text errors, drift, rate limits, network problems, or integrity failures cause an overrun. Never delete content, lower required resolution, skip validation, or deliver an incomplete PDF to meet a target.

## Execution profiles

Persist one execution profile before the first ImageGen call:

- `standard` is the default: `imagegen_a`, `imagegen_b`, and the persistent `checker`; no more than two ImageGen calls in flight; Checker consumes up to four ready pages per turn.
- `terra-stable` is explicit opt-in: `imagegen_a` and the persistent `checker`; no more than one ImageGen call in flight; Checker consumes exactly one ready page per turn. Never schedule `imagegen_b`, dual generation, or a recovery probe.

The profile changes orchestration only. Every approval, exact-copy, inspection, repair, assembly, and delivery requirement remains mandatory.

## Locked page systems

Classify every approved page once as `cover`, `directory`, `chapter`, `content`, `closing`, or necessary `special`. Map them to:

- `bookend`: cover and closing. They share brand language, palette roles, materials, composition logic, and recurring identity while retaining their different communication roles.
- `standard`: directory and ordinary content. They share one background master, crop, texture, grid, margins, page-number treatment, dividers, recurring decoration, and title system. Layout changes express information relationships; the background does not restart.
- `chapter`: every chapter divider. Chapter number, title position, hierarchy, spacing, image treatment, background composition, and decoration remain locked.
- `special`: only when the three core systems cannot express the approved information relationship. Record the necessity. It still inherits brand, color, grid, title, and graphic language. Keep core systems at three for ordinary decks of 30 pages or fewer whenever possible.

Before page generation, save each used system as machine-readable rules containing its class applicability, master/background behavior, crop and positioning, color roles, materials, grid, title system, page number, footer, logo, dividers, fixed decoration, safe area, chart/diagram language, image treatment, allowed variation, prohibited variation, reference image, and applicable slide numbers. Declare every document color role with deterministic `#RRGGBB` values and a stable chart-series order. Store fixed common elements in the required JSON contract routed from `visual-style-brief.md`. `build-imagegen-packets.js` must reject undeclared colors in locked rules and incomplete common-element contracts.

The reference page is a real retained page in the final PDF. Reuse the same constants and reference image for every page in that system. Never use “same as previous slide”; expand complete system constants into every packet.

## Compact production packets

Execute `build-imagegen-packets.js` once. It must reject a storyboard whose cover, directory, chapter map, content ownership, or closing topology is invalid. Its output records the validated chapter map, and each self-contained packet contains only:

- slide number, page class, and page system;
- exact visible copy, data, labels, units, sources, qualifications, and exceptions;
- layout wireframe and reading order;
- selected presentation method;
- slide-specific limits and prohibited inferences;
- the locked constants and reference image for its page system;
- safe bounds and measured complexity.

Every packet also carries an exact-copy policy: the complete approved visible-copy whitelist, the approved audience-facing language, a prohibition on automatic translation or extra explanatory copy, and an instruction to preserve approved units, model names, acronyms, and technical abbreviations. ImageGen must not invent English captions or other visible text.

Every packet must carry two geometry contracts. `generatedGeometry` contains the preferred service-native size (`1672×941` by default), minimum size (`1600×900`), `16:9` ratio, and relative ratio tolerance (`0.005`). `deliveryGeometry` contains the exact final canvas (`1920×1080`). The packet separately locks title/subtitle hierarchy, expected page-number count, safe bounds, and `forbidExtraCopy:true`. Repeat the ratio, safe-area, and copy boundaries at both ends of the ImageGen prompt; do not claim that a prompt can force exact delivery pixels.

Expand semantic shared templates before generation. Never include abstract template codes, full storyboard text, unused alternatives, private reasoning, duplicate summaries, or mutually exclusive layouts. Do not abbreviate final copy.

## Anchors and scheduling

Generate a representative standard content page, first chapter page, and cover first when present. At most two anchors may run together; schedule the cover in the next slot when both chapter and content exist. Anchors are internal retained references, not samples or approvals. Record each immediately.

Execute `production-scheduler.js` only after a committed generation result, failure/recovery transition, completed Checker batch, repair, or verification transition. Apply the persisted execution profile:

- use at most three child-agent slots in `standard` or two in `terra-stable`;
- use `imagegen_a` and `imagegen_b` plus `checker` in `standard`, or `imagegen_a` plus `checker` in `terra-stable`;
- allow at most one request per generation line and two ImageGen calls globally in `standard`, or one ImageGen call globally in `terra-stable`;
- dedicate both usable ImageGen lines exclusively to generation and keep them occupied while unfinished first-pass pages remain;
- keep the persistent Checker active whenever completed uninspected pages exist; assign up to four ready pages per turn in `standard` or one in `terra-stable`, and require a separate SHA-bound result for each;
- finish the complete first-pass queue before taking any repair or regeneration item;
- route localized defects to the local-edit FIFO and structural or severe defects to the full-regeneration FIFO; neither may preempt unfinished first-pass pages;
- use the checker as an original-versus-edit comparison line whenever a local edit awaits verification;
- after one ImageGen request times out, disconnects, fails, or materially slows, abort and retry only that request; never permanently disable its generation line;
- enter `degraded-single` after the first abnormality, with one ImageGen request in flight while the checker continues;
- count one `stable completion` when an abnormal-page retry succeeds, a later page succeeds within normal latency, or its image passes integrity recording without service error or disconnect; one recorded page counts once even when it is a retry;
- after two consecutive stable completions in `standard`, automatically return to `dual-generation`; in `terra-stable`, return to `stable-single` after a successful retry;
- on recovery in `standard`, give the previously abnormal line one low- or medium-complexity unfinished first-pass page as a `recovery-probe`; let the other line continue the normal first-pass queue; never create a recovery probe in `terra-stable`;
- if that probe fails, return to `degraded-single` and clear the stable counter;
- after two consecutive abnormalities on one line, or an immediate post-recovery failure, keep extended backoff for two stable completions and then attempt recovery again;
- do not leave a usable generation line idle while unfinished first-pass pages remain unless service-wide rate limiting, complete network interruption, consecutive line failures, or the absence of a safe recovery-probe page requires it.

Latency definitions are fixed:

- `normal latency`: at most twice the median of the latest five successful requests or six minutes, whichever is greater;
- `material latency growth`: more than twice that recent median while the request still reports progress;
- `timeout`: more than ten minutes with no result and no progress signal.

The scheduler output is mandatory at the transitions above. Do not rerun it for unchanged state, commentary, preview rendering, or each individual result inside one Checker batch. ImageGen agents never mutate shared state. Checker returns compact batch results; the main agent serializes only the resulting `record-page` and `inspect-page` state commits.

## Persistent page manifest

Run `workflow-state.js start-pdf` with the packet file and page-version output directory. After each successful ImageGen call, pass the ImageGen-managed output path directly to `record-page --agent imagegen_a|imagegen_b --attempt initial|retry|local-edit|full-regenerate`; do not create an `incoming-slide-*` copy and do not wait for the batch. The command writes at most one task-local file for a new hash, records one integrity completion, and reruns the scheduler:

Before `record-page`, execute `validate-generated-page.js --image <generated-path> --min-width <generated-min-width> --min-height <generated-min-height> --delivery-width <delivery-width> --delivery-height <delivery-height> --ratio <packet-ratio> --ratio-tolerance <packet-ratio-tolerance> --record <geometry-record.json>`. Reject and regenerate only when ratio or minimum resolution fails. Preserve the accepted source raster byte-for-byte and pass that same `acceptedImage` plus its geometry record to `record-page`.

- slide number, class, system;
- original tool path and current immutable revision path;
- SHA-256, width, height, and ratio;
- generation start and completion timestamps and duration;
- retries, concurrency, batch, generation line, and attempt kind;
- updated completed and remaining counts.

Use only immutable revision names such as `slide-001-v001.png`. The page manifest points directly to the current revision; do not create a second unversioned `slide-001.png`. Preserve genuinely different original and edited revisions without re-encoding. If a new output SHA-256 already exists for that slide, reuse the existing revision path and create no file. If an `incoming-slide-*` staging file is nevertheless supplied from inside the output directory, consume it by move or delete it after hash reuse. Rollback changes the current manifest pointer and never copies the old bytes. A page counts as complete only after the referenced revision exists, is a valid PNG/JPEG, and its hash is recorded.

Record batch starts/completions, queueing, reconnects, disconnects, rate limits, timeouts, failures, material latency, text errors, drift, retries, system locking, packet construction, assembly, and outages with `record-event`. Attribute ImageGen runtime events with `--agent imagegen_a|imagegen_b`; use `--agent checker` for checker events. Every recorded event and every `inspect-page` completion reruns the scheduler. On interruption, pass the `pdf-resume` gate, validate existing files and hashes, skip complete pages, and generate only missing or explicitly rejected pages. Do not request visual approval again.

## Immediate page inspection and defect queue

Checker consumes rolling batches of up to four recorded pages in `standard` or one recorded page in `terra-stable` while generation continues elsewhere. It performs file-integrity checks, views the batch images in parallel when tooling permits, and compares every page only with its own production packet. Check exact copy, numbers, units, qualifications, clipping, legibility, safe bounds, obvious image defects, and the locked page system. Return one separate SHA-bound result per page in the same turn. Create a structured defect JSON whenever a result is not `pass`, then execute:

```text
node ../scripts/workflow-state.js inspect-page --state "<state.json>" --slide <n> --page-sha256 "<current-page-sha256>" --status <pass|repair-local|regenerate-full|upstream-fix|user-review> --agent "<agent-id>" --details "<findings>" [--defects "<defects.json>"] --evidence "<inspection completed>"
```

- `pass`: current page image is ready for assembly.
- `repair-local`: the defect is localized and the approved composition is worth preserving. Record type, severity, region, observed result, expected result, allowed changes, and elements to preserve.
- `regenerate-full`: layout, hierarchy, data, or the overall page is unreliable enough that a local edit cannot safely correct it.
- `upstream-fix`: the defect is systemic or repeated; correct the shared packet or locked system first, then resolve the fix and regenerate affected pages.
- `user-review`: keep the current page for the stage PDF and disclose it as a caution; the user decides whether to revise it.

Severity is a hard production threshold. Only `critical` defects enter `repair-local`, `regenerate-full`, `upstream-fix`, or an exceptional `user-review` path. Record `low`, `medium`, and `high` findings as ignored, normalize the inspection to `pass`, and do not enqueue repair, regeneration, shared-rule work, or an approval pause.

For a critical `repair-local`, execute `build-page-repair-packet.js` and pass its `sourceImagePath` through ImageGen `referenced_image_paths`. The prompt may alter only the recorded defect target. Do not redraw, restyle, or recompose the page. Record the result with `--attempt local-edit --repair-id <id>`.

The checker must view the original revision and edited revision together. It verifies that the defect is resolved and that all copy, layout, spacing, hierarchy, color, typography, icons, imagery, title, footer, page number, and chrome outside the target remain unchanged. Record `verify-repair --status accept|reject`. An accepted edit becomes the current inspected page. A rejected edit automatically restores the original; high/critical, structural, layout, or data defects enter full regeneration, while a localized low/medium defect becomes `user-review`. A local edit is never retried automatically.

When the same critical defect type appears on two pages in one page system, the state machine supersedes queued per-page local edits with an upstream fix. Correct the exact-copy policy, shared ImageGen wording, page-system rule, or other common cause; then execute `resolve-upstream-fix`. Affected pages enter the full-regeneration FIFO after the shared correction.

Re-recording a corrected page invalidates the older inspection because the SHA-256 changes. Inspect or compare the replacement immediately. Do not run an additional deck-wide visual pass.

## Preview and progress

Completed pages are immediately previewable from their stable paths. Render `pdf-production-status.js` only after a completed Checker batch, a failure/recovery transition, or final generation completion. Do not render or narrate unchanged per-page progress. Preview is not approval, does not pause generation, and is not proof of PDF completion. Never ask whether to continue.

The progress view exists only during page-image generation and is derived from workflow state and the manifest. It shows project, total, completed, remaining, percentage, current slides and batch, concurrency, elapsed time, estimated remaining time, retries, failures, and latest completed pages. ETA uses recent measured page or batch duration and is explicitly an estimate. If the interface cannot update dynamically, overwrite the same progress files after each page or batch. Do not claim an unverifiable background task. Keep progress overhead lightweight and out of the final PDF.

## Image generation boundary

Every slide remains one complete ImageGen-generated image at the approved ratio, normally 16:9. Preserve the source raster byte-for-byte. During PDF assembly, embed the entire validated raster into the locked delivery page box without crop, padding, overlay, redraw, retouch, or source re-encoding. Do not use Python, PIL, SVG, HTML, Canvas, matplotlib, PowerPoint shapes, screenshots, or code-drawn slide artwork. Correct content defects through ImageGen editing or regeneration.

## Assembly lock and performance record

Enter assembly only when `production-scheduler.js` reports `assemblyReady:true`. From that moment, do not call an image-view tool, PDF visual renderer, visual-consistency validator, or any other visual inspection path.

The final consistency check is not a second independent page review. Page content, copy, layout, typography, repair quality, and visual quality were already decided by the SHA-bound Checker results before assembly. At assembly lock, verify only that those exact approved current revisions—including every accepted critical repair—are assembled unchanged and in order, and that PDF export introduced no technical integrity failure detectable from metadata and provenance.

1. read only the manifest and file metadata;
2. sort current revision paths by recorded slide number;
3. run `assemble-image-pdf.js`;
4. require no missing, duplicate, out-of-order, hash-mismatched, ratio-mismatched, dimension-mismatched, or corrupt page, and verify that each accepted repair's current revision SHA-256 is the one referenced by the assembly record; require every page to equal the locked delivery geometry with zero assembly tolerance;
5. keep one untouched source image as the only visible layer on each PDF page;
6. write the assembly record and record the PDF in workflow state;
7. run `pdf-performance-report.js`;
8. require `pdf-completion` and `pdf-presentation`.

Do not reopen, render, screenshot, or visually review the PDF before presenting it. Do not repeat content, layout, typography, or aesthetic inspection at this stage. If a technical mismatch appears, stop delivery and return only the affected page or assembly input to the relevant production step; after correction, re-establish assembly readiness and repeat the technical assembly checks without restarting a deck-wide visual review. The PDF is the stage review artifact; the user owns the visual revision decision and may request page-specific regeneration afterward.

Present the complete PDF once under the validated numeric-entity `PDF审阅稿` heading. A partial batch, anchor, preview, or progress artifact can never be a final response or formal approval artifact. Leave the state at `pdf_generated` until the next user turn confirms that the PDF was actually displayed. PDF production ends here; only the exact approved PDF may proceed through the controlled workbench handoff in `selective-handoff.md`. Never generate PPTX directly in this skill.

## Script reporting

At delivery list only scripts actually executed and state their completed roles. The normal production set is `build-imagegen-packets.js`, `production-scheduler.js`, `workflow-state.js`, `validate-workflow-gate.js`, `pdf-production-status.js`, `assemble-image-pdf.js`, and `pdf-performance-report.js`. Include `build-page-repair-packet.js` only when it was actually used. Do not list inspected-only scripts.
