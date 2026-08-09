#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const {
  fieldValue,
  isAbstractTemplateCode,
  normalizeTemplateName,
  pageClassFromSlide,
  parseStoryboard,
  splitH2Sections,
  templateNameFromSlide,
  validateStoryboardTopology,
  visibleCharacterCount,
} = require("./lib/storyboard");

const PAGE_SYSTEMS = {
  cover: "bookend",
  closing: "bookend",
  directory: "standard",
  content: "standard",
  chapter: "chapter",
  special: "special",
};

const SYSTEM_SECTION_NAMES = {
  bookend: ["首尾页体系", "Bookend system", "封面规则", "Cover rules", "结束页规则", "Closing rules"],
  standard: ["标准页面体系", "Standard page system", "内容页规则", "Content-page rules", "目录页规则", "Directory rules"],
  chapter: ["章节页体系", "Chapter system", "章节页规则", "Chapter rules"],
  special: ["特殊页面体系", "Special page system", "特殊页规则", "Special-page rules"],
};

const MOJIBAKE_PATTERNS = [
  /\ufffd/u,
  /鎺ㄨ崘|绫诲瀷|椤甸潰|甯冨眬|锛|鈥|鈿|馃/u,
  /(?:Ã.|Â.|â€|ï¿½)/u,
];

function assertCleanText(text, label) {
  if (MOJIBAKE_PATTERNS.some((pattern) => pattern.test(text))) {
    throw new Error(`${label} contains replacement characters or likely mojibake`);
  }
}

function usage() {
  process.stderr.write([
    "Usage:",
    "  node build-imagegen-packets.js --storyboard <file.md> --visual-spec <file.md> --output <packets.json> [--max-concurrency 1|2] [--execution-profile <standard|terra-stable>]",
    "       [--bookend-reference <image>] [--standard-reference <image>] [--chapter-reference <image>] [--special-reference <image>]",
    "",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = { maxConcurrency: 2, executionProfile: "standard" };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--storyboard") options.storyboard = argv[++index];
    else if (value === "--visual-spec") options.visualSpec = argv[++index];
    else if (value === "--output") options.output = argv[++index];
    else if (value === "--max-concurrency") options.maxConcurrency = Number(argv[++index]);
    else if (value === "--execution-profile") options.executionProfile = argv[++index];
    else if (value === "--bookend-reference") options.bookendReference = argv[++index];
    else if (value === "--standard-reference") options.standardReference = argv[++index];
    else if (value === "--chapter-reference") options.chapterReference = argv[++index];
    else if (value === "--special-reference") options.specialReference = argv[++index];
    else if (value === "--help" || value === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.storyboard || !options.visualSpec || !options.output) {
    throw new Error("--storyboard, --visual-spec, and --output are required");
  }
  if (![1, 2].includes(options.maxConcurrency)) throw new Error("--max-concurrency must be 1 or 2");
  if (!["standard", "terra-stable"].includes(options.executionProfile)) {
    throw new Error("--execution-profile must be standard or terra-stable");
  }
  return options;
}

function sectionText(sections, names) {
  const normalized = names.map((name) => name.toLowerCase().replace(/\s+/g, ""));
  const found = sections.find((section) => normalized.includes(section.name.toLowerCase().replace(/\s+/g, "")));
  return found?.text.trim() || "";
}

function extractHexColors(text) {
  return [...new Set((text.match(/#[0-9a-f]{6}\b/gi) || []).map((value) => value.toUpperCase()))];
}

function parseColorSystem(text) {
  const roles = {};
  let chartRoleOrder = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*-\s*([^：:]+)[：:]\s*(.+)$/.exec(line);
    if (!match) continue;
    if (/图表.*(?:角色|顺序)|chart.*(?:role|order)/i.test(match[1])) {
      chartRoleOrder = match[2].split(/[、,，>→]/).map((value) => value.trim()).filter(Boolean);
      continue;
    }
    const colors = extractHexColors(match[2]);
    if (colors.length) roles[match[1].trim()] = colors;
  }
  const allColors = [...new Set(Object.values(roles).flat())];
  if (Object.keys(roles).length < 6 || allColors.length < 4) {
    throw new Error("Document color system must declare at least six named roles and four deterministic #RRGGBB values");
  }
  if (chartRoleOrder.length < 2 || chartRoleOrder.some((role) => !Object.prototype.hasOwnProperty.call(roles, role))) {
    throw new Error("Document color system must declare a chart role order using existing named color roles");
  }
  return { roles, allColors, chartRoleOrder };
}

function parseJsonBlock(text, label) {
  const match = /```json\s*([\s\S]*?)```/i.exec(text);
  if (!match) throw new Error(`${label} must include one fenced JSON object`);
  let value;
  try {
    value = JSON.parse(match[1]);
  } catch (error) {
    throw new Error(`${label} contains invalid JSON: ${error.message}`);
  }
  if (!value || Array.isArray(value) || typeof value !== "object") throw new Error(`${label} JSON must be an object`);
  return value;
}

function validateCommonElementContract(contract) {
  for (const key of ["title", "pageNumber", "footer", "logo"]) {
    if (!contract[key] || typeof contract[key] !== "object") throw new Error(`Fixed common element contract is missing ${key}`);
  }
  for (const key of ["safeMargin", "backgroundId", "chromeId"]) {
    if (contract[key] === undefined || contract[key] === null || contract[key] === "") {
      throw new Error(`Fixed common element contract is missing ${key}`);
    }
  }
}

function validateDeclaredColors(text, colorSystem, label) {
  const undeclared = extractHexColors(text).filter((color) => !colorSystem.allColors.includes(color));
  if (undeclared.length) throw new Error(`${label} uses undeclared document colors: ${undeclared.join(", ")}`);
}

function createPrompt(slide, template, globalRules, systemRules, commonElements, colorSystemText, pageClass, pageSystem) {
  const definition = slide.definitionFields;
  const readingOrder = fieldValue(definition, ["阅读顺序", "Reading order"]);
  const contentType = fieldValue(definition, ["内容类型", "Content type"]);
  const primaryForm = fieldValue(definition, ["主呈现", "Primary form"]);
  const supportingForm = fieldValue(definition, ["辅助呈现", "Supporting form"]);
  const requiredData = fieldValue(definition, ["所需数据", "Required data"]);
  const constraints = fieldValue(definition, ["本页约束", "Slide constraints"]);
  const templateBlock = template
    ? `\n[EXPANDED SHARED PAGE STRUCTURE]\nSemantic role: ${template.name}\n${template.text}\n`
    : "";

  return [
    "Generate exactly one complete landscape presentation slide image at 16:9, preferably using the service-native 1672×941 target, with all visible content rendered inside the image.",
    "Keep every visible element inside the locked safe area. The generated raster may vary slightly in pixel dimensions and will be technically normalized to the delivery canvas after ratio and minimum-resolution validation.",
    "Do not output explanations, variants, crops, mockups, or multiple slides.",
    "",
    `[SLIDE]\nNumber: ${slide.number}\nPage class: ${pageClass}\nIdentifier: ${slide.identifier}`,
    "",
    `[LOCKED GLOBAL VISUAL SYSTEM]\n${globalRules}`,
    "",
    `[LOCKED DOCUMENT COLOR SYSTEM]\n${colorSystemText}`,
    "",
    `[LOCKED COMMON PAGE CHROME]\n${commonElements}`,
    "",
    `[LOCKED ${pageSystem.toUpperCase()} PAGE SYSTEM]\nPage class: ${pageClass}\n${systemRules}`,
    templateBlock,
    `[LAYOUT WIREFRAME]\n${slide.wireframe.text}`,
    "",
    `[READING ORDER]\n${readingOrder}`,
    "",
    `[PRESENTATION METHOD]\nContent type: ${contentType}\nPrimary form: ${primaryForm}${supportingForm ? `\nSupporting form: ${supportingForm}` : ""}`,
    "",
    `[REQUIRED DATA AND LABELS]\n${requiredData}`,
    "",
    `[EXACT AUDIENCE-FACING COPY]\n${slide.finalCopy.text}`,
    "",
    `[SLIDE-SPECIFIC CONSTRAINTS]\n${constraints}`,
    "",
    "[NON-NEGOTIABLE PRODUCTION RULES]",
    "- Preserve every approved word, number, unit, label, source, qualification, and exception exactly.",
    "- Render only the approved audience-facing copy supplied in this packet. Do not add English translations, explanatory captions, slogans, labels, or other unapproved visible text.",
    "- Preserve explicitly approved units, model names, acronyms, and technical abbreviations; do not translate or expand them unless the approved copy does so.",
    "- Follow the stated reading order and keep all text inside safe bounds.",
    "- Use only the selected layout and presentation method; do not invent alternate structures or unsupported data.",
    "- Keep this page visually consistent with its locked reusable page system and matching reference image.",
    "- FINAL CONTRACT: preserve a 16:9 canvas and the locked safe area; target 1672×941 or higher; use only the approved visible-copy whitelist; do not invent chart axes, tick labels, legends, node labels, application names, kickers, or decorative text.",
  ].filter(Boolean).join("\n");
}

function classifyComplexity(slide, pageClass, visualSpec) {
  const visibleChars = visibleCharacterCount(slide.finalCopy?.text || "");
  const definition = slide.definitionFields;
  const methodText = [
    fieldValue(definition, ["内容类型", "Content type"]),
    fieldValue(definition, ["主呈现", "Primary form"]),
    fieldValue(definition, ["辅助呈现", "Supporting form"]),
    fieldValue(definition, ["所需数据", "Required data"]),
  ].join(" ");
  const textGroupCount = (slide.finalCopy?.text.match(/^\s*-\s+/gm) || []).length;
  let score = 0;
  const reasons = [];

  if (visibleChars > 350) {
    score += 3;
    reasons.push("dense-copy");
  } else if (visibleChars > 260) {
    score += 1;
    reasons.push("moderate-copy");
  }
  if (textGroupCount > 8) {
    score += 2;
    reasons.push("many-text-groups");
  }
  if (/3D|三维|摄影|写实|电影感|复杂光效|粒子|cinematic|photoreal/i.test(visualSpec)) {
    score += 2;
    reasons.push("resource-heavy-visual-style");
  }
  if (/矩阵|甘特|地图|散点|复杂流程|多维|信息图|dashboard|matrix|gantt|map|scatter|infographic/i.test(methodText)) {
    score += 2;
    reasons.push("complex-presentation-method");
  }
  if (/辅助呈现/.test(slide.definition?.text || "") && fieldValue(definition, ["辅助呈现", "Supporting form"])) {
    score += 1;
    reasons.push("supporting-visual-system");
  }
  if (["cover", "chapter", "closing"].includes(pageClass) && visibleChars < 160) score -= 1;

  const level = score >= 3 ? "high" : score <= 0 ? "low" : "medium";
  return {
    level,
    score,
    reasons,
    visibleCharacters: visibleChars,
    recommendedConcurrency: level === "high" ? 1 : 2,
  };
}

function makeRecommendedBatches(items, defaultConcurrency) {
  const batches = [];
  let current = [];
  for (const item of items) {
    if (item.complexity.level === "high") {
      if (current.length) batches.push(current);
      batches.push([item.slideNumber]);
      current = [];
      continue;
    }
    current.push(item.slideNumber);
    if (current.length >= defaultConcurrency) {
      batches.push(current);
      current = [];
    }
  }
  if (current.length) batches.push(current);
  return batches;
}

function groupBySystem(items) {
  const order = ["standard", "chapter", "bookend", "special"];
  return order.flatMap((pageSystem) => items
    .filter((item) => item.pageSystem === pageSystem)
    .sort((left, right) => left.slideNumber - right.slideNumber));
}

function targetMinutes(pageCount) {
  if (pageCount <= 5) return 15;
  if (pageCount <= 10) return 25;
  if (pageCount <= 20) return 40;
  if (pageCount <= 30) return 60;
  return null;
}

function resolveReference(options, pageSystem) {
  const optionKey = `${pageSystem}Reference`;
  if (!options[optionKey]) return null;
  const resolved = path.resolve(options[optionKey]);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`Reference image does not exist for ${pageSystem}: ${resolved}`);
  }
  return resolved;
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const storyboardPath = path.resolve(options.storyboard);
    const visualSpecPath = path.resolve(options.visualSpec);
    const outputPath = path.resolve(options.output);
    const storyboardText = fs.readFileSync(storyboardPath, "utf8");
    assertCleanText(storyboardText, "Storyboard");
    const storyboard = parseStoryboard(storyboardText);
    if (storyboard.slides.length === 0) throw new Error("No slides found in storyboard");
    if (storyboard.templates.issues?.length) throw new Error(storyboard.templates.issues.join("; "));
    const topology = validateStoryboardTopology(storyboard);
    if (topology.errors.length) throw new Error(`Storyboard topology is invalid: ${topology.errors.join("; ")}`);

    const visualSpec = fs.readFileSync(visualSpecPath, "utf8");
    assertCleanText(visualSpec, "Visual spec");
    const visualSections = splitH2Sections(visualSpec);
    const globalRules = sectionText(visualSections, ["全局规则", "Global rules"]);
    if (!globalRules) throw new Error("Visual spec is missing `## 全局规则`");
    const colorSystemText = sectionText(visualSections, ["文档级色彩系统", "Document color system"]);
    if (!colorSystemText) throw new Error("Visual spec is missing `## 文档级色彩系统`");
    const commonElements = sectionText(visualSections, ["固定共性元素", "Fixed common elements", "Page chrome"]);
    if (!commonElements) throw new Error("Visual spec is missing `## 固定共性元素`");
    const commonElementContract = parseJsonBlock(commonElements, "Fixed common elements");
    validateCommonElementContract(commonElementContract);
    const colorSystem = parseColorSystem(colorSystemText);
    validateDeclaredColors(globalRules, colorSystem, "Global rules");
    validateDeclaredColors(commonElements, colorSystem, "Fixed common elements");

    const packets = storyboard.slides.map((slide) => {
      if (!slide.definition || !slide.wireframe || !slide.finalCopy) {
        throw new Error(`Slide ${slide.number} does not contain the required three sections`);
      }
      const pageClass = pageClassFromSlide(slide);
      const pageSystem = PAGE_SYSTEMS[pageClass];
      const systemRules = sectionText(visualSections, SYSTEM_SECTION_NAMES[pageSystem]);
      if (!systemRules) throw new Error(`Visual spec is missing locked rules for used page system: ${pageSystem}`);
      validateDeclaredColors(systemRules, colorSystem, `${pageSystem} page system`);
      const templateName = templateNameFromSlide(slide);
      if (templateName && isAbstractTemplateCode(templateName)) {
        throw new Error(`Slide ${slide.number} uses prohibited abstract template code: ${templateName}`);
      }
      const template = templateName ? storyboard.templates.get(normalizeTemplateName(templateName)) : null;
      if (templateName && !template) {
        throw new Error(`Slide ${slide.number} references missing semantic page template: ${templateName}`);
      }
      const title = fieldValue(slide.finalCopyFields, ["标题", "Title"]);
      const complexity = classifyComplexity(slide, pageClass, visualSpec);
      return {
        slideNumber: slide.number,
        pageClass,
        pageSystem,
        referenceImage: resolveReference(options, pageSystem),
        lockedCommonElements: commonElements,
        commonElementContract,
        documentColorSystem: colorSystem,
        title,
        exactCopyPolicy: {
          language: "Use the approved audience-facing language exactly.",
          visibleCopyWhitelist: slide.finalCopy.text,
          forbidExtraCopy: true,
          forbidAutomaticTranslation: true,
          preserveApprovedUnitsAndAbbreviations: true,
        },
        generatedGeometry: { preferredWidth: 1672, preferredHeight: 941, minimumWidth: 1600, minimumHeight: 900, ratio: "16:9", ratioTolerance: 0.005 },
        deliveryGeometry: { width: 1920, height: 1080, ratio: "16:9" },
        complexity,
        prompt: createPrompt(slide, template, globalRules, systemRules, commonElements, colorSystemText, pageClass, pageSystem),
      };
    });

    const anchors = [];
    for (const pageClass of ["chapter", "content", "cover"]) {
      const packet = packets.find((item) => item.pageClass === pageClass);
      if (packet) anchors.push(packet.slideNumber);
    }
    const anchorSet = new Set(anchors);
    const referenceSlideBySystem = {
      standard: packets.find((item) => item.pageClass === "content")?.slideNumber
        || packets.find((item) => item.pageSystem === "standard")?.slideNumber
        || null,
      chapter: packets.find((item) => item.pageSystem === "chapter")?.slideNumber || null,
      bookend: packets.find((item) => item.pageClass === "cover")?.slideNumber
        || packets.find((item) => item.pageSystem === "bookend")?.slideNumber
        || null,
      special: packets.find((item) => item.pageSystem === "special")?.slideNumber || null,
    };
    for (const packet of packets) {
      packet.referenceSlideNumber = referenceSlideBySystem[packet.pageSystem];
      packet.referenceRole = packet.slideNumber === packet.referenceSlideNumber ? "system-anchor" : "system-dependent";
    }
    const anchorPackets = anchors.map((number) => packets.find((packet) => packet.slideNumber === number));
    const remainingPackets = groupBySystem(packets.filter((packet) => !anchorSet.has(packet.slideNumber)));
    const stableProfile = options.executionProfile === "terra-stable";
    const maximumConcurrency = stableProfile ? 1 : options.maxConcurrency;
    const defaultConcurrency = Math.min(2, maximumConcurrency);
    const generationLines = stableProfile ? ["imagegen_a"] : ["imagegen_a", "imagegen_b"];
    const checkerBatchLimit = stableProfile ? 1 : 4;
    const result = {
      storyboard: storyboardPath,
      visualSpec: visualSpecPath,
      output: outputPath,
      packetCount: packets.length,
      chapterMap: topology.chapterRecords.map((chapter) => ({
        number: chapter.number,
        name: chapter.name,
        dividerSlide: chapter.slideNumber,
        contentSlides: chapter.contentSlides,
      })),
      performanceTarget: {
        targetMinutes: targetMinutes(packets.length),
        basis: packets.length <= 30 ? "page-count-band" : "dynamic-from-recent-throughput",
        qualityPriority: true,
      },
      documentColorSystem: colorSystem,
      fixedCommonElements: commonElements,
      commonElementContract,
      pageSystems: Object.fromEntries(["bookend", "standard", "chapter", "special"].map((pageSystem) => [
        pageSystem,
        {
          slides: packets.filter((packet) => packet.pageSystem === pageSystem).map((packet) => packet.slideNumber),
          referenceImage: resolveReference(options, pageSystem),
          referenceSlideNumber: referenceSlideBySystem[pageSystem],
        },
      ]).filter(([, value]) => value.slides.length)),
      generationPlan: {
        policy: {
          executionProfile: options.executionProfile,
          defaultConcurrency,
          maximumConcurrency,
          highComplexityConcurrency: 1,
          childAgentLimit: stableProfile ? 2 : 3,
          imageGenAgentLimit: stableProfile ? 1 : 2,
          inspectionAgentLimit: 1,
          generationLines,
          checkerLine: "checker",
          checkerBatchLimit,
          rolePolicy: stableProfile
            ? "Dedicate imagegen_a exclusively to uninterrupted generation. Keep checker as the persistent owner of non-generation tasks, consuming one ready page per turn. Persist each completed page before scheduling the next operation."
            : "Dedicate imagegen_a and imagegen_b exclusively to uninterrupted generation. Keep checker as the persistent owner of every necessary non-generation task, consuming up to four ready pages per turn and returning separate SHA-bound results. Recompute assignments only after committed production changes.",
          defectQueueRule: "Append localized defects to the local-edit FIFO and structural defects to the full-regeneration FIFO behind every remaining first-pass page; never preempt first-pass generation.",
          localRepairRule: "Use the original page as the ImageGen edit reference, allow one automatic local-edit attempt, and require independent original-versus-edit verification.",
          recoveryRule: stableProfile
            ? "Retry only the failed imagegen_a request, then remain in stable-single. Never schedule imagegen_b or a dual-line recovery probe."
            : "After one line becomes unstable, retry only that request in degraded-single; after two consecutive stable completions restore dual-generation and send a low/medium first-pass recovery probe to the affected line.",
          extendedBackoffRule: stableProfile
            ? "Repeated failures remain isolated to imagegen_a and never activate another generation line."
            : "Two consecutive failures on one line or an immediate recovery-probe failure require two stable completions before the next recovery attempt.",
        },
        anchorBatches: makeRecommendedBatches(anchorPackets, defaultConcurrency),
        remainingRecommendedBatches: makeRecommendedBatches(remainingPackets, defaultConcurrency),
        remainingQueue: remainingPackets.map((packet) => ({
          slideNumber: packet.slideNumber,
          pageSystem: packet.pageSystem,
          complexity: packet.complexity.level,
        })),
      },
      packets,
    };
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    process.stdout.write(`${JSON.stringify({
      script: path.basename(__filename),
      output: outputPath,
      packetCount: packets.length,
      generationPlan: result.generationPlan,
    })}\n`);
  } catch (error) {
    process.stderr.write(`${error.message || error}\n`);
    process.exitCode = 1;
  }
}

main();
