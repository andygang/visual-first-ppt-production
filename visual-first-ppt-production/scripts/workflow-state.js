#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const {
  approveStage,
  approveVisualReference,
  approvePdf,
  approveNative,
  completeSelectiveHandoff,
  createState,
  markPdfPresented,
  markNativePresented,
  recordHandoffFailure,
  recordNarrativeContext,
  recordSourceRegistry,
  recordSourceCache,
  hydrateSourceCache,
  readState,
  reopenPdf,
  recordPdfPage,
  recordPdfEvent,
  recordPageInspection,
  recordPdfQa,
  recordPdfGenerated,
  recordNativeGenerated,
  recordSelectiveImport,
  recordWorkbenchOpened,
  resolveUpstreamFix,
  resolveProductionRoute,
  startPdfProduction,
  startNativeProduction,
  startSelectiveHandoff,
  startSelectiveImport,
  verifyPageRepair,
  writeState,
} = require("./lib/workflow-state");

function usage() {
  process.stderr.write([
    "Usage:",
    "  node workflow-state.js init --state <state.json> [--scope presentation-production] [--source-mode <none|local>] [--project <name>]",
    "  node workflow-state.js show --state <state.json>",
    "  node workflow-state.js record-source-registry --state <state.json> --source-cache <source-index.json> --evidence <text>",
    "  node workflow-state.js hydrate-source-cache --state <state.json> --source-cache <content-ready-source-index.json> --evidence <text>",
    "  node workflow-state.js record-source-cache --state <state.json> --source-cache <source-index.json> --evidence <text>  # compatibility: registry plus hydration when already complete",
    "  node workflow-state.js record-narrative-context --state <state.json> --narrative-context <context.json> --evidence <text>",
    "  node workflow-state.js approve --state <state.json> --stage <type_approved|narrative_approved|storyboard_approved|visual_direction_approved> --evidence <text>",
    "  node workflow-state.js approve-visual-reference --state <state.json> --reference <image.png|image.jpg> --evidence <exact-user-instruction>",
    "  node workflow-state.js resolve-route --state <state.json> --route <visual_pdf_selective|native_ppt> --resolution-source <explicit-user|default> --evidence <text>",
    "  node workflow-state.js start-native --state <state.json> --storyboard <storyboard.md> --visual-system-json <visual-system.json> --visual-system-md <visual-system.md> --evidence <text>",
    "  node workflow-state.js record-native --state <state.json> --deck-job <deckjob.json> --pptx <deck.pptx> --previews <dir> --audit <audit.json> --evidence <text>",
    "  node workflow-state.js mark-native-presented --state <state.json> --evidence <text>",
    "  node workflow-state.js approve-native --state <state.json> --evidence <exact-user-approval>",
    "  node workflow-state.js start-pdf --state <state.json> --expected-pages <n> [--packets <packets.json>] [--output-dir <dir>] [--target-minutes <n>] [--execution-profile <standard|terra-stable>] --evidence <text>",
    "  node workflow-state.js record-page --state <state.json> --slide <n> --image <accepted-page.png|page.jpg> --geometry-record <geometry.json> [--page-class <class>] [--page-system <system>] --agent <imagegen_a|imagegen_b> --attempt <initial|retry|local-edit|full-regenerate> [--repair-id <id>] [--started-at <ISO>] [--retries <n>] [--concurrency <n>] [--batch <id>] --evidence <text>",
    "  node workflow-state.js inspect-page --state <state.json> --slide <n> --page-sha256 <sha256> --status <pass|repair-local|regenerate-full|upstream-fix|user-review> --agent <agent-id> --details <findings> [--defects <defects.json>] [--duration-ms <n>] --evidence <text>",
    "  node workflow-state.js verify-repair --state <state.json> --repair-id <id> --page-sha256 <edited-sha256> --status <accept|reject> --details <comparison> --evidence <text>",
    "  node workflow-state.js resolve-upstream-fix --state <state.json> --fix-id <id> --evidence <shared-rule-correction>",
    "  node workflow-state.js record-event --state <state.json> --event <type> [--agent imagegen_a|imagegen_b|checker] [--has-progress true|false] [--status <status>] [--slide <n>] [--slides <n,n>] [--batch <id>] [--concurrency <n>] [--duration-ms <n>] [--details <text>]",
    "  node workflow-state.js record-qa --state <state.json> [--duration-ms <n>] [--consistency-report <report.json>] --evidence <text>",
    "  node workflow-state.js record-pdf --state <state.json> --pdf <deck.pdf> --assembly-record <record.json> --evidence <text>",
    "  node workflow-state.js mark-pdf-presented --state <state.json> --evidence <text>",
    "  node workflow-state.js approve-pdf --state <state.json> --evidence <exact-user-approval>",
    "  node workflow-state.js start-handoff --state <state.json> --evidence <text>",
    "  node workflow-state.js record-workbench-opened --state <state.json> --url <http://127.0.0.1:port> --evidence <text>",
    "  node workflow-state.js start-selective-import --state <state.json> [--quality balanced] --evidence <text>",
    "  node workflow-state.js record-selective-import --state <state.json> --result <plugin-result.json> --evidence <text>",
    "  node workflow-state.js complete-handoff --state <state.json> --evidence <text>",
    "  node workflow-state.js record-handoff-failure --state <state.json> --step <step> --error <message> [--retryable true|false] --evidence <text>",
    "  node workflow-state.js reopen-pdf --state <state.json> [--slides <n,n>] --evidence <exact-user-revision-request>",
    "",
  ].join("\n"));
}

function parseArgs(argv) {
  if (argv.length === 0) {
    usage();
    process.exit(2);
  }
  const options = { command: argv[0] };
  for (let index = 1; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--state") options.statePath = argv[++index];
    else if (value === "--scope") options.scope = argv[++index];
    else if (value === "--source-mode") options.sourceMode = argv[++index];
    else if (value === "--route") options.route = argv[++index];
    else if (value === "--resolution-source") options.resolutionSource = argv[++index];
    else if (value === "--storyboard") options.storyboard = argv[++index];
    else if (value === "--visual-system") options.visualSystemJson = argv[++index];
    else if (value === "--visual-system-json") options.visualSystemJson = argv[++index];
    else if (value === "--visual-system-md") options.visualSystemMarkdown = argv[++index];
    else if (value === "--deck-job") options.deckJob = argv[++index];
    else if (value === "--pptx") options.pptx = argv[++index];
    else if (value === "--previews") options.previews = argv[++index];
    else if (value === "--audit") options.audit = argv[++index];
    else if (value === "--project") options.project = argv[++index];
    else if (value === "--stage") options.stage = argv[++index];
    else if (value === "--reference") options.reference = argv[++index];
    else if (value === "--source-cache") options.sourceCache = argv[++index];
    else if (value === "--narrative-context") options.narrativeContext = argv[++index];
    else if (value === "--expected-pages") options.expectedPages = Number(argv[++index]);
    else if (value === "--packets") options.packets = argv[++index];
    else if (value === "--output-dir") options.outputDir = argv[++index];
    else if (value === "--target-minutes") options.targetMinutes = Number(argv[++index]);
    else if (value === "--execution-profile") options.executionProfile = argv[++index];
    else if (value === "--slide") options.slideNumber = Number(argv[++index]);
    else if (value === "--slides") options.slides = argv[++index].split(",").map(Number).filter(Number.isInteger);
    else if (value === "--image") options.image = argv[++index];
    else if (value === "--geometry-record") options.geometryRecord = argv[++index];
    else if (value === "--page-sha256") options.pageSha256 = argv[++index];
    else if (value === "--page-class") options.pageClass = argv[++index];
    else if (value === "--page-system") options.pageSystem = argv[++index];
    else if (value === "--started-at") options.startedAt = argv[++index];
    else if (value === "--retries") options.retries = Number(argv[++index]);
    else if (value === "--concurrency") options.concurrency = Number(argv[++index]);
    else if (value === "--batch") options.batch = argv[++index];
    else if (value === "--event") options.event = argv[++index];
    else if (value === "--status") options.status = argv[++index];
    else if (value === "--agent") options.agent = argv[++index];
    else if (value === "--attempt") options.attempt = argv[++index];
    else if (value === "--repair-id") options.repairId = argv[++index];
    else if (value === "--fix-id") options.fixId = argv[++index];
    else if (value === "--defects") options.defects = argv[++index];
    else if (value === "--has-progress") options.hasProgress = argv[++index] === "true";
    else if (value === "--duration-ms") options.durationMs = Number(argv[++index]);
    else if (value === "--details") options.details = argv[++index];
    else if (value === "--consistency-report") options.consistencyReport = argv[++index];
    else if (value === "--evidence") options.evidence = argv[++index];
    else if (value === "--pdf") options.pdf = argv[++index];
    else if (value === "--assembly-record") options.assemblyRecord = argv[++index];
    else if (value === "--result") options.result = argv[++index];
    else if (value === "--url") options.url = argv[++index];
    else if (value === "--quality") options.quality = argv[++index];
    else if (value === "--step") options.step = argv[++index];
    else if (value === "--error") options.error = argv[++index];
    else if (value === "--retryable") options.retryable = argv[++index] !== "false";
    else if (value === "--help" || value === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.statePath) throw new Error("--state is required");
  return options;
}

function requireOption(options, key, flag) {
  if (!options[key]) throw new Error(`${flag} is required`);
  return options[key];
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const statePath = path.resolve(options.statePath);

  if (options.command === "init") {
    if (fs.existsSync(statePath)) throw new Error(`Workflow state already exists: ${statePath}`);
    const state = createState({
      scope: options.scope || "presentation-production",
      project: options.project,
      sourceMode: options.sourceMode || "none",
    });
    writeState(statePath, state);
    process.stdout.write(`${JSON.stringify({ state: statePath, currentStage: state.currentStage, scope: state.scope })}\n`);
    return;
  }

  const loaded = readState(statePath);
  const state = loaded.state;
  if (options.command === "show") {
    process.stdout.write(`${JSON.stringify(state, null, 2)}\n`);
    return;
  }
  if (options.command === "record-source-registry") {
    recordSourceRegistry(
      state,
      requireOption(options, "sourceCache", "--source-cache"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "hydrate-source-cache") {
    hydrateSourceCache(
      state,
      requireOption(options, "sourceCache", "--source-cache"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "record-source-cache") {
    recordSourceCache(
      state,
      requireOption(options, "sourceCache", "--source-cache"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "record-narrative-context") {
    recordNarrativeContext(
      state,
      requireOption(options, "narrativeContext", "--narrative-context"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "approve") {
    approveStage(
      state,
      requireOption(options, "stage", "--stage"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "approve-visual-reference") {
    approveVisualReference(
      state,
      requireOption(options, "reference", "--reference"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "resolve-route") {
    resolveProductionRoute(state, requireOption(options, "route", "--route"), requireOption(options, "resolutionSource", "--resolution-source"), requireOption(options, "evidence", "--evidence"));
  } else if (options.command === "start-native") {
    startNativeProduction(
      state,
      requireOption(options, "storyboard", "--storyboard"),
      requireOption(options, "visualSystemJson", "--visual-system-json"),
      requireOption(options, "evidence", "--evidence"),
      requireOption(options, "visualSystemMarkdown", "--visual-system-md"),
    );
  } else if (options.command === "record-native") {
    recordNativeGenerated(state, requireOption(options, "deckJob", "--deck-job"), requireOption(options, "pptx", "--pptx"), requireOption(options, "previews", "--previews"), requireOption(options, "audit", "--audit"), requireOption(options, "evidence", "--evidence"));
  } else if (options.command === "mark-native-presented") {
    markNativePresented(state, requireOption(options, "evidence", "--evidence"));
  } else if (options.command === "approve-native") {
    approveNative(state, requireOption(options, "evidence", "--evidence"));
  } else if (options.command === "start-pdf") {
    startPdfProduction(
      state,
      options.expectedPages,
      requireOption(options, "evidence", "--evidence"),
      {
        packetsPath: options.packets,
        outputDirectory: options.outputDir,
        targetMinutes: options.targetMinutes,
        executionProfile: options.executionProfile,
      },
    );
  } else if (options.command === "record-page") {
    recordPdfPage(
      state,
      options.slideNumber,
      requireOption(options, "image", "--image"),
      requireOption(options, "evidence", "--evidence"),
      {
        pageClass: options.pageClass,
        pageSystem: options.pageSystem,
        startedAt: options.startedAt,
        retries: options.retries,
        concurrency: options.concurrency,
        batch: options.batch,
        agent: options.agent,
        attempt: options.attempt,
        repairId: options.repairId,
        geometryRecordPath: options.geometryRecord,
      },
    );
  } else if (options.command === "record-event") {
    recordPdfEvent(state, {
      type: requireOption(options, "event", "--event"),
      status: options.status,
      slideNumber: options.slideNumber,
      slides: options.slides,
      batch: options.batch,
      concurrency: options.concurrency,
      durationMs: options.durationMs,
      details: options.details,
      agent: options.agent,
      hasProgress: options.hasProgress,
    });
  } else if (options.command === "inspect-page") {
    recordPageInspection(
      state,
      options.slideNumber,
      requireOption(options, "pageSha256", "--page-sha256"),
      requireOption(options, "status", "--status"),
      requireOption(options, "agent", "--agent"),
      requireOption(options, "details", "--details"),
      requireOption(options, "evidence", "--evidence"),
      options.durationMs,
      options.defects ? JSON.parse(fs.readFileSync(path.resolve(options.defects), "utf8")) : [],
    );
  } else if (options.command === "verify-repair") {
    verifyPageRepair(
      state,
      requireOption(options, "repairId", "--repair-id"),
      requireOption(options, "pageSha256", "--page-sha256"),
      requireOption(options, "status", "--status"),
      requireOption(options, "details", "--details"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "resolve-upstream-fix") {
    resolveUpstreamFix(
      state,
      requireOption(options, "fixId", "--fix-id"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "record-qa") {
    recordPdfQa(state, options.durationMs, requireOption(options, "evidence", "--evidence"), options.consistencyReport);
  } else if (options.command === "record-pdf") {
    recordPdfGenerated(
      state,
      requireOption(options, "pdf", "--pdf"),
      requireOption(options, "assemblyRecord", "--assembly-record"),
      requireOption(options, "evidence", "--evidence"),
    );
  } else if (options.command === "mark-pdf-presented") {
    markPdfPresented(state, requireOption(options, "evidence", "--evidence"));
  } else if(options.command==="approve-pdf"){
    approvePdf(state,requireOption(options,"evidence","--evidence"));
  } else if(options.command==="start-handoff"){
    startSelectiveHandoff(state,requireOption(options,"evidence","--evidence"));
  } else if(options.command==="record-workbench-opened"){
    recordWorkbenchOpened(state,requireOption(options,"url","--url"),requireOption(options,"evidence","--evidence"));
  } else if(options.command==="start-selective-import"){
    startSelectiveImport(state,options.quality||"balanced",requireOption(options,"evidence","--evidence"));
  } else if(options.command==="record-selective-import"){
    recordSelectiveImport(state,requireOption(options,"result","--result"),requireOption(options,"evidence","--evidence"));
  } else if(options.command==="complete-handoff"){
    completeSelectiveHandoff(state,requireOption(options,"evidence","--evidence"));
  } else if(options.command==="record-handoff-failure"){
    recordHandoffFailure(
      state,requireOption(options,"step","--step"),requireOption(options,"error","--error"),
      options.retryable!==false,requireOption(options,"evidence","--evidence")
    );
  } else if (options.command === "reopen-pdf") {
    reopenPdf(state, requireOption(options, "evidence", "--evidence"), options.slides || []);
  } else {
    throw new Error(`Unknown command: ${options.command}`);
  }
  writeState(statePath, state);
  process.stdout.write(`${JSON.stringify({
    state: statePath,
    currentStage: state.currentStage,
    scope: state.scope,
    pdfSha256: state.artifacts.pdf?.sha256 || null,
    pdfProduction: state.artifacts.pdfProduction
      ? {
          expectedPages: state.artifacts.pdfProduction.expectedPages,
          completedPages: state.artifacts.pdfProduction.pages.length,
          remainingPages: state.artifacts.pdfProduction.expectedPages - state.artifacts.pdfProduction.pages.length,
          scheduler: state.artifacts.pdfProduction.latestSchedule || null,
        }
      : null,
  })}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
