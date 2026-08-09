# Presentation-Type Confirmation Fast Path

Use this reference for the first approval gate after the one-time indexed input scan has stored complete validated source content and returned compact metadata plus presentation-type candidate lines. Do not open the full source index or load narrative, storyboard, visual-direction, or PDF-production references until presentation type is approved.

## One-pass input scan

- Use only the indexed scan's compact metadata and candidate lines. Do not process every source paragraph at this gate.
- Use only the original request, explicit audience/occasion/use, compact file metrics, and the returned candidate lines. The type gate must not read `sources[*].content`, headings, evidence candidates, or any other full-cache field.
- Separate explicit facts from reasonable working assumptions. State only an assumption that materially affects the type choice.
- Do not design the narrative, slide sequence, page-by-page copy, visual direction, or production plan at this gate.
- After approval, derive the bounded narrative context from the stored machine source cache. Complete the full production index only after narrative approval. Do not reread unchanged source files unless the index records an unresolved conflict or location.

## Type selection

Before using document-derived signals, execute:

`node ../scripts/resolve-presentation-type.js --request "<original user request>" --output "<project>-type-resolution.json"`

Apply its result as follows:

- `explicit-user-direction`: use `selectedType` as the primary type. Do not rerank it from source content or substitute what seems more persuasive.
- `explicit-conflict`: ask only which explicitly named type is primary.
- `user-requested-recommendation` or `no-explicit-direction`: use the source candidates and metadata to recommend a type.

Choose one primary type and at most one useful secondary type:

| Infographic label | Internal type | Selection signal |
|---|---|---|
| 演讲型 | Speaker-led | Live delivery and presenter-controlled attention |
| 阅读型 | Reading-led | Independent reading and self-explanatory pages |
| 管理汇报型 | Management review | Status, gaps, risks, actions, owners, timing, and decisions |
| 营销提案型 | Persuasive | Audience value, proof, perception change, and next action |

Let the final consumption mode determine the primary type. Use a secondary type only to adjust local rhythm or detail without weakening the primary type.

When the user explicitly names, favors, or clearly describes a presentation type, use that type as the selection anchor. Do not independently rerank the four types, replace the user's choice, or present competing recommendations. Extend the supplied type into the required page-design effects, tradeoffs, and execution controls. Mention a conflict only when the requested type is materially incompatible with another explicit requirement.

Use these intent mappings before material interpretation:

| User wording or purpose | Required primary type |
|---|---|
| `产品汇报型`, `产品汇报`, `用于汇报` | `管理汇报型` |
| `项目汇报`, `工作汇报`, `经营汇报`, `业务汇报`, `技术汇报`, `方案汇报` | `管理汇报型` |
| `管理层汇报`, `领导汇报`, `决策汇报`, `评审汇报`, `复盘汇报` | `管理汇报型` |
| `营销提案`, `销售提案`, `商务提案`, `招商推介`, `品牌推广` | `营销提案型` |
| `独立阅读`, `会后阅读`, `文档型PPT`, `手册型`, `白皮书型` | `阅读型` |
| `现场演讲`, `主题演讲`, `大会演讲` | `演讲型` |

- The word `汇报` is a management-review signal unless the user explicitly names another one of the four types as primary.
- Product, customer, value, solution, or persuasion content inside the source document does not convert an explicitly requested report into `营销提案型`.
- When the user supplied the primary type, do not add a secondary type unless the user also specified one.
- Autonomous recommendation is permitted only when the user asks what fits, says they do not know, delegates the choice, or gives no clear type or purpose.

## Fixed asset action

1. Resolve `../assets/Infographic of 4 Types of PowerPoint Design Features.png` relative to this skill and verify it is readable.
2. Treat the bundled asset as prevalidated. Do not open it with an image-inspection tool during a normal first gate; inspect it only when the file is missing, replaced, unreadable, or fails to render.
3. In the final response, render the image itself on its own Markdown line:
   `![四类PPT设计逻辑](<normalized-absolute-path-with-forward-slashes>)`
4. Never use Windows backslashes, `file://`, a relative path, a clickable file link, a code fence, raw image syntax, or a printed filesystem path as a substitute for the visible image.
5. If the final response cannot render the image, report the blocker and do not request approval.

## Fixed final-response contract

Put the complete first-gate decision packet in the final response; commentary and tool previews do not count.

1. Render the infographic.
2. Add one section whose rendered title is `推荐类型`. To prevent encoding drift, emit this exact ASCII Markdown source line:
   `## &#25512;&#33616;&#31867;&#22411;`
3. In that section, state:
   - primary type and optional secondary type;
   - audience;
   - occasion;
   - consumption mode;
   - page-design effects covering density, copy depth, headline directness, charts and evidence, presenter dependence, notes or appendices, decision requests, and calls to action;
   - only necessary duration, ratio, or delivery constraints that materially affect the type decision;
   - principal tradeoff and necessary control.
4. Do not list or explain all four types, add a separate recommendation summary or recommendation-reasons section, or include output formats.
   When the type came from explicit user direction, label it as the user's mapped type rather than the agent's independent recommendation.
5. End with a specific request for the user to approve or revise the recommended type, then pause.

## Bounded first-gate check

Before sending, check only:

- the infographic is embedded as visible image content in the final response;
- the `推荐类型` section contains every required confirmation field;
- the recommendation follows the user's explicit type direction when supplied; otherwise it follows the extracted consumption mode and decision intent;
- explicit reporting language was not overridden by persuasive source content;
- the final response is self-contained and ends with the exact decision requested.

Write the complete final-response draft as UTF-8 Markdown, execute:

`node ../scripts/validate-approval-output.js --file "<draft.md>" --stage type --type-resolution "<project>-type-resolution.json"`

The validator must reject an explicit-direction draft that omits the mapped type or introduces another unrequested type. Send the draft only after validation succeeds. Copy the validated heading source exactly; do not retype, decode, or transform it after validation.

Do not run the full-deck QA checklist at this gate.
