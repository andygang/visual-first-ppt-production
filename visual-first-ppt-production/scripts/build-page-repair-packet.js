#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const { readState } = require("./lib/workflow-state");

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--state") options.state = argv[++index];
    else if (value === "--repair-id") options.repairId = argv[++index];
    else if (value === "--output") options.output = argv[++index];
    else if (value === "--help" || value === "-h") {
      process.stdout.write("Usage: node build-page-repair-packet.js --state <state.json> --repair-id <id> --output <repair.json>\n");
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  for (const key of ["state", "repairId", "output"]) {
    if (!options[key]) throw new Error(`--${key === "repairId" ? "repair-id" : key} is required`);
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const { state } = readState(options.state);
  if (state.currentStage !== "pdf_production") throw new Error("Repair packets can be built only during pdf_production");
  const production = state.artifacts.pdfProduction;
  const repair = (production.localEditQueue || []).find((item) => item.repairId === options.repairId);
  if (!repair || repair.status !== "queued") throw new Error("The requested repair is not queued");
  if (repair.attempts >= repair.maxAttempts) throw new Error("The local repair attempt limit has been reached");
  const page = production.pages.find((item) => item.slideNumber === repair.slideNumber);
  if (!page || page.sha256 !== repair.sourceSha256) throw new Error("The queued repair source is stale");
  if (!fs.existsSync(repair.sourceImagePath)) throw new Error(`Repair source image does not exist: ${repair.sourceImagePath}`);
  const packets = JSON.parse(fs.readFileSync(production.packetsPath, "utf8"));
  const productionPacket = (packets.packets || []).find((item) => item.slideNumber === repair.slideNumber);
  if (!productionPacket) throw new Error(`Production packet is missing slide ${repair.slideNumber}`);

  const allowedChanges = [...new Set(repair.defects.flatMap((defect) => defect.allowedChanges))];
  const preserve = [...new Set([
    "canvas size and aspect ratio",
    "all approved Chinese copy outside the target region",
    "layout, spacing, hierarchy, colors, typography, icons, imagery, page chrome, title and page number",
    ...repair.defects.flatMap((defect) => defect.preserve),
  ])];
  const defectInstructions = repair.defects.map((defect) => [
    `- Defect ${defect.defectId}`,
    `  Type: ${defect.type}; severity: ${defect.severity}`,
    `  Target region: ${typeof defect.region === "string" ? defect.region : JSON.stringify(defect.region)}`,
    `  Observed: ${defect.observed}`,
    `  Required result: ${defect.expected}`,
    `  Allowed change: ${defect.allowedChanges.length ? defect.allowedChanges.join("; ") : "only the pixels necessary to achieve the required result"}`,
  ].join("\n")).join("\n");

  const result = {
    schema: "visual-first-ppt-page-repair/v1",
    repairId: repair.repairId,
    slideNumber: repair.slideNumber,
    sourceImagePath: repair.sourceImagePath,
    sourceSha256: repair.sourceSha256,
    pageSystem: repair.pageSystem,
    attempt: 1,
    maxAttempts: 1,
    operation: "imagegen-edit",
    requiredToolInput: {
      referenced_image_paths: [repair.sourceImagePath],
    },
    defects: repair.defects,
    allowedChanges,
    preserve,
    originalProductionPacket: {
      pageClass: productionPacket.pageClass,
      pageSystem: productionPacket.pageSystem,
      title: productionPacket.title,
      exactCopyPolicy: productionPacket.exactCopyPolicy || null,
    },
    prompt: [
      "Edit the referenced complete slide image. Do not redesign or regenerate the whole slide.",
      "Apply only the defect corrections listed below. Everything not explicitly listed is locked.",
      "",
      defectInstructions,
      "",
      `[PRESERVE EXACTLY]\n- ${preserve.join("\n- ")}`,
      "",
      "[BOUNDARY]",
      "- Keep the same canvas dimensions and 16:9 aspect ratio.",
      "- Do not add translations, English explanations, new labels, new data, or decorative copy.",
      "- Do not change style, composition, layout, color, typography, iconography, imagery, title, footer, page number, or spacing outside the target region.",
      "- Return one edited complete-slide raster image only.",
    ].join("\n"),
    verification: {
      compareAgainstSource: true,
      requireDefectResolved: true,
      rejectOnUntargetedLayoutOrStyleChange: true,
      rejectOnNewCopyOrData: true,
      onReject: "restore-original-and-follow-recorded-fallback",
    },
  };
  const output = path.resolve(options.output);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify({
    script: path.basename(__filename),
    output,
    repairId: repair.repairId,
    slideNumber: repair.slideNumber,
    sourceImagePath: repair.sourceImagePath,
    operation: result.operation,
  })}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}

