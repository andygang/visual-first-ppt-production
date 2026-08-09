# Workflow Gates

## Production-route gate

Resolve this gate after visual-direction approval and before any page generation.

- Explicit native editable PowerPoint request: record `native_ppt` with `resolutionSource=explicit-user`.
- Explicit Visual-First, PDF review, or Selective Editable request: record `visual_pdf_selective` with `resolutionSource=explicit-user`.
- No route instruction: use `visual_pdf_selective` with `resolutionSource=default` and continue without another approval request.
- Lock the route at the first production command.

On `native_ppt`, require the `native-production` gate, compile the approved storyboard visual contract into DeckJob, generate only atomic image assets, build and render the PPTX, run structural and visual audits, then present the PPTX for explicit acceptance. `native_approved` is terminal for this branch.

Follow these gates in order. Keep approved decisions unless a later requested change affects them. The initial presentation-type gate uses `type-confirmation-fast-path.md` before this file is loaded.

Before presenting any later gate, read `approval-output.md`. Put the complete decision packet in the final response of the turn so it remains visible when commentary, tool calls, and processing traces are collapsed.

Use `workflow-state-machine.md`, `../scripts/workflow-state.js`, and `../scripts/validate-workflow-gate.js` as executable enforcement. A stage is not approved until its state transition succeeds.

At every gate, first check for an explicit user-specified type, narrative, visual style, emphasis, structure, density, or other direction. Treat it as the gate's design anchor and extend it; do not restart selection or replace it with a new recommendation. Keep the approval transition, but make confirmation concise and centered on the supplied direction.

## 1. Inspect inputs

- Confirm readable source material, output location, requested deliverables, and safety boundaries.
- Separate source facts, reproducible deductions, assumptions, and missing information. Never invent evidence.

## 2. Approve presentation type

- Use `type-confirmation-fast-path.md` for the initial type gate or whenever the user explicitly reopens the type decision.
- Execute `../scripts/resolve-presentation-type.js` on the original user request before considering material-derived signals.
- If the user already specified the type or a clear usage direction, adopt its deterministic mapping and describe its page-design consequences without reranking or debating alternatives. In particular, product/reporting language maps to `管理汇报型`, not `营销提案型`.
- Recommend autonomously only when the resolver reports uncertainty or no explicit direction.

## 3. Approve narrative

- Read `source-index-requirements.md` and `narrative-logics.md`.
- Build and open the bounded narrative context; do not open the full machine source cache.
- Carry forward the approved type settings in one line; do not rerank or repeat audience, occasion, duration, density, and limitations sections.
- Follow the fast or standard narrative path defined in `narrative-logics.md`.
- Follow `approval-output.md` for the complete approval packet, fixed heading, validation, and pause.

## 4. Approve content structure

- Complete the full production index defined in `source-index-requirements.md`.
- Read `content-storyboard-requirements.md`.
- Use the approved narrative and full production index; do not reread unchanged original inputs.
- Propose the total slide count, page sequence, each page's job, evidence, exclusions, placeholders, and data limitations.
- As the output of this same stage, create one complete UTF-8 Markdown content-storyboard document in a single generation pass. Include a page inventory and a machine-readable shared page-template catalog when repeated structures justify one. Use exactly three main sections for every slide: `页面定义`, `布局线框`, and `页面最终文案`. Use compact key-value syntax and shallow headings while preserving every slide's objective, key takeaway, selected template or layout, reading order, full audience-facing copy hierarchy, primary presentation method, required data, and material cautions.
- Use shared templates only to remove repeated structural prose. Keep every slide's unique copy, data, labels, sources, qualifications, and exceptions on that slide, and expand every referenced template into a complete self-contained production packet before ImageGen generation.
- Remove duplicated descriptions across objectives, titles, region lists, wireframes, rationales, sources, and alternatives. Keep a rationale only when needed and a fallback only when essential data or assets are unavailable.
- Apply the density guardrails before approval. Split or simplify overloaded pages rather than shrinking text or combining multiple dense structures.
- Make the document function as an uncolored, unstyled text PPT rather than a plain copy manuscript.
- Execute the validated `../scripts/validate-storyboard.js` on the complete document, correct errors, and review warnings before presentation.
- Follow `approval-output.md` to present and validate the page-structure summary and storyboard document, then obtain explicit approval before visual exploration.

## 5. Approve visual direction

- Read `visual-style-brief.md`.
- If the user explicitly designates a specific image in the current gate as the visual reference to follow, execute `approve-visual-reference`, skip the remaining confirmation bullets in this section, and continue directly to complete PDF production. Do not re-display the image or output another visual recommendation.
- Do not activate this fast path for a merely attached image, logo, source illustration, or generic asset without an explicit visual-reference instruction.
- Analyze the approved presentation type, narrative, audience, content density, and brand constraints.
- If the user supplied a visual style or style tendency, adopt it as the primary direction and extend it into production rules. Otherwise recommend one primary visual style and at most one supporting style from the bundled reference catalog.
- Put the concise recommendation, reasons, key visual characteristics, and any decision-relevant caution beneath the fixed ASCII source heading that renders as `视觉方向`.
- Output the separate fixed ASCII source heading that renders as `风格参考`.
- After both style-reference images, output the fixed ASCII source heading that renders as `制作方式`. Explain the default `visual_pdf_selective` execution and the optional `native_ppt` execution, including their next step, resulting artifact, and the exact reply pattern that selects each route.
- Read `local-asset-display.md`. Directly below that heading, resolve and render `../assets/call_RY3W5.png` followed by `../assets/call_YONHft.png`; do not give the images separate headings or group titles.
- Validate the complete final-response draft with `../scripts/validate-approval-output.js --stage visual`; all three fixed headings must appear exactly once and both executable production routes must be present.
- Do not generate a new three-direction composite, style comparison, or sample page for this approval stage.
- Only after both bundled reference images are visible, ask the user to approve the recommended direction or name a different style from the reference catalog.
- A printed path, clickable file link, or raw Markdown image tag does not satisfy either image-visibility gate.
- Treat approval of the selected direction without a named route as authorization to generate the complete PDF review artifact. Treat explicit selection of the native route in the same approval as authorization to enter Native PowerPoint Studio production.

## 6. Generate and present the PDF review artifact

- Require a successful `pdf-production` executable gate before entering this stage.
- Read `pdf-production-requirements.md`.
- Use the approved content storyboard as the slide-count, page-order, structure, presentation-method, and wording source of truth.
- Before generating full pages, lock the bookend, standard, and chapter systems required by `pdf-production-requirements.md`. Directory and content share the standard background master; cover and closing share the bookend system.
- Execute the validated `../scripts/build-imagegen-packets.js` to create complete self-contained prompts and the generation plan.
- Execute `../scripts/workflow-state.js start-pdf` with the exact storyboard slide count, packet path, and stable page-output directory before the first ImageGen call. This enters the locked `pdf_production` state.
- Use `production-scheduler.js`: no more than two agents generate images, while one available agent inspects completed pages. Dynamically reassign roles as queues change, but never exceed two ImageGen calls in flight.
- Execute `../scripts/workflow-state.js record-page` after every successful page. Continue immediately to the next missing page or batch; do not display an anchor as an approval artifact or request confirmation.
- Record one SHA-bound `inspect-page` result for every current page image before assembly. Checker consumes ready pages in rolling batches of up to four while both usable ImageGen lines continue first-pass generation. Queue defects at the regeneration tail behind all unfinished first-pass pages.
- If a later turn begins in `pdf_production`, execute the `pdf-resume` gate and continue missing pages without reapproval.
- Assemble the original generated images in approved order into one complete image-only PDF, one image per page, without overlays or content changes.
- When the scheduler reports `assemblyReady:true`, stop all image viewing and visual analysis. Do not repeat page-content, layout, typography, or aesthetic review. Sort by recorded slide number, execute the assembly script with `--record`, and use only page count, order, current-revision hashes, accepted-repair provenance, dimensions, ratio, source provenance, and file integrity to validate the PDF. If a technical check fails, return only the affected scope to production and do not restart a deck-wide visual review.
- Do not send a final response while `pdf-completion` fails. Use commentary for progress and continue tool calls in the same turn.
- Present the PDF once with a concise summary of completed work, key choices, completed preflight, and material cautions beneath the fixed ASCII source heading that renders as `PDF审阅稿`.
- Validate the complete final-response draft with `../scripts/validate-approval-output.js --stage pdf` before presentation.
- Pause for the user's decision only after the complete PDF has been presented.
- Never infer a gate decision. If the current gate lacks an explicit user decision, remain paused and ask only for that decision.

## 7. Human PDF review gate

- At the beginning of the next user turn after PDF display, record `pdf_presented`.
- Treat the user as the decision maker for revisions.
- When the user requests changes, execute the controlled PDF reopen transition, revise only the specified scope, regenerate the PDF, and present the updated artifact concisely.
- When the user accepts the PDF, follow `selective-handoff.md`: record approval of the exact PDF path and SHA-256, then start and complete the Selective Editable PPT import in the same turn.
- Remain paused only while the user is deciding whether to accept the PDF or request revisions.
- Do not create a direct PPTX-production stage; `handoff_complete` is the terminal state.
