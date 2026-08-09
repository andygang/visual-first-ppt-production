#!/usr/bin/env node

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const { spawnSync } = require("child_process");

const SCRIPT_DIR = __dirname;
const VALIDATOR = path.join(SCRIPT_DIR, "validate-approval-output.js");
const WORKFLOW = path.join(SCRIPT_DIR, "workflow-state.js");
const ASSEMBLER = path.join(SCRIPT_DIR, "assemble-image-pdf.js");

const CASES = {
  type: {
    entity: ["## &#25512;&#33616;&#31867;&#22411;"],
    direct: ["## 推荐类型"],
    corrupt: ["## 推荐类\uFFFD"],
  },
  narrative: {
    entity: ["## &#21465;&#20107;&#36923;&#36753;"],
    direct: ["## 叙事逻辑"],
    corrupt: ["## 叙事逻\uFFFD"],
  },
  storyboard: {
    entity: ["## &#20869;&#23481;&#32467;&#26500;"],
    direct: ["## 内容结构"],
    corrupt: ["## 内容结\uFFFD"],
  },
  visual: {
    entity: [
      "## &#35270;&#35273;&#26041;&#21521;",
      "## &#39118;&#26684;&#21442;&#32771;",
      "## &#21046;&#20316;&#26041;&#24335;",
    ],
    direct: ["## 视觉方向", "## 风格参考", "## 制作方式"],
    corrupt: [
      "## &#35270;&#35273;&#26041;&#21521;",
      "## 风格参\uFFFD",
    ],
  },
  pdf: {
    entity: ["## PDF&#23457;&#38405;&#31295;"],
    direct: ["## PDF审阅稿"],
    corrupt: ["## PDF审阅\uFFFD"],
  },
};

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--marked-module") options.markedModule = argv[++index];
    else if (value === "--help" || value === "-h") {
      process.stdout.write("Usage: node test-approval-headings.js --marked-module <marked.esm.js>\n");
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.markedModule) throw new Error("--marked-module is required for the end-to-end Markdown rendering test");
  return options;
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function runNode(script, args, expectedSuccess = true) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    windowsHide: true,
  });
  const succeeded = result.status === 0;
  if (succeeded !== expectedSuccess) {
    throw new Error([
      `Unexpected exit status for ${path.basename(script)} ${args.join(" ")}`,
      `expectedSuccess=${expectedSuccess}`,
      `status=${result.status}`,
      `stdout=${result.stdout}`,
      `stderr=${result.stderr}`,
    ].join("\n"));
  }
  return result;
}

function writeUtf8(filePath, text) {
  fs.writeFileSync(filePath, text, "utf8");
}

function buildDraft(headings, body = null) {
  const normalChinese = body || Array.from(
    { length: 40 },
    (_, index) => `这是第${index + 1}条正常中文正文，包含说明、数据、限制、建议和审批信息，不应被固定标题规则禁止。`,
  ).join("\n");
  return `${headings.join("\n\n")}\n\n${normalChinese}\n`;
}

function createPdfState(tempDir) {
  const pngPath = path.join(tempDir, "page.png");
  const pdfPath = path.join(tempDir, "deck.pdf");
  const recordPath = path.join(tempDir, "assembly.json");
  const statePath = path.join(tempDir, "workflow-state.json");
  const pngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=";
  fs.writeFileSync(pngPath, Buffer.from(pngBase64, "base64"));

  runNode(WORKFLOW, ["init", "--state", statePath, "--project", "heading-test"]);
  for (const stage of ["type_approved", "narrative_approved", "storyboard_approved", "visual_direction_approved"]) {
    runNode(WORKFLOW, [
      "approve",
      "--state",
      statePath,
      "--stage",
      stage,
      "--evidence",
      `用户明确批准 ${stage}`,
    ]);
  }
  runNode(WORKFLOW, [
    "start-pdf",
    "--state",
    statePath,
    "--expected-pages",
    "1",
    "--evidence",
    "开始测试 PDF 生产",
  ]);
  runNode(WORKFLOW, [
    "record-page",
    "--state",
    statePath,
    "--slide",
    "1",
    "--image",
    pngPath,
    "--agent",
    "imagegen_a",
    "--attempt",
    "initial",
    "--evidence",
    "测试页生成完成",
  ]);
  runNode(WORKFLOW, [
    "inspect-page",
    "--state",
    statePath,
    "--slide",
    "1",
    "--page-sha256",
    sha256(pngPath),
    "--status",
    "pass",
    "--agent",
    "checker",
    "--details",
    "测试页即时检查通过",
    "--evidence",
    "测试页检查完成",
  ]);
  runNode(ASSEMBLER, [
    "--output",
    pdfPath,
    "--record",
    recordPath,
    "--width",
    "1",
    "--height",
    "1",
    "--ratio",
    "1:1",
    pngPath,
  ]);
  runNode(WORKFLOW, [
    "record-pdf",
    "--state",
    statePath,
    "--pdf",
    pdfPath,
    "--assembly-record",
    recordPath,
    "--evidence",
    "测试 PDF 组装完成",
  ]);
  return statePath;
}

function validatorArgs(stage, draftPath, fixtures) {
  const args = ["--file", draftPath, "--stage", stage];
  if (stage === "type") args.push("--type-resolution", fixtures.typeResolution);
  if (stage === "pdf") args.push("--state", fixtures.pdfState);
  return args;
}

function runDraftCase(tempDir, stage, label, headings, fixtures, expectedSuccess, body = null) {
  const draftPath = path.join(tempDir, `${stage}-${label}.md`);
  const stageBody=stage==="pdf"
    ? `${body||""}\n请确认这份 PDF 是否通过；如果确认，我将立即打开 Selective Editable PPT 工作台，并把这份已确认的 PDF 自动导入工作台。`
    : stage==="visual"
      ? `${body||""}\nvisual_pdf_selective 是未指定制作方式时的默认路线：生成完整 PDF，确认后导入 Selective Editable PPT。\nnative_ppt 路线使用 Native PowerPoint Studio，不先生成整页 PDF，直接制作原生可编辑 PowerPoint。\n回复“确认视觉方向”使用默认路线；回复“确认视觉方向，使用原生可编辑 PowerPoint”选择第二种路线。`
      : body;
  writeUtf8(draftPath, buildDraft(headings, stageBody));
  const before = sha256(draftPath);
  const result = runNode(VALIDATOR, validatorArgs(stage, draftPath, fixtures), expectedSuccess);
  const after = sha256(draftPath);
  if (before !== after) throw new Error(`Validator modified the response file: ${stage}/${label}`);
  return { status: result.status, draftPath };
}

function decodeNumericEntities(value) {
  return value.replace(/&#(x[0-9a-f]+|\d+);/gi, (match, code) => {
    const number = code[0].toLowerCase() === "x"
      ? Number.parseInt(code.slice(1), 16)
      : Number.parseInt(code, 10);
    return String.fromCodePoint(number);
  });
}

async function renderMarkdown(markedModulePath, markdown) {
  const resolved = path.resolve(markedModulePath);
  if (!fs.existsSync(resolved)) throw new Error(`Marked module does not exist: ${resolved}`);
  const module = await import(pathToFileURL(resolved).href);
  const marked = module.marked || module.default || module;
  if (typeof marked.parse !== "function") throw new Error("Marked module does not expose parse()");
  const html = marked.parse(markdown);
  return [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)]
    .map((match) => decodeNumericEntities(match[1].replace(/<[^>]+>/g, "")));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vfpp-heading-tests-"));
  const results = [];
  try {
    const typeResolution = path.join(tempDir, "type-resolution.json");
    writeUtf8(typeResolution, `${JSON.stringify({
      script: "resolve-presentation-type.js",
      mode: "no-explicit-direction",
      explicit: false,
      selectedType: null,
    }, null, 2)}\n`);
    const fixtures = {
      typeResolution,
      pdfState: createPdfState(tempDir),
    };

    for (const [stage, definition] of Object.entries(CASES)) {
      runDraftCase(tempDir, stage, "entity-pass", definition.entity, fixtures, true);
      results.push(`${stage}:entity-pass`);

      runDraftCase(tempDir, stage, "direct-reject", definition.direct, fixtures, false);
      results.push(`${stage}:direct-reject`);

      runDraftCase(tempDir, stage, "replacement-reject", definition.corrupt, fixtures, false);
      results.push(`${stage}:replacement-reject`);

      runDraftCase(tempDir, stage, "missing-reject", [], fixtures, false);
      results.push(`${stage}:missing-reject`);

      runDraftCase(
        tempDir,
        stage,
        "duplicate-reject",
        [definition.entity[0], ...definition.entity],
        fixtures,
        false,
      );
      results.push(`${stage}:duplicate-reject`);
    }

    runDraftCase(
      tempDir,
      "visual",
      "mixed-reject",
      [CASES.visual.entity[0], CASES.visual.direct[1]],
      fixtures,
      false,
    );
    results.push("visual:mixed-reject");

    runDraftCase(
      tempDir,
      "visual",
      "partial-entity-reject",
      [CASES.visual.entity[0], "## &#39118;&#26684;参考"],
      fixtures,
      false,
    );
    results.push("visual:partial-entity-reject");

    const e2e = runDraftCase(
      tempDir,
      "visual",
      "e2e-render",
      CASES.visual.entity,
      fixtures,
      true,
      "这里是正常的中文视觉方向说明。\n\n这里是正常的中文风格参考说明。",
    );
    const validatedSource = fs.readFileSync(e2e.draftPath, "utf8");
    const renderedHeadings = await renderMarkdown(options.markedModule, validatedSource);
    if (renderedHeadings.join("|") !== "视觉方向|风格参考|制作方式") {
      throw new Error(`Unexpected rendered headings: ${renderedHeadings.join("|")}`);
    }
    if (renderedHeadings.some((heading) => heading.includes("\ufffd"))) {
      throw new Error("Rendered heading contains a replacement character");
    }
    if (!CASES.visual.entity.every((heading) => validatedSource.includes(heading))) {
      throw new Error("Validated final-send source did not retain the numeric-entity headings");
    }
    results.push("visual:e2e-render-pass");

    const validatorSource = fs.readFileSync(VALIDATOR, "utf8");
    for (const definition of Object.values(CASES)) {
      for (const direct of definition.direct) {
        if (validatorSource.includes(`acceptedSources: [${JSON.stringify(direct)}`)) {
          throw new Error(`Direct Chinese heading remains accepted: ${direct}`);
        }
      }
      for (const entity of definition.entity) {
        if (/[^\x00-\x7f]/.test(entity)) throw new Error(`Entity source is not ASCII-only: ${entity}`);
      }
    }
    results.push("validator:no-direct-heading-compatibility");
    results.push("entities:ascii-only");

    process.stdout.write(`${JSON.stringify({
      valid: true,
      currentFixedHeadingCount: Object.values(CASES).flatMap((item) => item.entity).length,
      assertions: results.length,
      renderedHeadings,
      results,
    }, null, 2)}\n`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
