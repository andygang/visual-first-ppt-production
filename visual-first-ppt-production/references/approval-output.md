# Approval Output

Use these rules for every approval gate: presentation type, narrative, content structure, visual direction, and complete PDF review.

1. Use commentary only for brief progress updates, assumptions, and tool activity.
2. Put the complete decision packet in the final response of the turn. The final response must contain every item the user needs to approve the stage.
3. Include the completed-stage summary, recommendation or alternatives, decision-relevant reasons, key choices, material cautions, embedded reference images or artifact links, and the exact approval question as applicable to that gate.
4. Repeat any decision-relevant content first shown in commentary or a tool result in the final response. A tool preview is validation evidence, not the user-facing approval packet.
5. Embed required images again in the final response using `local-asset-display.md`. An image visible only inside tool activity or the collapsible processing area does not satisfy an approval gate.
6. Make the final response self-contained when all commentary and tool activity are collapsed.
7. Do not say “confirm the above,” “as shown above,” “approve the previous content,” or otherwise depend on content outside the final response.
8. Do not place the approval question in a one-line final response after presenting the real decision material in commentary.
9. End the final response with a specific approval request, then pause for the user's explicit decision.

For the PDF review gate, the specific final question must state that approval will immediately open Selective Editable PPT and automatically import this exact PDF. The validated PDF response must use wording equivalent to:

> 请确认这份 PDF 是否通过；如果确认，我将立即打开 Selective Editable PPT 工作台，并把这份已确认的 PDF 自动导入工作台。

The later approval is bound to the displayed PDF path and SHA-256; it cannot be inherited from another gate or PDF version. Handoff details are authoritative in `selective-handoff.md`.

When the user has already supplied a clear type, style, narrative, or other direction, treat it as the adopted design anchor. The approval packet should show the resulting execution choices, not a fresh selection exercise. Do not introduce competing alternatives or recommendation reasoning unless the user requested options. This preserves user direction while retaining the explicit workflow gate.

The visual-direction approval packet is omitted entirely when the user explicitly designates a specific image during that gate as the reference to follow. Record the reference through `approve-visual-reference` and continue directly to PDF production without a recommendation, repeated image, bundled style sheets, headings, or approval question.

## Narrative approval packet

When the user supplied the narrative direction, include:

- one line: `沿用已批准设定：<type>；<audience/occasion/reading mode/density in compact form>`;
- adopted narrative and its 3–6-stage causal chain;
- goal, decision request, and call to action;
- decisive evidence with indexed source locations;
- major limitations and unsupported claims;
- execution emphasis, de-emphasis, and approximate section allocation;
- one explicit request to approve or revise this narrative.

Do not include alternative narratives on this fast path.

When the user did not supply a narrative direction, include:

- one line carrying forward the approved type/audience/occasion/reading mode/density;
- one compact comparison table containing 2–4 genuinely different evidence-supported causal narratives;
- the recommended option first;
- each option's causal chain, emphasis, tradeoff, approximate section allocation, and indexed evidence fit;
- one explicit request to approve, revise, combine, or select a narrative.

Do not include a page inventory, slide titles, page-by-page copy, visual direction, or full production-index inventory in either narrative packet.
Do not restate separate audience, occasion, duration, page-count, aspect-ratio, and constraints sections already approved at the type gate.

Keep script execution and reused-artifact provenance in task-local logs, workflow state, or machine evidence. Do not include `Scripts used`, reused-artifact lists, script filenames, cache/index/hydration details, or equivalent implementation traces in an approval packet unless the user explicitly requests diagnostic or implementation details. This does not relax any execution or validation requirement.

## Fixed user-facing stage headings

Use the following exact ASCII Markdown source lines. They render as the required Chinese headings while avoiding direct non-ASCII heading text being damaged by a later response-transcoding step.

| Stage | Rendered heading | Exact source line |
|---|---|---|
| Presentation type | `推荐类型` | `## &#25512;&#33616;&#31867;&#22411;` |
| Narrative | `叙事逻辑` | `## &#21465;&#20107;&#36923;&#36753;` |
| Content storyboard | `内容结构` | `## &#20869;&#23481;&#32467;&#26500;` |
| Visual direction | `视觉方向` | `## &#35270;&#35273;&#26041;&#21521;` |
| Visual references | `风格参考` | `## &#39118;&#26684;&#21442;&#32771;` |
| Production method | `制作方式` | `## &#21046;&#20316;&#26041;&#24335;` |
| PDF review delivery | `PDF审阅稿` | `## PDF&#23457;&#38405;&#31295;` |

- The visual-direction response must contain the `视觉方向`, `风格参考`, and `制作方式` headings exactly once.
- Beneath `制作方式`, show both routes in operational language: `visual_pdf_selective` is the default complete-slide ImageGen PDF review followed by Selective Editable PPT import; `native_ppt` uses Native PowerPoint Studio to compile the approved storyboard into a native editable PPTX without first generating a full-slide PDF.
- End with concrete route-selection replies. `确认视觉方向` selects the default route; `确认视觉方向，使用原生可编辑 PowerPoint` selects the native route. Equivalent unambiguous wording is allowed.
- Every other listed stage must contain its one required heading exactly once.
- Do not add a second competing main heading for a stage.
- Direct Chinese, partially decoded, mixed Chinese/entity, replacement-character, missing, and duplicate fixed headings are invalid. This restriction applies only to the six fixed approval headings; ordinary Chinese body text and non-fixed content remain unchanged.

## Immutable validated-response handoff

This section is the authoritative rule for the file that is actually sent:

1. Generate the complete final response once and save it as a UTF-8 Markdown file.
2. Execute `node ../scripts/validate-approval-output.js --file "<final-response.md>" --stage <type|narrative|storyboard|visual|pdf>` against that complete file. For `type`, also pass `--type-resolution "<resolution.json>"`. For `pdf`, also pass `--state "<workflow-state.json>"`; the validator must verify `pdf-completion`.
3. Send only the exact contents of the passing file. Preserve every fixed heading as its validated ASCII numeric-entity source.
4. Do not retype, regenerate, decode, translate, normalize, transcode, replace, or reconstruct a fixed heading or the final response after validation.
5. If any byte of the response file changes after validation, save the changed complete response and run validation again before sending.
6. Never create a second, unvalidated final response from the validated file.

Before sending an approval-stage final response, mentally collapse all processing activity. If the remaining final response does not contain the complete decision packet, move or repeat the missing content into the final response.
