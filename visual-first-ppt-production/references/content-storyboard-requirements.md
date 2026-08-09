# Content Storyboard Requirements

Create the complete content storyboard in one generation pass from the approved narrative and task-local full production index. It is the authoritative structural and wording blueprint for the final PDF artifact. Do not reread unchanged original inputs.

## Intended form

- Create one UTF-8 Markdown document named `<project-name>-content-storyboard.md` unless the user specifies another document format.
- Make it read like an uncolored, unstyled text PPT: define slide boundaries, hierarchy, layout, reading order, presentation methods, and final copy without choosing colors, fonts, decoration, or final visual styling.
- Preserve all information required to generate every slide. Compact the representation and formatting, not the slide's information capacity.
- Use shallow headings, compact key-value lists, tables, and simple text wireframes. Minimize blank lines and repeated structural prose.
- Include every slide exactly once and in approved order.
- Keep it complete but non-redundant. Do not repeat the same statement across objective, takeaway, title, subtitle, supporting copy, layout description, rationale, and notes unless the repetition is intentional audience-facing copy.

## Presentation overview

State prominently:

- presentation title, audience, and use context;
- approved presentation type and narrative;
- total number of PPT slides;
- aspect ratio, expected duration, and date scope;
- terminology, units, and source conventions;
- default source, qualification, footer, and page-number conventions that apply across the deck;
- a page inventory table with slide number, page title, page role, content type, recommended presentation method, and key conclusion.

## Mandatory deck topology

Build the chapter map before writing individual slides. The default structure is mandatory:

```text
Slide 01 cover
Slide 02 directory
Chapter 01 divider
Chapter 01 content page(s)
Chapter 02 divider
Chapter 02 content page(s)
...
Final slide closing
```

- Include exactly one cover, one directory, and one closing page.
- Place the cover at slide 1, the directory at slide 2, and the closing page last.
- Include at least one chapter divider and at least one content page in every chapter.
- Number chapters sequentially from 1 without gaps or duplicates.
- Make the directory list every chapter once in the exact same number, name, and order as the chapter dividers.
- Place each chapter divider immediately before that chapter's first content page.
- Assign every content or special page to the immediately preceding active chapter. Do not place content before the first chapter divider.
- Do not insert an empty or orphan chapter divider, and do not omit a divider for a directory chapter.
- Use at least five slides so the structural skeleton remains meaningful.

## Shared page templates

- Add a compact shared-template catalog after the overview when two or more slides genuinely reuse the same page system.
- Give each template a plain-language semantic name that describes the visible structure or communication role, such as `左右证据页`, `流程机制页`, or `大数字解释页`.
- Never use abstract codes such as `T1`, `T2`, `P1`, `L1`, or `模板1` anywhere in the storyboard or production packet.
- For each template, state its semantic name, applicable page class, layout geometry, reading order, fixed regions, and reusable constraints.
- Keep slide-specific copy, data, labels, sources, qualifications, and exceptions on the individual slide. Never move unique slide information into a generic template.
- A slide may reference a template by its exact semantic name in `页面定义`, but it must not say only “同上”“沿用上一页” or otherwise depend on another slide.
- Template references reduce repetition inside the document only. Before ImageGen generation, resolve and expand the referenced template into the slide's complete self-contained production packet.
- Use this machine-readable template form:

```markdown
### 左右证据页
- 适用页面：...
- 布局：...
- 阅读顺序：...
- 固定区域：...
- 共用约束：...
```

## Per-slide schema

Use exactly the following three main sections for every slide. Omit optional fields when they do not apply; do not create a separate heading for each field:

````markdown
# Slide 01｜页面角色或短标识

## 页面定义
- 页面类别：封面／目录／章节／内容／结束
- 目录章节：01｜章节名称；02｜章节名称（目录页必填）
- 章节编号：01（章节页必填）
- 章节名称：章节名称（章节页必填）
- 所属章节：01｜章节名称（内容页和特殊页必填）
- 目的：本页必须完成的内部制作目标
- 核心结论：观众应保留的一条结论，不照抄标题
- 页面模板：左右证据页（如适用）
- 布局：标题＋正文／左右／上下／图表＋解读／卡片／其他
- 阅读顺序：1 → 2 → 3
- 内容类型：比较／趋势／构成／分布／流程／时间／层级／地理／因果／单个关键数字／多维方案评估
- 主呈现：选定的图表、图示、卡片、表格或数字处理
- 辅助呈现：仅在确实改善理解时填写
- 所需数据：维度、指标、单位、类别、日期、地点或关系
- 本页约束：缺失信息、密度风险、来源要求、解释边界、禁止推断或获批例外

## 布局线框
```text
[标题区]
[主内容区] [辅助内容区]
[来源／限定／页脚区]
```

## 页面最终文案
- 标题：最终标题
- 副标题：最终副标题（如适用）
- 眉题／标签：最终可见文案（如适用）
- 正文：
  - 区块A｜区块标题：最终段落、要点、步骤或关键陈述
  - 区块B｜区块标题：最终段落、要点、步骤或关键陈述
- 图表／图示文案：标题、坐标轴、图例、系列名、节点、连线、表头、数据标签、单位、标注与解释
- 关键数字与单位：全部最终可见数字及其口径
- 来源与限定：仅填写本页可见或本页特殊的来源、范围、假设、定义、估算与限制
- 页脚／行动文案：页码例外、网址、联系方式或行动号召
````

Formatting rules:

- Keep exactly three level-two headings per slide: `页面定义`, `布局线框`, and `页面最终文案`.
- Put field names and values on the same bullet line. Do not create separate `### 标题`, `### 副标题`, `### 正文`, `### 呈现方式`, or `### 注意事项` sections.
- Avoid blank lines between a field label and its value. Use nested bullets only when they expose actual copy hierarchy.
- Keep the exact complete audience-facing copy, data, labels, units, qualifications, and constraints for each slide. Compact formatting must never abbreviate, summarize away, or omit required information.
- Reuse a shared template only for genuinely repeated geometry and reading logic. A semantic template name never replaces a slide's unique copy or data.
- Keep `页面类别` explicit because the production-packet script uses it to select the correct visual system and generation wave.
- Use `目录章节`, `章节编号`, `章节名称`, and `所属章节` exactly as specified. They form the executable chapter map; do not express chapter ownership only in prose or titles.

## Executable visual contract

Keep the three-section slide schema. Put the following machine-readable fields inside `页面定义`; do not add a fourth slide section.

- `视觉策略`: one of `image-led`, `diagram-led`, `data-led`, `smartart-led`, `text-led`, or `hybrid`.
- `主视觉对象`: one primary object type: `image`, `native-diagram`, `smartart`, `chart`, `table`, `metric-cards`, or `none`.
- `视觉语法`: for `native-diagram`, `smartart`, or `hybrid`, select one executable grammar such as `process`, `feedback-loop`, `layered-architecture`, `capability-map`, or `deployment-topology`.
- `关系模型`: for relation-bearing pages, encode stable nodes and directed edges as `nodes=n1:标签:角色|n2:标签:角色;edges=n1>n2:data-flow`. Use role `core` for the central node of a capability map.
- `原生对象`: list the text, shape, connector, table, chart, icon, and editable-label responsibilities that must remain native.
- `禁止回退`: state what production must not substitute, especially `不得用通用文字卡填满图片区域` and `不得把可重建表格、标签、箭头或图示嵌入图片`.

When a slide uses an image, add one compact `图片槽位` line per image using:

```text
- 图片槽位：IMG-S07-WORKSTATION｜角色=解释型｜位置=左侧56%｜比例=4:3｜来源=user-photo>approved-library>imagegen｜AI=允许但不得作为技术证据｜构图=主体中左、右上留标注空间｜缺失回退=named-placeholder
```

The image role must be `氛围型`, `解释型`, or `证据型`. Evidence images must use `AI=禁止`. Every slot must state position, occupied proportion, aspect ratio, source policy, AI policy, composition, and missing-asset fallback. A missing evidence image remains a named placeholder; never replace it with a generic text-card layout.

When a slide uses SmartArt, add:

```text
- SmartArt计划：FLOW-S14-FREEZE｜语义=sequential-process｜节点=三档试板>标称首件>WPS冻结｜首选布局=Basic Process/基本流程｜强调=WPS冻结｜回退=native-shapes-and-connectors
```

Use SmartArt only for sequence, hierarchy, cycle, or relationship semantics with three to seven stable nodes. Use native engineering diagrams instead for spatial boundaries, welding paths, equipment positions, dimensional drawings, parameter matrices, and defect cross-sections.

When a slide uses a native engineering diagram, always add `视觉语法` and `关系模型`. Keep the relation model semantic and independent of coordinates; Native PowerPoint Studio selects the approved page recipe and compiles it into editable shapes and connectors.

Treat the visual contract as executable production intent shared by both routes:

- Visual-First expands it into complete-slide ImageGen packets.
- Native PowerPoint compiles it into DeckJob page intent, asset slots, and editable objects.
- Neither route may reinterpret approved copy, slide count, page order, or the declared primary presentation method.

## Non-redundancy rules

- Use the page inventory for global review; do not copy inventory descriptions into every slide section unless they become audience-facing copy.
- Keep the objective and production metadata compact inside `页面定义`. Do not duplicate the objective as the title, key takeaway, and supporting statement.
- Use one text wireframe plus reading order. Do not also provide a prose content-region list that restates the same geometry.
- Do not restate the layout skeleton in the presentation-method rationale.
- Do not include both a selected layout and mutually exclusive alternative layouts when all required data and assets are available.
- Put genuinely repeated structures in the shared-template catalog. Each page must still contain its exact unique copy, data, labels, sources, qualifications, and exceptions.
- Define default source, qualification, footer, terminology, unit, and page-number rules once in the overview. Repeat them per slide only when they are visible, vary, or require a slide-specific qualification.

## Density guardrails

- Give each slide one communication question, one key takeaway, and one primary presentation method.
- Prefer a conclusion-style Chinese title that fits on one or two planned lines. Shorten or insert an intentional line break when a title becomes difficult to scan.
- For a standard content slide, target roughly 180-350 visible Chinese characters, three to five primary content blocks, and no more than eight distinct text groups. Exceed this only when the approved reading-led or management-review type genuinely requires it.
- For a cover or chapter page, keep visible copy minimal: title, optional subtitle, one short proposition, and only essential labels or numbers.
- Use one dense structure per slide. Do not combine a large comparison matrix, a second card system, long explanatory paragraphs, and multiple callouts on the same page.
- Keep comparison tables to concise labels. Prefer no more than five total columns and five body rows; split or simplify when the table needs longer sentences.
- If visible copy substantially exceeds the density target, or a page requires two competing visual centers, split it into two slides, move secondary detail to notes or an appendix, or reduce the secondary content.
- Never solve overload by shrinking text, removing necessary qualifications, or allowing ImageGen to choose which approved content to omit.

## Presentation-method routing

Choose the form from the communication question and data relationship:

| Content type | Recommended presentation methods |
|---|---|
| Comparison | Column chart, horizontal bar chart, or comparison cards |
| Trend | Line chart or area chart |
| Composition | Stacked chart, or a donut chart for a limited number of mutually exclusive categories |
| Distribution | Histogram or scatter plot |
| Process | Flowchart or stage arrows |
| Time | Timeline or Gantt chart |
| Hierarchy | Tree structure or layered diagram |
| Geography | Map |
| Causality | Causal chain or problem tree |
| Single key number | Large number plus explanation |
| Multidimensional solution evaluation | Comparison table or scoring matrix |

## Selection rules

- Choose one primary presentation method per slide; add a supporting method only when it improves interpretation.
- For every quantitative chart, state the question, dimensions, measures, units, time range, and source.
- Use a line or area chart only when sequence or continuous time is meaningful.
- Use a donut chart only for a small set of mutually exclusive categories that form a meaningful whole.
- Use comparison cards or a structured text layout when valid chart data is unavailable. Never invent data to fill a visual form.
- Write the actual final audience-facing copy, not placeholders such as “add chart here.”
- Mark missing facts precisely, for example `[待确认：2026年目标值；负责人：销售运营]`.
- Distinguish sourced facts, calculations, estimates, assumptions, and proposed language.
- Keep copy concise enough for the approved presentation type while preserving evidence and necessary qualifications.
- Include a fallback only when required data or assets are unavailable. Do not add a routine fallback to every slide.
- Resolve mutually exclusive layout options before approval; the approved storyboard should describe one production direction per slide.

## Pre-approval text checks

- Immediately after the one-pass storyboard generation, execute `../scripts/validate-storyboard.js --storyboard "<path>" --expected-slides <n> --visual-contract`.
- Use its JSON result to check slide count, sequential numbering, the exact three-section structure, required fields, mandatory cover-directory-chapter-content-closing topology, chapter ownership, page classes, density, duplicate titles, and repeated audience-facing lines.
- Correct reported errors before approval. Review warnings without automatically reducing approved information capacity.
- Perform one concise semantic check only for source meaning, qualified numbers, unsupported claims, and syntactic completeness; do not manually repeat the script's mechanical checks.

## Approval and change control

- Present the page-structure summary and content-storyboard document together beneath the exact ASCII source heading `## &#20869;&#23481;&#32467;&#26500;`, which renders as `内容结构`.
- Save the complete UTF-8 final-response draft and execute `node ../scripts/validate-approval-output.js --file "<draft.md>" --stage storyboard`. Send only a passing draft and do not retype or transform its heading afterward.
- After approval, treat the storyboard as the source of truth for slide count, order, content structure, layout skeleton, presentation method, and wording.
- When content or structure changes later, update the storyboard first, record the affected slides, and propagate the approved change to the PDF.
