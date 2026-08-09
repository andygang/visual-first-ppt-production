#!/usr/bin/env node

"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { spawnSync } = require("child_process");

const validator = path.join(__dirname, "validate-generated-page.js");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "visual-first-geometry-test-"));

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([size, typeBytes, data, checksum]);
}

function makePng(width, height) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y += 1) rows.push(Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 245)]));
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

function fixture(name, width, height) {
  const output = path.join(temp, name);
  fs.writeFileSync(output, makePng(width, height));
  return output;
}

function run(args, expectedStatus = 0) {
  const result = spawnSync(process.execPath, [validator, ...args], { encoding: "utf8" });
  assert.strictEqual(result.status, expectedStatus, result.stderr || result.stdout);
  return result;
}

const source = fixture("source-1671x941.png", 1671, 941);
const record = path.join(temp, "geometry.json");
const accepted = run(["--image", source, "--min-width", "1600", "--min-height", "900", "--delivery-width", "1920", "--delivery-height", "1080", "--ratio", "16:9", "--ratio-tolerance", "0.005", "--record", record]);
const result = JSON.parse(accepted.stdout.trim());
const evidence = JSON.parse(fs.readFileSync(record, "utf8"));
assert.strictEqual(result.acceptedImage, source);
assert.strictEqual(result.deliveryMappingRequired, true);
assert.strictEqual(evidence.generatedGeometry.width, 1671);
assert.strictEqual(evidence.generatedGeometry.height, 941);
assert.strictEqual(evidence.deliveryGeometry.width, 1920);
assert.strictEqual(evidence.deliveryMapping.reencodeSource, false);

const tooSmall = fixture("too-small.png", 1500, 844);
run(["--image", tooSmall, "--min-width", "1600", "--min-height", "900", "--delivery-width", "1920", "--delivery-height", "1080", "--ratio", "16:9", "--record", path.join(temp, "small.json")], 1);
const wrongRatio = fixture("wrong-ratio.png", 1600, 1000);
run(["--image", wrongRatio, "--min-width", "1600", "--min-height", "900", "--delivery-width", "1920", "--delivery-height", "1080", "--ratio", "16:9", "--record", path.join(temp, "ratio.json")], 1);

process.stdout.write(`${JSON.stringify({ passed: true, acceptedGeneratedGeometry: "1671x941", deliveryGeometry: "1920x1080", sourceReencoded: false, tooSmallRejected: true, wrongRatioRejected: true })}\n`);
