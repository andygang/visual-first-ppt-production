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
  templateNameFromSlide,
  validateStoryboardTopology,
  visibleCharacterCount,
} = require("./lib/storyboard");

const MOJIBAKE_PATTERNS = [
  /\ufffd/u,
  /鎺ㄨ崘|绫诲瀷|椤甸潰|甯冨眬|锛|鈥|鈿|馃/u,
  /(?:Ã.|Â.|â€|ï¿½)/u,
];

function usage() {
  process.stderr.write([
    "Usage:",
    "  node validate-storyboard.js --storyboard <file.md> [--expected-slides <n>] [--visual-contract] [--strict]",
    "",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = { strict: false, visualContract: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--storyboard") options.storyboard = argv[++index];
    else if (value === "--expected-slides") options.expectedSlides = Number(argv[++index]);
    else if (value === "--strict") options.strict = true;
    else if (value === "--visual-contract") options.visualContract = true;
    else if (value === "--help" || value === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.storyboard) throw new Error("--storyboard is required");
  if (options.expectedSlides !== undefined && (!Number.isInteger(options.expectedSlides) || options.expectedSlides < 1)) {
    throw new Error("--expected-slides must be a positive integer");
  }
  return options;
}

function normalizedCopyLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*-\s*/, "").replace(/^[^：:]{1,20}[：:]\s*/, "").trim())
    .filter((line) => line.length >= 12 && !/^(来源|页码|版权|source|page\s*\d+)/i.test(line));
}

function validate(storyboard, options, rawText) {
  const errors = [];
  const warnings = [];
  const slides = storyboard.slides;
  if (MOJIBAKE_PATTERNS.some((pattern) => pattern.test(rawText))) {
    errors.push("Storyboard contains replacement characters or likely mojibake.");
  }
  if (slides.length === 0) errors.push("No `# Slide NN` sections were found.");

  const expected = options.expectedSlides ?? storyboard.declaredTotal;
  if (expected !== null && expected !== undefined && slides.length !== expected) {
    errors.push(`Slide count mismatch: found ${slides.length}, expected ${expected}.`);
  }

  const requiredDefinitionFields = [
    ["页面类别", "页面类型", "Page class"],
    ["目的", "Objective"],
    ["核心结论", "Key takeaway"],
    ["布局", "Layout"],
    ["阅读顺序", "Reading order"],
    ["内容类型", "Content type"],
    ["主呈现", "Primary form"],
    ["所需数据", "Required data"],
    ["本页约束", "Slide constraints"],
  ];
  const expectedSectionOrder = ["页面定义", "布局线框", "页面最终文案"];
  const titleMap = new Map();
  const repeatedLines = new Map();
  const visualStrategies = [];

  errors.push(...(storyboard.templates.issues || []));
  const topology = validateStoryboardTopology(storyboard);
  errors.push(...topology.errors);
  for (const template of storyboard.templates.values()) {
    if (isAbstractTemplateCode(template.name)) {
      errors.push(`Shared page template uses prohibited abstract code: ${template.name}. Use a semantic name such as 左右证据页.`);
    }
  }

  slides.forEach((slide, index) => {
    const label = `Slide ${String(slide.number).padStart(2, "0")}`;
    if (slide.number !== index + 1) errors.push(`${label}: expected sequential number ${index + 1}.`);
    const actualSections = slide.sections.map((section) => section.name);
    if (actualSections.length !== 3 || actualSections.some((name, sectionIndex) => name !== expectedSectionOrder[sectionIndex])) {
      errors.push(`${label}: required section order is exactly ${expectedSectionOrder.join(" -> ")}.`);
    }

    for (const aliases of requiredDefinitionFields) {
      if (!fieldValue(slide.definitionFields, aliases)) errors.push(`${label}: missing field ${aliases[0]}.`);
    }
    const templateName = templateNameFromSlide(slide);
    if (templateName) {
      if (isAbstractTemplateCode(templateName)) {
        errors.push(`${label}: 页面模板 must use a semantic name, not ${templateName}.`);
      } else if (!storyboard.templates.has(normalizeTemplateName(templateName))) {
        errors.push(`${label}: 页面模板 references an undefined semantic template: ${templateName}.`);
      }
    }
    if (!slide.wireframe?.text.trim()) errors.push(`${label}: 布局线框 is empty.`);
    const title = fieldValue(slide.finalCopyFields, ["标题", "Title"]);
    if (!title) errors.push(`${label}: 页面最终文案 is missing 标题.`);
    else {
      const normalizedTitle = title.replace(/\s+/g, "").toLowerCase();
      if (titleMap.has(normalizedTitle)) warnings.push(`${label}: duplicate title also used by ${titleMap.get(normalizedTitle)}.`);
      else titleMap.set(normalizedTitle, label);
    }

    const pageClass = pageClassFromSlide(slide);
    const visualStrategy = fieldValue(slide.definitionFields, ["视觉策略", "Visual strategy"]);
    const primaryVisual = fieldValue(slide.definitionFields, ["主视觉对象", "Primary visual object"]);
    const nativeObjects = fieldValue(slide.definitionFields, ["原生对象", "Native objects"]);
    const forbiddenFallback = fieldValue(slide.definitionFields, ["禁止回退", "Forbidden fallback"]);
    const imageSlot = fieldValue(slide.definitionFields, ["图片槽位", "Image slot"]);
    const smartArtPlan = fieldValue(slide.definitionFields, ["SmartArt计划", "SmartArt plan"]);
    const visualGrammar = fieldValue(slide.definitionFields, ["视觉语法", "Visual grammar"]);
    const relationModel = fieldValue(slide.definitionFields, ["关系模型", "Relation model"]);
    visualStrategies.push(`${visualStrategy}|${primaryVisual}|${fieldValue(slide.definitionFields, ["布局", "Layout"])}`);
    if (options.visualContract) {
      if (!visualStrategy) errors.push(`${label}: missing executable field 视觉策略.`);
      if (!primaryVisual) errors.push(`${label}: missing executable field 主视觉对象.`);
      if (!nativeObjects) errors.push(`${label}: missing executable field 原生对象.`);
      if (!forbiddenFallback) errors.push(`${label}: missing executable field 禁止回退.`);
      if (/image/i.test(primaryVisual || "") && !imageSlot) errors.push(`${label}: image-led page is missing 图片槽位.`);
      if (/smartart/i.test(primaryVisual || "") && !smartArtPlan) errors.push(`${label}: SmartArt page is missing SmartArt计划.`);
      if (/native-diagram|hybrid/i.test(primaryVisual || "") && !visualGrammar) errors.push(`${label}: native relation-bearing page is missing 视觉语法.`);
      if (/native-diagram|hybrid/i.test(primaryVisual || "") && !relationModel) errors.push(`${label}: native diagram page is missing 关系模型.`);
    }
    if (imageSlot) {
      for (const token of ["角色=", "位置=", "比例=", "来源=", "AI=", "构图=", "缺失回退="]) {
        if (!imageSlot.includes(token)) warnings.push(`${label}: 图片槽位 is missing ${token.replace("=", "")}.`);
      }
      if (/角色=证据型/.test(imageSlot) && !/AI=禁止/.test(imageSlot)) {
        errors.push(`${label}: evidence image must declare AI=禁止.`);
      }
    }
    if (smartArtPlan) {
      for (const token of ["语义=", "节点=", "首选布局=", "回退="]) {
        if (!smartArtPlan.includes(token)) warnings.push(`${label}: SmartArt计划 is missing ${token.replace("=", "")}.`);
      }
      if (/边界|轨迹|尺寸|空间位置|参数矩阵|缺陷截面/.test(`${fieldValue(slide.definitionFields, ["内容类型", "Content type"])} ${title}`)) {
        warnings.push(`${label}: SmartArt may be unsuitable for spatial, dimensional, matrix, or defect semantics.`);
      }
    }
    const visibleChars = visibleCharacterCount(slide.finalCopy?.text || "");
    if (pageClass === "content") {
      if (visibleChars < 180) warnings.push(`${label}: content-page visible copy is light (${visibleChars} characters).`);
      if (visibleChars > 350) warnings.push(`${label}: content-page visible copy is dense (${visibleChars} characters).`);
    } else if (["cover", "chapter", "closing"].includes(pageClass) && visibleChars > 160) {
      warnings.push(`${label}: ${pageClass} page visible copy may be dense (${visibleChars} characters).`);
    }

    for (const line of normalizedCopyLines(slide.finalCopy?.text || "")) {
      const key = line.replace(/\s+/g, "").toLowerCase();
      if (!repeatedLines.has(key)) repeatedLines.set(key, { line, slides: [] });
      repeatedLines.get(key).slides.push(label);
    }
  });

  for (const { line, slides: usedBy } of repeatedLines.values()) {
    const uniqueSlides = [...new Set(usedBy)];
    if (uniqueSlides.length > 1) {
      warnings.push(`Repeated audience-facing line on ${uniqueSlides.join(", ")}: ${line}`);
    }
  }
  for (let index = 2; index < visualStrategies.length; index += 1) {
    const trio = visualStrategies.slice(index - 2, index + 1);
    if (trio[0] && trio.every((value) => value === trio[0])) {
      warnings.push(`Slides ${index - 1}-${index + 1}: three consecutive pages reuse the same visual strategy, primary object, and layout.`);
    }
  }

  return {
    valid: errors.length === 0 && (!options.strict || warnings.length === 0),
    errors,
    warnings,
    stats: {
      slideCount: slides.length,
      declaredTotal: storyboard.declaredTotal,
      templateCount: storyboard.templates.size,
      errorCount: errors.length,
      warningCount: warnings.length,
      topology: topology.counts,
      chapterCount: topology.chapterRecords.length,
      visualContractRequired: options.visualContract,
    },
  };
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    const storyboardPath = path.resolve(options.storyboard);
    const rawText = fs.readFileSync(storyboardPath, "utf8");
    const storyboard = parseStoryboard(rawText);
    const result = validate(storyboard, options, rawText);
    process.stdout.write(`${JSON.stringify({ storyboard: storyboardPath, ...result }, null, 2)}\n`);
    if (!result.valid) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.message || error}\n`);
    process.exitCode = 2;
  }
}

main();
