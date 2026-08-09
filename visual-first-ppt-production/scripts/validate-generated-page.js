#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { PDFDocument } = require("pdf-lib");

function sha256(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function parseArgs(argv) {
  const options = { ratioTolerance: 0.005 };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === "--image") options.image = argv[++i];
    else if (value === "--min-width") options.minWidth = Number(argv[++i]);
    else if (value === "--min-height") options.minHeight = Number(argv[++i]);
    else if (value === "--delivery-width") options.deliveryWidth = Number(argv[++i]);
    else if (value === "--delivery-height") options.deliveryHeight = Number(argv[++i]);
    else if (value === "--ratio") options.ratio = argv[++i];
    else if (value === "--ratio-tolerance") options.ratioTolerance = Number(argv[++i]);
    else if (value === "--record") options.record = argv[++i];
    else throw new Error(`Unknown option: ${value}`);
  }
  for (const key of ["minWidth", "minHeight", "deliveryWidth", "deliveryHeight"]) {
    if (!Number.isInteger(options[key]) || options[key] < 1) throw new Error(`Invalid positive integer: ${key}`);
  }
  if (!options.image || !options.ratio || !options.record) {
    throw new Error("--image, --min-width, --min-height, --delivery-width, --delivery-height, --ratio, and --record are required");
  }
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(options.ratio);
  if (!match) throw new Error(`Invalid ratio: ${options.ratio}`);
  options.expectedRatio = Number(match[1]) / Number(match[2]);
  if (!(options.ratioTolerance >= 0 && options.ratioTolerance <= 0.02)) throw new Error("--ratio-tolerance must be between 0 and 0.02");
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const imagePath = path.resolve(options.image);
  if (!fs.existsSync(imagePath) || !fs.statSync(imagePath).isFile()) throw new Error(`Generated image does not exist: ${imagePath}`);
  const bytes = fs.readFileSync(imagePath);
  const pdf = await PDFDocument.create();
  const extension = path.extname(imagePath).toLowerCase();
  const image = extension === ".png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  if (image.width < options.minWidth || image.height < options.minHeight) {
    throw new Error(`Generated page resolution is too low: ${image.width}x${image.height}; minimum ${options.minWidth}x${options.minHeight}`);
  }
  const ratio = image.width / image.height;
  const relativeRatioError = Math.abs(ratio - options.expectedRatio) / options.expectedRatio;
  if (relativeRatioError > options.ratioTolerance) {
    throw new Error(`Generated page ratio mismatch: ${image.width}x${image.height}; relative error ${relativeRatioError}`);
  }
  const record = {
    script: path.basename(__filename),
    valid: true,
    generatedGeometry: { width: image.width, height: image.height, ratio, minimumWidth: options.minWidth, minimumHeight: options.minHeight, relativeRatioError },
    deliveryGeometry: { width: options.deliveryWidth, height: options.deliveryHeight, ratio: options.ratio },
    deliveryMapping: { method: "whole-image-fit-to-pdf-page", crop: false, padding: false, overlay: false, reencodeSource: false },
    acceptedImage: imagePath,
    acceptedSha256: sha256(bytes),
  };
  const recordPath = path.resolve(options.record);
  fs.mkdirSync(path.dirname(recordPath), { recursive: true });
  fs.writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify({ valid: true, acceptedImage: imagePath, deliveryMappingRequired: image.width !== options.deliveryWidth || image.height !== options.deliveryHeight, record: recordPath })}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message || error}\n`);
  process.exit(1);
});
