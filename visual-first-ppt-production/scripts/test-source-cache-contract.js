#!/usr/bin/env node

"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const scripts = __dirname;
const inspect = path.join(scripts, "inspect-input-files.js");
const narrative = path.join(scripts, "build-narrative-context.js");
const workflow = path.join(scripts, "workflow-state.js");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "visual-first-cache-test-"));
const bin = path.join(temp, "bin");
const fixture = path.join(temp, "fixture");
const docx = path.join(temp, "input.docx");
const cache = path.join(temp, "source-index.json");
const context = path.join(temp, "narrative-context.json");
const state = path.join(temp, "workflow-state.json");
const extractionLog = path.join(temp, "native-extractions.log");
const isWindows = process.platform === "win32";

function resolveCommand(name) {
  const locator = isWindows
    ? spawnSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Command '${name}' -ErrorAction Stop).Source`], { encoding: "utf8" })
    : spawnSync("which", [name], { encoding: "utf8" });
  assert.strictEqual(locator.status, 0, `${name} is required for this contract test`);
  return locator.stdout.split(/\r?\n/).find(Boolean).trim();
}

fs.mkdirSync(bin);
const unzipExecutable = resolveCommand("unzip");
const zipExecutable = resolveCommand("zip");
let unzipWrapper;
if (isWindows) {
  unzipWrapper = path.join(bin, "unzip.cmd");
  fs.writeFileSync(unzipWrapper, [
    "@echo off",
    `echo extract>>"${extractionLog}"`,
    `"${unzipExecutable}" %*`,
    "",
  ].join("\r\n"));
} else {
  unzipWrapper = path.join(bin, "unzip");
  fs.writeFileSync(unzipWrapper, [
    "#!/bin/sh",
    `printf 'extract\\n' >> '${extractionLog}'`,
    `exec '${unzipExecutable}' "$@"`,
    "",
  ].join("\n"), { mode: 0o755 });
}
const nodeUnzipWrapper = path.join(bin, "unzip-wrapper.js");
fs.writeFileSync(nodeUnzipWrapper, [
  "\"use strict\";",
  "const fs = require(\"fs\");",
  "const { spawnSync } = require(\"child_process\");",
  "const [unzip, log, ...args] = process.argv.slice(2);",
  "fs.appendFileSync(log, \"extract\\n\");",
  "const result = spawnSync(unzip, args, { encoding: null });",
  "if (result.stdout) process.stdout.write(result.stdout);",
  "if (result.stderr) process.stderr.write(result.stderr);",
  "process.exitCode = result.status === null ? 1 : result.status;",
  "",
].join("\n"));

function run(script, args, expectedStatus = 0) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      VISUAL_FIRST_UNZIP_COMMAND: process.execPath,
      VISUAL_FIRST_UNZIP_PREFIX_ARGS: JSON.stringify([nodeUnzipWrapper, unzipExecutable, extractionLog]),
    },
  });
  assert.strictEqual(result.status, expectedStatus, result.stderr || result.stdout);
  return result;
}

function extractionCount() {
  return fs.existsSync(extractionLog)
    ? fs.readFileSync(extractionLog, "utf8").trim().split(/\n/).filter(Boolean).length
    : 0;
}

function writeDocx(extra = "") {
  fs.rmSync(fixture, { recursive: true, force: true });
  fs.mkdirSync(path.join(fixture, "word"), { recursive: true });
  fs.writeFileSync(path.join(fixture, "[Content_Types].xml"), [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">",
    "<Default Extension=\"xml\" ContentType=\"application/xml\"/>",
    "<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>",
    "</Types>",
  ].join(""));
  fs.writeFileSync(path.join(fixture, "word", "document.xml"), [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>",
    "<w:p><w:r><w:t>受众：管理层；场合：季度经营评审；独立阅读。</w:t></w:r></w:p>",
    "<w:p><w:r><w:t>结论：转化率提升 18%，但交付周期仍是主要风险。</w:t></w:r></w:p>",
    "<w:p><w:r><w:t>行动：批准试点并明确负责人。</w:t></w:r></w:p>",
    `<w:p><w:r><w:t>不应出现在类型摘要中的全文细节 ${extra}</w:t></w:r></w:p>`,
    "</w:body></w:document>",
  ].join(""));
  const zipped = spawnSync(zipExecutable, ["-q", "-r", docx, "."], { cwd: fixture, encoding: "utf8" });
  assert.strictEqual(zipped.status, 0, zipped.stderr);
}

writeDocx("v1");
const first = run(inspect, ["--inspect-and-index", cache, docx]);
assert.match(first.stdout, /"cacheStatus": "created"/);
assert.match(first.stdout, /已完成一次性解码与索引/);
assert.doesNotMatch(first.stdout, /不应出现在类型摘要中的全文细节/);
assert.strictEqual(extractionCount(), 1, "first indexing must invoke DOCX extraction exactly once");

const cacheHit = run(inspect, ["--inspect-and-index", cache, docx]);
assert.match(cacheHit.stdout, /"cacheStatus": "hit"/);
assert.strictEqual(extractionCount(), 1, "unchanged cache hit must not invoke DOCX extraction");

const built = run(narrative, ["--index", cache, "--output", context, "--request", "请制作管理汇报型演示"]);
assert.match(built.stdout, /"cacheStatus":"hit"/);
assert.match(built.stdout, /"sourceFileRead":false/);
assert.strictEqual(extractionCount(), 1, "narrative context must not invoke DOCX extraction");
const bounded = JSON.parse(fs.readFileSync(context, "utf8"));
assert.strictEqual(bounded.cacheReuse.sourceFileRead, false);
assert.ok(bounded.bounds.actualEntries <= bounded.bounds.maxEntries);
assert.ok(bounded.bounds.actualCharacters <= bounded.bounds.maxCharacters);

const missing = run(narrative, ["--index", path.join(temp, "missing.json"), "--output", context], 1);
assert.match(missing.stderr, /does not exist/);
const directSource = run(narrative, ["--index", docx, "--output", context], 1);
assert.match(directSource.stderr, /direct DOCX\/PDF\/source input is prohibited/);
assert.strictEqual(extractionCount(), 1, "direct DOCX input must fail without invoking native extraction");

run(workflow, ["init", "--state", state, "--project", "cache-contract"]);
run(workflow, ["record-source-cache", "--state", state, "--source-cache", cache, "--evidence", "one-time decode complete"]);
run(workflow, ["approve", "--state", state, "--stage", "type_approved", "--evidence", "用户确认类型"]);
run(workflow, ["record-narrative-context", "--state", state, "--narrative-context", context, "--evidence", "cache hit bounded context"]);
run(workflow, ["approve", "--state", state, "--stage", "narrative_approved", "--evidence", "用户确认叙事"]);

writeDocx("v2");
const rebuilt = run(inspect, ["--inspect-and-index", cache, docx]);
assert.match(rebuilt.stdout, /"cacheStatus": "rebuilt"/);
assert.match(rebuilt.stdout, /source-(?:size|mtime|hash)-changed/);
assert.strictEqual(extractionCount(), 2, "changed source must rebuild with one new extraction");

run(narrative, ["--index", cache, "--output", context, "--request", "请制作管理汇报型演示"]);
assert.strictEqual(extractionCount(), 2, "re-entering narrative after rebuild must not extract DOCX");

process.stdout.write(`${JSON.stringify({
  passed: true,
  inspectAndIndexExecutionsInNormalFlow: 1,
  docxNativeExtractionsInNormalFlow: 1,
  unchangedCacheHitExtractions: 0,
  narrativeSourceReads: 0,
  rebuildExtractionsAfterSourceChange: 1,
  workflowStateSchema: JSON.parse(fs.readFileSync(state, "utf8")).schema,
})}\n`);
