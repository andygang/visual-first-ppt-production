#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const { readState, validateGate } = require("./lib/workflow-state");

const STAGES = {
  type: {
    requiredHeadings: [
      {
        visible: "推荐类型",
        acceptedSources: ["## &#25512;&#33616;&#31867;&#22411;"],
      },
    ],
  },
  narrative: {
    requiredHeadings: [
      {
        visible: "叙事逻辑",
        acceptedSources: ["## &#21465;&#20107;&#36923;&#36753;"],
      },
    ],
  },
  storyboard: {
    requiredHeadings: [
      {
        visible: "内容结构",
        acceptedSources: ["## &#20869;&#23481;&#32467;&#26500;"],
      },
    ],
  },
  visual: {
    requiredHeadings: [
      {
        visible: "视觉方向",
        acceptedSources: ["## &#35270;&#35273;&#26041;&#21521;"],
      },
      {
        visible: "风格参考",
        acceptedSources: ["## &#39118;&#26684;&#21442;&#32771;"],
      },
      {
        visible: "制作方式",
        acceptedSources: ["## &#21046;&#20316;&#26041;&#24335;"],
      },
    ],
  },
  pdf: {
    requiredHeadings: [
      {
        visible: "PDF审阅稿",
        acceptedSources: ["## PDF&#23457;&#38405;&#31295;"],
      },
    ],
  },
};

const MOJIBAKE_PATTERNS = [
  /\ufffd/u,
  /鎺ㄨ崘|绫诲瀷|椤甸潰|甯冨眬|锛|鈥|鈿|馃/u,
  /(?:Ã.|Â.|â€|ï¿½)/u,
];

const INTERNAL_TRACE_PATTERNS = [
  /\bScripts used\b/i,
  /\b(?:inspect-input-files|hydrate-source-index|workflow-state|validate-workflow-gate|build-narrative-context|validate-approval-output)\.js\b/i,
  /\b(?:source cache|source registry|hydration map|content hydration)\b/i,
  /复用既有产物|复用已有产物/u,
];

const FIXED_HEADINGS = Object.values(STAGES)
  .flatMap((stage) => stage.requiredHeadings)
  .map((heading) => ({
    visible: heading.visible,
    source: heading.acceptedSources[0],
  }));

function decodeNumericEntities(value) {
  return value.replace(/&#(x[0-9a-f]+|\d+);/gi, (match, code) => {
    const numeric = code[0].toLowerCase() === "x"
      ? Number.parseInt(code.slice(1), 16)
      : Number.parseInt(code, 10);
    if (!Number.isInteger(numeric) || numeric < 0 || numeric > 0x10ffff) return match;
    return String.fromCodePoint(numeric);
  });
}

function validateFixedHeadingSources(headingLines) {
  for (const line of headingLines) {
    const trimmed = line.trim();
    if (trimmed.includes("\ufffd")) {
      throw new Error("Markdown heading contains a Unicode replacement character");
    }
    const decoded = decodeNumericEntities(trimmed);
    for (const fixed of FIXED_HEADINGS) {
      if (!decoded.includes(fixed.visible)) continue;
      if (trimmed !== fixed.source) {
        throw new Error(`Fixed approval heading must use the exact ASCII numeric-entity source for: ${fixed.visible}`);
      }
      if (/[^\x00-\x7f]/.test(trimmed)) {
        throw new Error(`Fixed approval heading source must contain ASCII characters only: ${fixed.visible}`);
      }
    }
  }
}

function usage() {
  process.stderr.write([
    "Usage:",
    "  node validate-approval-output.js --file <draft.md> --stage <type|narrative|storyboard|visual|pdf> [--type-resolution <resolution.json>] [--state <workflow-state.json>]",
    "  --type-resolution is required for the type stage.",
    "  --state is required for the pdf stage.",
    "",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--file") options.file = argv[++index];
    else if (value === "--stage") options.stage = argv[++index];
    else if (value === "--state") options.statePath = argv[++index];
    else if (value === "--type-resolution") options.typeResolution = argv[++index];
    else if (value === "--help" || value === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.file || !options.stage) {
    usage();
    throw new Error("--file and --stage are required");
  }
  if (!STAGES[options.stage]) {
    throw new Error("--stage must be type, narrative, storyboard, visual, or pdf");
  }
  if (options.stage === "pdf" && !options.statePath) {
    throw new Error("--state is required for the pdf stage");
  }
  if (options.stage === "type" && !options.typeResolution) {
    throw new Error("--type-resolution is required for the type stage");
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const filePath = path.resolve(options.file);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`Draft does not exist: ${filePath}`);
  }
  const text = fs.readFileSync(filePath, "utf8");
  if (MOJIBAKE_PATTERNS.some((pattern) => pattern.test(text))) {
    throw new Error("Approval output contains replacement characters or likely mojibake");
  }
  if (INTERNAL_TRACE_PATTERNS.some((pattern) => pattern.test(text))) {
    throw new Error("Approval output contains internal script, cache, or hydration trace details");
  }
  const rule = STAGES[options.stage];
  let workflowState = null;
  let typeResolution = null;
  if (options.stage === "type") {
    const resolutionPath = path.resolve(options.typeResolution);
    if (!fs.existsSync(resolutionPath) || !fs.statSync(resolutionPath).isFile()) {
      throw new Error(`Type-resolution record does not exist: ${resolutionPath}`);
    }
    typeResolution = JSON.parse(fs.readFileSync(resolutionPath, "utf8"));
    if (typeResolution.script !== "resolve-presentation-type.js") {
      throw new Error("Type-resolution record was not produced by resolve-presentation-type.js");
    }
    if (typeResolution.mode === "explicit-user-direction") {
      const selected = typeResolution.selectedType;
      if (!selected || !text.includes(selected)) {
        throw new Error(`Type output must preserve the explicit user-selected type: ${selected}`);
      }
      const competing = ["管理汇报型", "营销提案型", "阅读型", "演讲型"]
        .filter((type) => type !== selected && text.includes(type));
      if (competing.length > 0) {
        throw new Error(`Type output must not add an unrequested competing or secondary type: ${competing.join(", ")}`);
      }
    }
  }
  if (options.stage === "pdf") {
    const loaded = readState(path.resolve(options.statePath));
    validateGate(loaded.state, "pdf-completion");
    workflowState = {
      path: loaded.path,
      currentStage: loaded.state.currentStage,
      pdfSha256: loaded.state.artifacts.pdf?.sha256 || null,
    };
    const approvalQuestion=/确认.{0,40}PDF.{0,40}(打开|启动).{0,40}Selective Editable PPT.{0,60}(自动)?导入|Selective Editable PPT.{0,80}(自动)?导入.{0,80}确认/s;
    if(!approvalQuestion.test(text)){
      throw new Error("PDF review output must explicitly state that approval will open Selective Editable PPT and import this PDF");
    }
  }
  if (options.stage === "visual") {
    const requiredRouteTokens = ["visual_pdf_selective", "native_ppt", "Selective Editable PPT", "Native PowerPoint Studio"];
    const missingRouteTokens = requiredRouteTokens.filter((token) => !text.includes(token));
    if (missingRouteTokens.length > 0) {
      throw new Error(`Visual-direction output must explain both executable production routes; missing: ${missingRouteTokens.join(", ")}`);
    }
    if (!/(默认|未指定|不指定).{0,80}visual_pdf_selective|visual_pdf_selective.{0,80}(默认|未指定|不指定)/s.test(text)) {
      throw new Error("Visual-direction output must identify visual_pdf_selective as the default route when no route is specified");
    }
    if (!/确认视觉方向/.test(text) || !/原生可编辑\s*PowerPoint/i.test(text)) {
      throw new Error("Visual-direction output must provide concrete approval phrases for the default and native routes");
    }
  }
  const headingLines = text.split(/\r?\n/).filter((line) => /^##\s+/.test(line.trim()));
  validateFixedHeadingSources(headingLines);
  const matchedHeadings = [];
  for (const heading of rule.requiredHeadings) {
    const matches = headingLines.filter((line) => heading.acceptedSources.includes(line.trim()));
    if (matches.length !== 1) {
      throw new Error(`Output must contain exactly one visible heading: ${heading.visible}`);
    }
    matchedHeadings.push({
      visible: heading.visible,
      source: matches[0].trim(),
    });
  }
  process.stdout.write(`${JSON.stringify({
    valid: true,
    file: filePath,
    stage: options.stage,
    headings: matchedHeadings,
    typeResolution,
    workflowState,
  })}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
