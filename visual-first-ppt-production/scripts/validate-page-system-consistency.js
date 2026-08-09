#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");

function parseArgs(argv) {
  const options = { tolerance: 0.005 };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--packets") options.packets = argv[++index];
    else if (value === "--observations") options.observations = argv[++index];
    else if (value === "--output") options.output = argv[++index];
    else if (value === "--tolerance") options.tolerance = Number(argv[++index]);
    else if (value === "--help" || value === "-h") {
      process.stdout.write("Usage: node validate-page-system-consistency.js --packets <packets.json> --observations <observations.json> --output <report.json> [--tolerance 0.005]\n");
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.packets || !options.observations || !options.output) {
    throw new Error("--packets, --observations, and --output are required");
  }
  if (!Number.isFinite(options.tolerance) || options.tolerance < 0 || options.tolerance > 0.05) {
    throw new Error("--tolerance must be between 0 and 0.05");
  }
  return options;
}

function normalizeHex(value) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : value;
}

function compareValue(expected, actual, tolerance, field, issues) {
  if (typeof expected === "number" && typeof actual === "number") {
    if (Math.abs(expected - actual) > tolerance) issues.push(`${field}: expected ${expected}, observed ${actual}`);
    return;
  }
  if (normalizeHex(expected) !== normalizeHex(actual)) issues.push(`${field}: expected ${expected}, observed ${actual}`);
}

function compareObject(expected, actual, tolerance, prefix, issues) {
  if (!expected || !actual || typeof expected !== "object" || typeof actual !== "object") {
    issues.push(`${prefix}: missing structured observation`);
    return;
  }
  for (const [key, value] of Object.entries(expected)) {
    compareValue(value, actual[key], tolerance, `${prefix}.${key}`, issues);
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const packetsPath = path.resolve(options.packets);
  const observationsPath = path.resolve(options.observations);
  const outputPath = path.resolve(options.output);
  const packetDocument = JSON.parse(fs.readFileSync(packetsPath, "utf8"));
  const observationDocument = JSON.parse(fs.readFileSync(observationsPath, "utf8"));
  const packets = packetDocument.packets || [];
  const observations = observationDocument.pages || [];
  if (!packets.length) throw new Error("Packet document has no pages");
  if (!observations.length) throw new Error("Observation document has no pages");
  const observationMap = new Map(observations.map((item) => [item.slideNumber, item]));
  const declaredColors = new Set((packetDocument.documentColorSystem?.allColors || []).map(normalizeHex));
  if (!declaredColors.size) throw new Error("Packet document has no declared document color system");
  const commonContract = packetDocument.commonElementContract;
  if (!commonContract) throw new Error("Packet document has no fixed common-element contract");
  const failures = [];

  const contentPackets = packets.filter((packet) => packet.pageClass === "content" && packet.pageSystem === "standard");
  const referencePacket = contentPackets.find((packet) => packet.referenceRole === "system-anchor") || contentPackets[0];
  const reference = referencePacket ? observationMap.get(referencePacket.slideNumber) : null;
  if (referencePacket && (!reference || reference.visuallyReviewed !== true)) {
    failures.push({ slideNumber: referencePacket.slideNumber, issues: ["standard reference page lacks completed visual observation"] });
  }

  for (const packet of packets) {
    const observation = observationMap.get(packet.slideNumber);
    const issues = [];
    if (!observation) {
      issues.push("missing visual observation");
    } else {
      if (observation.visuallyReviewed !== true) issues.push("visual judgment not completed");
      for (const color of observation.usedColors || []) {
        if (!declaredColors.has(normalizeHex(color))) issues.push(`undeclared color: ${color}`);
      }
      for (const role of observation.chartColorRoles || []) {
        if (!Object.prototype.hasOwnProperty.call(packetDocument.documentColorSystem.roles || {}, role)) {
          issues.push(`undeclared chart color role: ${role}`);
        }
      }
      if ((observation.chartColorRoles || []).length) {
        const expectedOrder = packetDocument.documentColorSystem.chartRoleOrder || [];
        if (JSON.stringify(observation.chartColorRoles) !== JSON.stringify(expectedOrder)) {
          issues.push(`chart color role order: expected ${expectedOrder.join(" > ")}, observed ${observation.chartColorRoles.join(" > ")}`);
        }
      }
      if (packet.pageClass === "content" && packet.pageSystem === "standard") {
        compareObject(commonContract.title, observation.title, options.tolerance, "title", issues);
        compareObject(commonContract.pageNumber, observation.pageNumber, options.tolerance, "pageNumber", issues);
        compareObject(commonContract.footer, observation.footer, options.tolerance, "footer", issues);
        compareObject(commonContract.logo, observation.logo, options.tolerance, "logo", issues);
        compareValue(commonContract.safeMargin, observation.safeMargin, options.tolerance, "safeMargin", issues);
        compareValue(commonContract.backgroundId, observation.backgroundId, options.tolerance, "backgroundId", issues);
        compareValue(commonContract.chromeId, observation.chromeId, options.tolerance, "chromeId", issues);
      }
    }
    if (issues.length) failures.push({ slideNumber: packet.slideNumber, pageClass: packet.pageClass, pageSystem: packet.pageSystem, issues });
  }

  const selectiveRegenerationSlides = [...new Set(failures.map((failure) => failure.slideNumber))].sort((left, right) => left - right);
  const report = {
    script: path.basename(__filename),
    packets: packetsPath,
    observations: observationsPath,
    pageCount: packets.length,
    visuallyReviewedPages: observations.filter((item) => item.visuallyReviewed === true).length,
    standardContentReferenceSlide: referencePacket?.slideNumber || null,
    declaredColorCount: declaredColors.size,
    valid: failures.length === 0,
    failures,
    selectiveRegenerationSlides,
    note: "Structured comparison supports but does not replace the required bounded visual judgment.",
  };
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify({ output: outputPath, valid: report.valid, selectiveRegenerationSlides })}\n`);
  if (!report.valid) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
