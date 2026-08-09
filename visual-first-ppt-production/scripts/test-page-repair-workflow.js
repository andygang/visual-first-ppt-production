#!/usr/bin/env node

"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { spawnSync } = require("child_process");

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

function makePng(fill) {
  const width = 160;
  const height = 90;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = Array.from({ length: height }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, fill)]));
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

function sha(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function run(script, args) {
  const result = spawnSync(process.execPath, [path.join(__dirname, script), ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${script} failed:\n${result.stderr || result.stdout}`);
  return result.stdout.trim() ? JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1)) : {};
}

function read(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function initialize(root, pages) {
  const state = path.join(root, "state.json");
  const packets = path.join(root, "packets.json");
  fs.writeFileSync(packets, JSON.stringify({
    packets: Array.from({ length: pages }, (_, index) => ({
      slideNumber: index + 1,
      pageClass: "content",
      pageSystem: "standard",
      title: `第${index + 1}页`,
      exactCopyPolicy: {
        visibleCopyWhitelist: `仅批准中文文案${index + 1}`,
        forbidExtraCopy: true,
        forbidAutomaticTranslation: true,
      },
      complexity: { level: "medium" },
    })),
  }), "utf8");
  run("workflow-state.js", ["init", "--state", state, "--project", "repair-fixture"]);
  for (const stage of ["type_approved", "narrative_approved", "storyboard_approved", "visual_direction_approved"]) {
    run("workflow-state.js", ["approve", "--state", state, "--stage", stage, "--evidence", `用户明确批准${stage}`]);
  }
  run("workflow-state.js", ["start-pdf", "--state", state, "--expected-pages", String(pages), "--packets", packets, "--output-dir", path.join(root, "pages"), "--evidence", "开始PDF生产"]);
  return { state, packets };
}

function writeDefects(root, name, severity = "critical") {
  const file = path.join(root, name);
  fs.writeFileSync(file, JSON.stringify([{
    type: "extra-copy",
    severity,
    region: "bottom warning strip, right-side English sentence",
    observed: "出现未批准的英文说明",
    expected: "删除英文说明，只保留批准的中文警示",
    allowedChanges: ["remove the unapproved English sentence"],
    preserve: ["Chinese warning strip, its icon, position, size and orange border"],
  }]), "utf8");
  return file;
}

function recordInitial(state, slide, image) {
  run("workflow-state.js", [
    "record-page", "--state", state, "--slide", String(slide), "--image", image,
    "--page-class", "content", "--page-system", "standard", "--agent", slide % 2 ? "imagegen_a" : "imagegen_b",
    "--attempt", "initial", "--evidence", "ImageGen首次页面完成",
  ]);
}

function testAcceptedEdit(root) {
  const dir = path.join(root, "accept");
  fs.mkdirSync(dir, { recursive: true });
  const { state } = initialize(dir, 1);
  const original = path.join(dir, "original.png");
  const edited = path.join(dir, "edited.png");
  fs.writeFileSync(original, makePng(230));
  fs.writeFileSync(edited, makePng(220));
  recordInitial(state, 1, original);
  const current = read(state).artifacts.pdfProduction.pages[0];
  const defects = writeDefects(dir, "defects.json");
  run("workflow-state.js", [
    "inspect-page", "--state", state, "--slide", "1", "--page-sha256", current.sha256,
    "--status", "repair-local", "--agent", "checker", "--details", "仅有底部多余英文",
    "--defects", defects, "--evidence", "结构化质检完成",
  ]);
  const repair = read(state).artifacts.pdfProduction.localEditQueue[0];
  const repairPacket = path.join(dir, "repair.json");
  run("build-page-repair-packet.js", ["--state", state, "--repair-id", repair.repairId, "--output", repairPacket]);
  const packet = read(repairPacket);
  assert.strictEqual(packet.operation, "imagegen-edit");
  assert.deepStrictEqual(packet.requiredToolInput.referenced_image_paths, [repair.sourceImagePath]);
  assert.match(packet.prompt, /Do not redesign or regenerate the whole slide/);
  assert.match(packet.prompt, /remove the unapproved English sentence/);
  run("workflow-state.js", [
    "record-page", "--state", state, "--slide", "1", "--image", edited,
    "--page-class", "content", "--page-system", "standard", "--agent", "imagegen_a",
    "--attempt", "local-edit", "--repair-id", repair.repairId, "--evidence", "ImageGen局部编辑完成",
  ]);
  const editedPage = read(state).artifacts.pdfProduction.pages[0];
  run("workflow-state.js", [
    "verify-repair", "--state", state, "--repair-id", repair.repairId,
    "--page-sha256", editedPage.sha256, "--status", "accept",
    "--details", "英文已删除，目标区域外无变化", "--evidence", "原图与修订图对照通过",
  ]);
  const finalState = read(state);
  assert.strictEqual(finalState.artifacts.pdfProduction.localEditQueue[0].status, "completed");
  assert.strictEqual(finalState.artifacts.pdfProduction.latestSchedule.assemblyReady, true);
  assert.strictEqual(finalState.artifacts.pdfProduction.pageVersions.length, 2);
}

function testRejectedEditRollback(root) {
  const dir = path.join(root, "reject");
  fs.mkdirSync(dir, { recursive: true });
  const { state } = initialize(dir, 1);
  const original = path.join(dir, "original.png");
  const edited = path.join(dir, "edited.png");
  fs.writeFileSync(original, makePng(210));
  fs.writeFileSync(edited, makePng(190));
  recordInitial(state, 1, original);
  const originalPage = read(state).artifacts.pdfProduction.pages[0];
  const defects = writeDefects(dir, "defects.json");
  run("workflow-state.js", ["inspect-page", "--state", state, "--slide", "1", "--page-sha256", originalPage.sha256, "--status", "repair-local", "--agent", "checker", "--details", "局部多余英文", "--defects", defects, "--evidence", "质检完成"]);
  const repair = read(state).artifacts.pdfProduction.localEditQueue[0];
  run("workflow-state.js", ["record-page", "--state", state, "--slide", "1", "--image", edited, "--page-class", "content", "--page-system", "standard", "--agent", "imagegen_b", "--attempt", "local-edit", "--repair-id", repair.repairId, "--evidence", "局部编辑完成"]);
  const editedPage = read(state).artifacts.pdfProduction.pages[0];
  run("workflow-state.js", ["verify-repair", "--state", state, "--repair-id", repair.repairId, "--page-sha256", editedPage.sha256, "--status", "reject", "--details", "英文删除但整体布局发生变化", "--evidence", "对照检查拒绝修订"]);
  const finalState = read(state);
  const restored = finalState.artifacts.pdfProduction.pages[0];
  assert.strictEqual(restored.sha256, originalPage.sha256);
  assert.strictEqual(sha(restored.imagePath), originalPage.sha256);
  assert.strictEqual(finalState.artifacts.pdfProduction.localEditQueue[0].attempts, 1);
  assert.strictEqual(finalState.artifacts.pdfProduction.localEditQueue[0].status, "rejected");
  assert.deepStrictEqual(finalState.artifacts.pdfProduction.latestSchedule.queues.localEdit, []);
  assert.deepStrictEqual(finalState.artifacts.pdfProduction.latestSchedule.queues.userReview, []);
  assert.deepStrictEqual(finalState.artifacts.pdfProduction.latestSchedule.queues.fullRegeneration, [1]);
}

function testNoncriticalIgnored(root) {
  const dir = path.join(root, "ignored");
  fs.mkdirSync(dir, { recursive: true });
  const { state } = initialize(dir, 1);
  const original = path.join(dir, "original.png");
  fs.writeFileSync(original, makePng(205));
  recordInitial(state, 1, original);
  const page = read(state).artifacts.pdfProduction.pages[0];
  const defects = writeDefects(dir, "defects.json", "high");
  run("workflow-state.js", [
    "inspect-page", "--state", state, "--slide", "1", "--page-sha256", page.sha256,
    "--status", "repair-local", "--agent", "checker", "--details", "非关键级额外英文",
    "--defects", defects, "--evidence", "非关键问题按首版速度规则忽略",
  ]);
  const finalState = read(state);
  const inspection = finalState.artifacts.pdfProduction.pageInspections[0];
  assert.strictEqual(inspection.status, "pass");
  assert.strictEqual(inspection.requestedStatus, "repair-local");
  assert.strictEqual(inspection.defects.length, 0);
  assert.strictEqual(inspection.ignoredDefects.length, 1);
  assert.strictEqual(finalState.artifacts.pdfProduction.localEditQueue.length, 0);
  assert.strictEqual(finalState.artifacts.pdfProduction.latestSchedule.assemblyReady, true);
}

function testSystemicEscalation(root) {
  const dir = path.join(root, "systemic");
  fs.mkdirSync(dir, { recursive: true });
  const { state } = initialize(dir, 2);
  const image1 = path.join(dir, "one.png");
  const image2 = path.join(dir, "two.png");
  fs.writeFileSync(image1, makePng(200));
  fs.writeFileSync(image2, makePng(201));
  const defects = writeDefects(dir, "defects.json");
  for (const [slide, image] of [[1, image1], [2, image2]]) {
    recordInitial(state, slide, image);
    const page = read(state).artifacts.pdfProduction.pages.find((item) => item.slideNumber === slide);
    run("workflow-state.js", ["inspect-page", "--state", state, "--slide", String(slide), "--page-sha256", page.sha256, "--status", "repair-local", "--agent", "checker", "--details", "同一页面体系出现额外英文", "--defects", defects, "--evidence", "结构化质检完成"]);
  }
  let current = read(state);
  const fix = current.artifacts.pdfProduction.upstreamFixQueue.find((item) => item.status === "queued");
  assert.ok(fix);
  assert.deepStrictEqual(fix.affectedSlides, [1, 2]);
  assert.ok(current.artifacts.pdfProduction.localEditQueue.every((item) => item.status === "superseded-by-upstream-fix"));
  run("workflow-state.js", ["resolve-upstream-fix", "--state", state, "--fix-id", fix.fixId, "--evidence", "已在共享提示词中禁止额外英文"]);
  current = read(state);
  assert.strictEqual(current.artifacts.pdfProduction.upstreamFixQueue[0].status, "resolved");
  assert.deepStrictEqual(current.artifacts.pdfProduction.latestSchedule.queues.fullRegeneration, [1, 2]);
}

function testPhysicalDeduplication(root) {
  const dir = path.join(root, "physical-dedup");
  fs.mkdirSync(dir, { recursive: true });
  const { state } = initialize(dir, 1);
  const pagesDir = path.join(dir, "pages");
  fs.mkdirSync(pagesDir, { recursive: true });
  const incomingOne = path.join(pagesDir, "incoming-slide-001.png");
  fs.writeFileSync(incomingOne, makePng(180));
  recordInitial(state, 1, incomingOne);
  assert.ok(!fs.existsSync(incomingOne));
  assert.ok(fs.existsSync(path.join(pagesDir, "slide-001-v001.png")));
  assert.ok(!fs.existsSync(path.join(pagesDir, "slide-001.png")));

  const incomingDuplicate = path.join(pagesDir, "incoming-slide-001-retry.png");
  fs.writeFileSync(incomingDuplicate, makePng(180));
  run("workflow-state.js", [
    "record-page", "--state", state, "--slide", "1", "--image", incomingDuplicate,
    "--page-class", "content", "--page-system", "standard", "--agent", "imagegen_a",
    "--attempt", "retry", "--evidence", "相同哈希重试结果",
  ]);
  const production = read(state).artifacts.pdfProduction;
  assert.ok(!fs.existsSync(incomingDuplicate));
  assert.strictEqual(production.pageVersions.length, 1);
  assert.strictEqual(production.pages[0].duplicateContent, true);
  assert.strictEqual(fs.readdirSync(pagesDir).filter((name) => /\.(?:png|jpe?g)$/i.test(name)).length, 1);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "visual-first-repair-test-"));
try {
  testAcceptedEdit(root);
  testRejectedEditRollback(root);
  testNoncriticalIgnored(root);
  testSystemicEscalation(root);
  testPhysicalDeduplication(root);
  process.stdout.write(`${JSON.stringify({
    passed: true,
    cases: ["accepted-critical-local-edit", "rejected-critical-edit-rolls-back", "noncritical-defect-ignored", "systemic-critical-defect-escalates", "single-file-content-deduplication"],
    localEditAttemptLimit: 1,
    sourceRevisionPreserved: true,
  })}\n`);
} catch (error) {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
}
