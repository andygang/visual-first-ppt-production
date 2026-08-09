#!/usr/bin/env node

"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const scripts = __dirname;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "visual-first-hydration-test-"));
const pdf = path.join(temp, "source.pdf");
const extracted = path.join(temp, "source-extracted.txt");
const registryIndex = path.join(temp, "registry-index.json");
const contentIndex = path.join(temp, "content-index.json");
const hydratedIndex = path.join(temp, "hydrated-index.json");
const mapPath = path.join(temp, "hydration-map.json");
const state = path.join(temp, "state.json");
const context = path.join(temp, "narrative-context.json");

function run(script, args, expectedStatus = 0) {
  const result = spawnSync(process.execPath, [path.join(scripts, script), ...args], { encoding: "utf8" });
  assert.strictEqual(result.status, expectedStatus, result.stderr || result.stdout);
  return result;
}

fs.writeFileSync(pdf, "%PDF-1.4\n% fixture metadata-only PDF\n", "ascii");
fs.writeFileSync(extracted, [
  "page:1",
  "受众：管理层；用途：独立阅读。",
  "核心结论：收入增长18%，但交付周期仍是主要风险。",
  "关键证据：本季度新增客户42家，续约率达到91%。",
  "行动建议：批准两阶段试点并明确负责人。",
].join("\n"), "utf8");

run("inspect-input-files.js", ["--inspect-and-index", registryIndex, pdf]);
const registry = JSON.parse(fs.readFileSync(registryIndex, "utf8"));
assert.strictEqual(registry.sources[0].kind, "pdf");
assert.strictEqual(registry.sources[0].decodeStatus, "not-applicable");
assert.strictEqual(registry.sources[0].content, undefined);

run("workflow-state.js", ["init", "--state", state, "--project", "hydration-test", "--source-mode", "local"]);
run("workflow-state.js", ["record-source-cache", "--state", state, "--source-cache", registryIndex, "--evidence", "PDF source fingerprint registered"]);
run("workflow-state.js", ["approve", "--state", state, "--stage", "type_approved", "--evidence", "用户确认阅读型"]);
const premature = run("validate-workflow-gate.js", ["--state", state, "--gate", "source-readiness"], 1);
assert.match(premature.stderr, /hydrated source content/i);
const prematureNarrative = run("build-narrative-context.js", ["--index", registryIndex, "--output", context, "--request", "生成阅读型报告"], 1);
assert.match(prematureNarrative.stderr, /not hydrated/i);

run("inspect-input-files.js", ["--inspect-and-index", contentIndex, extracted]);
fs.writeFileSync(mapPath, `${JSON.stringify({ S01: "S01" }, null, 2)}\n`, "utf8");
run("hydrate-source-index.js", ["--registry", registryIndex, "--content-index", contentIndex, "--map", mapPath, "--output", hydratedIndex]);
const hydrated = JSON.parse(fs.readFileSync(hydratedIndex, "utf8"));
assert.strictEqual(hydrated.sources.length, 1);
assert.strictEqual(hydrated.sources[0].path, path.resolve(pdf));
assert.strictEqual(hydrated.sources[0].sourceBytesSha256, registry.sources[0].sourceBytesSha256);
assert.strictEqual(hydrated.sources[0].decodeStatus, "complete");
assert.strictEqual(hydrated.sources[0].contentProvenance.originalSourceSha256, registry.sources[0].sourceBytesSha256);

run("workflow-state.js", ["hydrate-source-cache", "--state", state, "--source-cache", hydratedIndex, "--evidence", "PDF page text hydrated against locked SHA-256"]);
const readyResult = run("validate-workflow-gate.js", ["--state", state, "--gate", "source-readiness"]);
assert.match(readyResult.stdout, /"contentReadiness":"content_ready"/);
run("build-narrative-context.js", ["--index", hydratedIndex, "--output", context, "--request", "生成阅读型报告"]);
run("workflow-state.js", ["record-narrative-context", "--state", state, "--narrative-context", context, "--evidence", "bounded hydrated cache context"]);
const persisted = JSON.parse(fs.readFileSync(state, "utf8"));
assert.strictEqual(persisted.schema, "visual-first-ppt-workflow-state/v11");
assert.strictEqual(persisted.artifacts.sourceRegistry.sourceFingerprints[0].sha256, registry.sources[0].sourceBytesSha256);
assert.strictEqual(persisted.artifacts.sourceCache.contentReadiness.status, "content_ready");

const changedRegistryIndex = path.join(temp, "changed-registry-index.json");
const changedHydratedIndex = path.join(temp, "changed-hydrated-index.json");
fs.appendFileSync(pdf, "% changed source bytes\n", "ascii");
run("inspect-input-files.js", ["--inspect-and-index", changedRegistryIndex, pdf]);
run("hydrate-source-index.js", ["--registry", changedRegistryIndex, "--content-index", contentIndex, "--map", mapPath, "--output", changedHydratedIndex]);
const replacement = run("workflow-state.js", ["hydrate-source-cache", "--state", state, "--source-cache", changedHydratedIndex, "--evidence", "attempt changed source hydration"], 1);
assert.match(replacement.stderr, /does not match the locked source registry/i);

process.stdout.write(`${JSON.stringify({
  passed: true,
  initialPdfRead: "metadata-only",
  typeApprovalPreserved: persisted.currentStage === "type_approved",
  contentReadiness: persisted.artifacts.sourceCache.contentReadiness.status,
  originalSourceShaBound: true,
  changedSourceRejected: true,
})}\n`);
