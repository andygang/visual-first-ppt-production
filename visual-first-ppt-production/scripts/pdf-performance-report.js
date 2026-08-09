#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const { readState } = require("./lib/workflow-state");

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--state") options.state = argv[++index];
    else if (argv[index] === "--output") options.output = argv[++index];
    else throw new Error(`Unknown option: ${argv[index]}`);
  }
  if (!options.state || !options.output) throw new Error("--state and --output are required");
  return options;
}

function groupedAverage(pages) {
  const groups = {};
  for (const page of pages) {
    const key = page.pageClass || "unknown";
    groups[key] ||= [];
    if (Number.isFinite(page.durationMs)) groups[key].push(page.durationMs);
  }
  return Object.fromEntries(Object.entries(groups).map(([key, values]) => [
    key,
    {
      pages: values.length,
      averageMs: values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null,
    },
  ]));
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const loaded = readState(path.resolve(options.state));
  const production = loaded.state.artifacts.pdfProduction;
  if (!production) throw new Error("PDF production manifest is missing");
  const eventTotals = {};
  for (const event of production.events) {
    eventTotals[event.type] ||= { count: 0, durationMs: 0 };
    eventTotals[event.type].count += 1;
    eventTotals[event.type].durationMs += event.durationMs || 0;
  }
  const externalTypes = new Set(["network-outage", "service-outage"]);
  const externalOutageMs = production.events.filter((event) => externalTypes.has(event.type)).reduce((sum, event) => sum + (event.durationMs || 0), 0);
  const finishedAt = loaded.state.artifacts.pdf?.generatedAt || new Date().toISOString();
  const wallMs = Math.max(0, Date.parse(finishedAt) - Date.parse(production.activeStartedAt || production.startedAt));
  const activeMs = Math.max(0, wallMs - externalOutageMs);
  const targetMs = Number.isFinite(production.targetMinutes) ? production.targetMinutes * 60000 : null;
  const report = {
    script: path.basename(__filename),
    state: loaded.path,
    pageCount: production.expectedPages,
    completedPages: production.pages.length,
    visualSystemLockMs: eventTotals["visual-system-lock"]?.durationMs || null,
    packetBuildMs: eventTotals["packet-build"]?.durationMs || null,
    pageGenerationTotalMs: production.pages.reduce((sum, page) => sum + (page.durationMs || 0), 0),
    batchCount: production.batches.length,
    batches: production.batches,
    concurrencyLevels: [...new Set(production.pages.map((page) => page.concurrency).filter(Number.isInteger))],
    scheduler: production.scheduler || null,
    schedulerInstabilityEvents: production.events
      .filter((event) => ["timeout", "failure", "disconnect", "material-latency", "generation-timeout", "generation-failure", "generation-disconnect", "probe-failure"].includes(event.type))
      .map((event) => ({ type: event.type, agent: event.agent || null, slideNumber: event.slideNumber || null, at: event.at })),
    eventTotals,
    retries: production.pages.reduce((sum, page) => sum + (page.retries || 0), 0),
    perPage: production.pages.map((page) => ({
      slideNumber: page.slideNumber,
      pageClass: page.pageClass,
      pageSystem: page.pageSystem,
      durationMs: page.durationMs,
      retries: page.retries,
      concurrency: page.concurrency,
      agent: page.agent || null,
      attempt: page.attempt || null,
    })),
    averageByPageClass: groupedAverage(production.pages),
    pdfAssemblyMs: eventTotals["pdf-assembly"]?.durationMs || null,
    pageInspectionTotalMs: (production.pageInspections || []).reduce((sum, item) => sum + (item.durationMs || 0), 0),
    pageInspectionCount: (production.pageInspections || []).length,
    regenerationQueue: production.regenerationQueue || [],
    userReviewSlides: (production.pageInspections || [])
      .filter((item) => item.status === "user-review")
      .map((item) => item.slideNumber),
    legacyQualityCheckMs: production.qualityCheck?.durationMs || null,
    wallMs,
    externalOutageMs,
    activeMs,
    targetMinutes: production.targetMinutes,
    targetMet: targetMs === null ? null : activeMs <= targetMs,
  };
  const output = path.resolve(options.output);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify({ output, activeMs, targetMet: report.targetMet, completedPages: report.completedPages })}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
