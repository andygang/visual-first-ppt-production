#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const { readState } = require("./lib/workflow-state");
const { scheduleProduction } = require("./lib/production-scheduler");

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--state") options.state = argv[++index];
    else if (value === "--packets") options.packets = argv[++index];
    else if (value === "--markdown") options.markdown = argv[++index];
    else if (value === "--json") options.json = argv[++index];
    else if (value === "--help" || value === "-h") {
      process.stdout.write("Usage: node pdf-production-status.js --state <state.json> [--packets <packets.json>] [--markdown <progress.md>] [--json <progress.json>]\n");
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.state) throw new Error("--state is required");
  return options;
}

function recentAverageMs(production) {
  const durations = production.pages.map((page) => page.durationMs).filter((value) => Number.isFinite(value) && value > 0).slice(-8);
  if (durations.length) return durations.reduce((sum, value) => sum + value, 0) / durations.length;
  const batches = production.batches.map((batch) => batch.durationMs).filter((value) => Number.isFinite(value) && value > 0).slice(-4);
  if (!batches.length) return null;
  return batches.reduce((sum, value) => sum + value, 0) / batches.length;
}

function progressBar(done, total, width = 20) {
  const filled = total ? Math.round((done / total) * width) : 0;
  return `${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}`;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const loaded = readState(path.resolve(options.state));
  const production = loaded.state.artifacts.pdfProduction;
  if (!production) throw new Error("PDF production manifest is missing");
  const packets = options.packets ? JSON.parse(fs.readFileSync(path.resolve(options.packets), "utf8")) : null;
  const completed = production.pages.length;
  const total = production.expectedPages;
  const remaining = total - completed;
  const elapsedMs = Math.max(0, Date.now() - Date.parse(production.activeStartedAt || production.startedAt));
  const averageMs = recentAverageMs(production);
  const schedule = scheduleProduction(production, packets, { agentCount: 3 });
  const concurrency = Math.max(1, schedule.assignments.filter((item) => item.role === "imagegen").length || 1);
  const completedSlides = new Set(production.pages.map((page) => page.slideNumber));
  const remainingPackets = (packets?.packets || []).filter((packet) => !completedSlides.has(packet.slideNumber));
  const complexityUnits = remainingPackets.length
    ? remainingPackets.reduce((sum, packet) => sum + (packet.complexity?.level === "high" ? 1.8 : packet.complexity?.level === "medium" ? 1.25 : 0.8), 0)
    : remaining;
  const estimatedRemainingMs = averageMs ? Math.ceil(complexityUnits / concurrency) * averageMs : null;
  const result = {
    script: path.basename(__filename),
    project: loaded.state.project,
    total,
    completed,
    remaining,
    percent: total ? Math.round((completed / total) * 100) : 0,
    currentSlides: production.currentSlides,
    currentBatch: production.currentBatch,
    currentConcurrency: production.currentConcurrency,
    elapsedMs,
    estimatedRemainingMs,
    retries: production.retries,
    failures: production.failures.length,
    targetMinutes: production.targetMinutes,
    latestCompleted: production.pages.slice(-4).map((page) => ({
      slideNumber: page.slideNumber,
      imagePath: page.imagePath,
      sha256: page.sha256,
      completedAt: page.completedAt,
    })),
    scheduler: schedule,
  };
  const markdown = [
    "# PDF 页面生成",
    "",
    `${progressBar(completed, total)} ${completed} / ${total}`,
    "",
    `- 完成度：${result.percent}%`,
    `- 剩余：${remaining} 页`,
    `- 当前处理：${production.currentSlides.length ? production.currentSlides.map((number) => `Slide ${number}`).join("、") : "无"}`,
    `- 当前批次：${production.currentBatch || "无"}`,
    `- 当前并发：${production.currentConcurrency || 0}`,
    `- 调度状态：${schedule.policy.schedulerMode}；连续稳定完成：${schedule.policy.stableCompletions}`,
    `- 恢复探测：${schedule.policy.recoveryProbePending ? "待执行" : "无"}；延长退避剩余：${schedule.policy.extendedBackoffRemainingStable}`,
    `- 已用时间：${Math.round(elapsedMs / 60000)} 分钟`,
    `- 预计剩余：${estimatedRemainingMs === null ? "等待实测批次数据" : `约 ${Math.max(1, Math.round(estimatedRemainingMs / 60000))} 分钟`}`,
    `- 重试：${production.retries}；异常：${production.failures.length}`,
    `- 首轮队列：${schedule.queues.firstPass.length}；待检查：${schedule.queues.inspection.length}；重生成队列：${schedule.queues.regeneration.length}`,
    `- 当前职责：${schedule.assignments.map((item) => `${item.agent}=${item.role}${item.slideNumber ? `(Slide ${item.slideNumber}, ${item.assignmentKind || item.queueKind})` : ""}`).join("；")}`,
    "",
    "## 最新完成页面",
    "",
    ...(result.latestCompleted.length
      ? result.latestCompleted.map((page) => `- Slide ${page.slideNumber}: [${path.basename(page.imagePath)}](${page.imagePath.replace(/\\/g, "/")})`)
      : ["- 暂无"]),
    "",
  ].join("\n");
  if (options.markdown) {
    const output = path.resolve(options.markdown);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, markdown, "utf8");
  }
  if (options.json) {
    const output = path.resolve(options.json);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
