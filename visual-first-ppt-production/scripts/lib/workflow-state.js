"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {
  applySchedulerEvent,
  ensureRecoveryState,
  normalLatency,
  recordStableCompletion,
  scheduleProduction,
} = require("./production-scheduler");

const SCHEMA = "visual-first-ppt-workflow-state/v11";
const SCOPES = new Set(["presentation-production", "pdf-only"]);
const PRODUCTION_ROUTES = new Set(["visual_pdf_selective", "native_ppt"]);
const STAGES = [
  "initialized",
  "type_approved",
  "narrative_approved",
  "storyboard_approved",
  "visual_direction_approved",
  "native_production",
  "native_generated",
  "native_presented",
  "native_approved",
  "pdf_production",
  "pdf_generated",
  "pdf_presented",
  "pdf_approved",
  "selective_workbench_starting",
  "selective_workbench_opened",
  "selective_pdf_importing",
  "selective_pdf_imported",
  "handoff_complete",
  "handoff_failed",
];
const NEXT_STAGE = new Map([
  ["initialized", "type_approved"], ["type_approved", "narrative_approved"],
  ["narrative_approved", "storyboard_approved"], ["storyboard_approved", "visual_direction_approved"],
  ["pdf_production", "pdf_generated"], ["pdf_generated", "pdf_presented"],
  ["pdf_presented", "pdf_approved"], ["pdf_approved", "selective_workbench_starting"],
  ["selective_workbench_starting", "selective_workbench_opened"],
  ["selective_workbench_opened", "selective_pdf_importing"],
  ["selective_pdf_importing", "selective_pdf_imported"], ["selective_pdf_imported", "handoff_complete"],
  ["native_production", "native_generated"], ["native_generated", "native_presented"],
  ["native_presented", "native_approved"],
]);

function now() {
  return new Date().toISOString();
}

function sha256File(filePath) {
  const bytes = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function imageMetadata(filePath) {
  const bytes = fs.readFileSync(filePath);
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    return { format: "png", width, height, ratio: width / height };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1];
      const length = bytes.readUInt16BE(offset + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        const height = bytes.readUInt16BE(offset + 5);
        const width = bytes.readUInt16BE(offset + 7);
        return { format: "jpeg", width, height, ratio: width / height };
      }
      if (!length || length < 2) break;
      offset += 2 + length;
    }
  }
  throw new Error(`Page image must be a valid PNG or JPEG: ${filePath}`);
}

function assertNonempty(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required`);
  return value.trim();
}

function assertExplicitApprovalEvidence(value) {
  const evidence = assertNonempty(value, "approval evidence");
  const prohibited = /自动批准|自动确认|默认批准|默认确认|假定批准|推断批准|视为批准|模拟批准|演绎批准|预先批准|预授权|全部批准|所有.{0,8}批准|一律批准|auto(?:matic)?\s*approv|default\s*approv|assumed\s*approv|inferred\s*approv|simulated\s*approv|pre.?approv|all\s+approved/i;
  if (prohibited.test(evidence)) {
    throw new Error("Approval evidence must be the user's explicit decision for the current gate; automatic, default, simulated, inferred, pre-approved, or global approval is prohibited.");
  }
  return evidence;
}

function assertScope(scope) {
  if (!SCOPES.has(scope)) throw new Error(`Invalid scope: ${scope}. Expected presentation-production or legacy pdf-only.`);
}

function assertStage(stage) {
  if (!STAGES.includes(stage)) throw new Error(`Invalid workflow stage: ${stage}`);
}

function validateState(state) {
  if (!state || state.schema !== SCHEMA) throw new Error("Unsupported or missing workflow-state schema");
  assertScope(state.scope);
  assertStage(state.currentStage);
  if (!["none", "local"].includes(state.sourceMode)) throw new Error("Workflow sourceMode must be none or local");
  if (!Array.isArray(state.history)) throw new Error("Workflow state history is missing");
  if (!state.artifacts || typeof state.artifacts !== "object") throw new Error("Workflow artifacts are missing");
  if (!state.approvals || typeof state.approvals !== "object") throw new Error("Workflow approvals are missing");
  return state;
}

function upgradeState(state) {
  if(!["visual-first-ppt-workflow-state/v2","visual-first-ppt-workflow-state/v3","visual-first-ppt-workflow-state/v4","visual-first-ppt-workflow-state/v5","visual-first-ppt-workflow-state/v6","visual-first-ppt-workflow-state/v7","visual-first-ppt-workflow-state/v8","visual-first-ppt-workflow-state/v9","visual-first-ppt-workflow-state/v10"].includes(state?.schema))return state;
  const fromSchema=state.schema;
  state.schema = SCHEMA;
  if (state.artifacts?.pdfProduction) {
    const production = state.artifacts.pdfProduction;
    production.executionProfile ??= "standard";
    production.activeStartedAt ||= production.startedAt;
    production.targetMinutes ??= production.expectedPages <= 5 ? 15 : production.expectedPages <= 10 ? 25 : production.expectedPages <= 20 ? 40 : production.expectedPages <= 30 ? 60 : null;
    production.packetsPath ??= null;
    production.outputDirectory ??= null;
    production.currentBatch ??= null;
    production.currentSlides ??= [];
    production.currentConcurrency ??= 0;
    production.stableBatches ??= 0;
    production.retries ??= 0;
    production.failures ??= [];
    production.events ??= [];
    production.batches ??= [];
  }
  state.artifacts ||= {};
  state.artifacts.sourceRegistry ??= state.artifacts.sourceCache ? {
    sourceFingerprints: state.artifacts.sourceCache.sourceFingerprints || [],
    recordedAt: state.artifacts.sourceCache.recordedAt || now(),
    migratedFromLegacyCache: true,
  } : null;
  state.artifacts.sourceCache ??= null;
  state.artifacts.narrativeContext ??= null;
  state.artifacts.selectiveHandoff ??= null;
  state.artifacts.nativeProduction ??= null;
  state.productionRoute ??= null;
  state.sourceMode ??= state.artifacts.sourceRegistry || state.artifacts.sourceCache ? "local" : "none";
  state.routeResolutionSource ??= null;
  state.routeLocked ??= false;
  if (state.scope === "pdf-only") {
    state.productionRoute ??= "visual_pdf_selective";
    state.routeResolutionSource ??= "legacy-scope";
  }
  if (state.artifacts.pdfProduction) {
    state.artifacts.pdfProduction.pageInspections ??= [];
    state.artifacts.pdfProduction.regenerationQueue ??= [];
    state.artifacts.pdfProduction.localEditQueue ??= [];
    state.artifacts.pdfProduction.upstreamFixQueue ??= [];
    state.artifacts.pdfProduction.pageVersions ??= [];
    ensureRecoveryState(state.artifacts.pdfProduction);
  }
  state.approvals ||= {};
  state.approvals.pdfApproval ??= null;
  if(fromSchema==="visual-first-ppt-workflow-state/v3"&&state.currentStage==="pdf_presented"){
    state.history.push({
      from:"pdf_presented",to:"pdf_presented",at:now(),
      evidence:"State upgraded to v4; explicit approval of the displayed PDF is still required."
    });
  }
  return state;
}

function readState(statePath) {
  const resolved = path.resolve(statePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`Workflow state does not exist: ${resolved}`);
  }
  return { path: resolved, state: validateState(upgradeState(JSON.parse(fs.readFileSync(resolved, "utf8")))) };
}

function writeState(statePath, state) {
  const resolved = path.resolve(statePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  state.updatedAt = now();
  fs.writeFileSync(resolved, `${JSON.stringify(validateState(state), null, 2)}\n`, "utf8");
  return resolved;
}

function createState({ scope, project, sourceMode = "none" }) {
  assertScope(scope);
  if (!["none", "local"].includes(sourceMode)) throw new Error("sourceMode must be none or local");
  const timestamp = now();
  return {
    schema: SCHEMA,
    project: project?.trim() || null,
    scope,
    sourceMode,
    productionRoute: scope === "pdf-only" ? "visual_pdf_selective" : null,
    routeResolutionSource: scope === "pdf-only" ? "legacy-scope" : null,
    routeLocked: false,
    currentStage: "initialized",
    createdAt: timestamp,
    updatedAt: timestamp,
    history: [{
      from: null,
      to: "initialized",
      at: timestamp,
      evidence: `Workflow initialized with scope=${scope}`,
    }],
    artifacts: {
      sourceRegistry: null,
      sourceCache: null,
      narrativeContext: null,
      visualReference: null,
      pdfProduction: null,
      pdf: null,
      selectiveHandoff: null,
      nativeProduction: null,
    },
    approvals: {
      type: null,
      narrative: null,
      storyboard: null,
      visualDirection: null,
      pdfPresentation: null,
      pdfApproval: null,
      nativeApproval: null,
    },
  };
}

const CONTENT_REQUIRED_KINDS = new Set(["pdf", "word-document", "markdown", "text", "structured-text", "spreadsheet-text"]);

function readSourceIndex(indexPath, label) {
  const resolved = path.resolve(assertNonempty(indexPath, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw new Error(`${label} does not exist: ${resolved}`);
  const cache = JSON.parse(fs.readFileSync(resolved, "utf8"));
  if (cache.schema !== "visual-first-ppt-source-index/v2" || cache.decodeCompleted !== true || !Array.isArray(cache.sources)) {
    throw new Error(`${label} must be a valid visual-first-ppt-source-index/v2 artifact`);
  }
  return { resolved, cache };
}

function sourceFingerprints(cache) {
  return cache.sources.map((source) => ({
    path: source.path,
    sizeBytes: source.sizeBytes,
    modifiedTimeMs: source.modifiedTimeMs,
    sha256: source.sourceBytesSha256,
  }));
}

function sourceReadiness(cache) {
  const required = cache.sources.filter((source) => CONTENT_REQUIRED_KINDS.has(source.kind));
  const missing = required.filter((source) => (
    source.decodeStatus !== "complete"
    || typeof source.content !== "string"
    || source.contentIntegrity?.complete !== true
    || !Number.isFinite(source.contentIntegrity?.characterCount)
    || source.contentIntegrity.characterCount < 1
    || !source.contentIntegrity?.sha256
  ));
  return {
    status: missing.length === 0 ? "content_ready" : "content_incomplete",
    requiredSourceCount: required.length,
    readySourceCount: required.length - missing.length,
    missingSourceIds: missing.map((source) => source.sourceId),
  };
}

function contentFingerprints(cache) {
  return cache.sources.map((source) => ({
    sourceId: source.sourceId,
    sha256: source.contentIntegrity?.sha256 || null,
    characterCount: source.contentIntegrity?.characterCount || 0,
  }));
}

function sameContentFingerprints(expected, actual) {
  return Array.isArray(expected) && expected.length === actual.length && expected.every((item, index) => (
    item.sourceId === actual[index].sourceId
    && item.sha256 === actual[index].sha256
    && item.characterCount === actual[index].characterCount
  ));
}

function sameSourceRegistry(registry, fingerprints) {
  const expected = registry?.sourceFingerprints || [];
  return expected.length === fingerprints.length && expected.every((item, index) => {
    const actual = fingerprints[index];
    return item.path === actual.path && item.sizeBytes === actual.sizeBytes && item.sha256 === actual.sha256;
  });
}

function recordSourceRegistry(state, indexPath, evidence) {
  if (state.currentStage !== "initialized") {
    throw new Error(`Source registry must be recorded before type approval; current stage is ${state.currentStage}`);
  }
  const { resolved, cache } = readSourceIndex(indexPath, "source registry index");
  const timestamp = now();
  state.artifacts.sourceRegistry = {
    path: resolved,
    sha256: sha256File(resolved),
    sourceFingerprints: sourceFingerprints(cache),
    sourceCount: cache.sources.length,
    recordedAt: timestamp,
  };
  state.sourceMode = "local";
  state.history.push({
    from: state.currentStage, to: state.currentStage, at: timestamp,
    evidence: assertNonempty(evidence, "source-registry evidence"),
    sourceRegistrySha256: state.artifacts.sourceRegistry.sha256,
    sourceCount: cache.sources.length,
  });
}

function hydrateSourceCache(state, cachePath, evidence) {
  if (!["initialized", "type_approved"].includes(state.currentStage)) {
    throw new Error(`Source content may be hydrated only before narrative approval; current stage is ${state.currentStage}`);
  }
  if (!state.artifacts.sourceRegistry) throw new Error("Record the source registry before hydrating source content");
  const { resolved, cache } = readSourceIndex(cachePath, "source content cache");
  const fingerprints = sourceFingerprints(cache);
  if (!sameSourceRegistry(state.artifacts.sourceRegistry, fingerprints)) {
    throw new Error("Source content cache does not match the locked source registry fingerprints");
  }
  const readiness = sourceReadiness(cache);
  if (readiness.status !== "content_ready") {
    throw new Error(`Source content is incomplete for: ${readiness.missingSourceIds.join(", ") || "unknown sources"}`);
  }
  const timestamp = now();
  state.artifacts.sourceCache = {
    path: resolved,
    sha256: sha256File(resolved),
    indexVersion: cache.indexVersion,
    sourceFingerprints: fingerprints,
    cacheStatus: cache.cache?.status || null,
    invalidationReason: cache.cache?.invalidationReason || null,
    contentReadiness: readiness,
    contentFingerprints: contentFingerprints(cache),
    hydratedAt: timestamp,
    recordedAt: timestamp,
  };
  state.history.push({
    from: state.currentStage, to: state.currentStage, at: timestamp,
    evidence: assertNonempty(evidence, "source-content hydration evidence"),
    sourceCacheSha256: state.artifacts.sourceCache.sha256,
    contentReadiness: readiness.status,
  });
}

function recordSourceCache(state, cachePath, evidence) {
  if (state.currentStage !== "initialized") {
    throw new Error(`Initial source cache must be recorded before type approval; current stage is ${state.currentStage}`);
  }
  const { cache } = readSourceIndex(cachePath, "source cache");
  recordSourceRegistry(state, cachePath, evidence);
  const readiness = sourceReadiness(cache);
  if (readiness.status === "content_ready") hydrateSourceCache(state, cachePath, evidence);
}

function recordNarrativeContext(state, contextPath, evidence) {
  if (state.currentStage !== "type_approved") {
    throw new Error(`Narrative context requires type_approved; current stage is ${state.currentStage}`);
  }
  validateGate(state, "source-readiness");
  const resolved = path.resolve(assertNonempty(contextPath, "narrative context"));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw new Error(`Narrative context does not exist: ${resolved}`);
  const context = JSON.parse(fs.readFileSync(resolved, "utf8"));
  if (context.schema !== "visual-first-ppt-narrative-context/v1"
    || context.cacheReuse?.status !== "hit"
    || context.cacheReuse?.sourceFileRead !== false
    || context.cacheReuse?.nativeExtractionInvoked !== false
    || context.bounds?.actualEntries > context.bounds?.maxEntries
    || context.bounds?.actualCharacters > context.bounds?.maxCharacters) {
    throw new Error("Narrative context is not a bounded cache-only artifact");
  }
  const timestamp = now();
  state.artifacts.narrativeContext = {
    path: resolved,
    sha256: sha256File(resolved),
    bounds: context.bounds,
    cacheStatus: context.cacheReuse.status,
    recordedAt: timestamp,
  };
  state.artifacts.sourceCache.sha256 = sha256File(state.artifacts.sourceCache.path);
  state.artifacts.sourceCache.lastDerivedContextAt = timestamp;
  state.history.push({
    from: state.currentStage,
    to: state.currentStage,
    at: timestamp,
    evidence: assertNonempty(evidence, "narrative-context evidence"),
    narrativeContextSha256: state.artifacts.narrativeContext.sha256,
    cacheStatus: "hit",
  });
}

function requireNextStage(state, to) {
  assertStage(to);
  const expected = state.currentStage === "visual_direction_approved"
    ? (state.productionRoute === "native_ppt" ? "native_production" : "pdf_production")
    : NEXT_STAGE.get(state.currentStage);
  if (expected !== to) {
    throw new Error(`Illegal workflow transition: ${state.currentStage} -> ${to}. Expected ${expected || "no further stage"}.`);
  }
}

function recordTransition(state, to, evidence, extra = {}) {
  requireNextStage(state, to);
  const timestamp = now();
  state.history.push({
    from: state.currentStage,
    to,
    at: timestamp,
    evidence: assertNonempty(evidence, "transition evidence"),
    ...extra,
  });
  state.currentStage = to;
  return timestamp;
}

function resolveProductionRoute(state, route, resolutionSource, evidence) {
  if (state.currentStage !== "visual_direction_approved") {
    throw new Error(`Production route can be resolved only after visual_direction_approved; current stage is ${state.currentStage}`);
  }
  if (state.routeLocked) throw new Error("Production route is already locked");
  if (!PRODUCTION_ROUTES.has(route)) throw new Error(`Invalid production route: ${route}`);
  if (!["explicit-user", "default", "legacy-scope"].includes(resolutionSource)) {
    throw new Error("Route resolution source must be explicit-user, default, or legacy-scope");
  }
  const timestamp = now();
  state.productionRoute = route;
  state.routeResolutionSource = resolutionSource;
  state.history.push({
    from: state.currentStage, to: state.currentStage, at: timestamp,
    evidence: assertNonempty(evidence, "route evidence"), productionRoute: route, resolutionSource,
  });
}

function approvalKeyForStage(stage) {
  return {
    type_approved: "type",
    narrative_approved: "narrative",
    storyboard_approved: "storyboard",
    visual_direction_approved: "visualDirection",
  }[stage] || null;
}

function approveStage(state, stage, evidence) {
  const approvalKey = approvalKeyForStage(stage);
  if (!approvalKey) throw new Error(`Stage is not a standard approval stage: ${stage}`);
  const explicitEvidence = assertExplicitApprovalEvidence(evidence);
  if (stage === "type_approved" && state.sourceMode === "local" && !state.artifacts.sourceRegistry) {
    throw new Error("Type approval requires a locked source registry");
  }
  const timestamp = recordTransition(state, stage, explicitEvidence);
  state.approvals[approvalKey] = { at: timestamp, evidence: explicitEvidence };
}

function approveVisualReference(state, referencePath, evidence) {
  if (state.currentStage !== "storyboard_approved") {
    throw new Error(`Visual-reference approval requires storyboard_approved; current stage is ${state.currentStage}`);
  }
  const explicitEvidence = assertExplicitApprovalEvidence(evidence);
  const resolvedReference = path.resolve(assertNonempty(referencePath, "visual reference"));
  if (!fs.existsSync(resolvedReference) || !fs.statSync(resolvedReference).isFile()) {
    throw new Error(`Visual reference does not exist: ${resolvedReference}`);
  }
  const signature = fs.readFileSync(resolvedReference).subarray(0, 12);
  const isPng = signature.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
  if (!isPng && !isJpeg) throw new Error(`Visual reference must be PNG or JPEG: ${resolvedReference}`);
  const reference = {
    path: resolvedReference,
    sha256: sha256File(resolvedReference),
  };
  const timestamp = recordTransition(state, "visual_direction_approved", explicitEvidence, {
    approvalMode: "user-specified-reference",
    visualReferenceSha256: reference.sha256,
  });
  state.artifacts.visualReference = { ...reference, recordedAt: timestamp };
  state.approvals.visualDirection = {
    at: timestamp,
    evidence: explicitEvidence,
    mode: "user-specified-reference",
    referencePath: reference.path,
    referenceSha256: reference.sha256,
  };
}

function validateAssemblyRecord(pdfPath, assemblyRecordPath) {
  const resolvedPdf = path.resolve(pdfPath);
  const resolvedRecord = path.resolve(assemblyRecordPath);
  if (!fs.existsSync(resolvedPdf) || !fs.statSync(resolvedPdf).isFile()) {
    throw new Error(`PDF does not exist: ${resolvedPdf}`);
  }
  const signature = fs.readFileSync(resolvedPdf).subarray(0, 5).toString("ascii");
  if (signature !== "%PDF-") throw new Error("Recorded PDF has an invalid file signature");
  if (!fs.existsSync(resolvedRecord) || !fs.statSync(resolvedRecord).isFile()) {
    throw new Error(`Assembly record does not exist: ${resolvedRecord}`);
  }
  const record = JSON.parse(fs.readFileSync(resolvedRecord, "utf8"));
  if (record.script !== "assemble-image-pdf.js") {
    throw new Error("Assembly record was not produced by assemble-image-pdf.js");
  }
  if (path.resolve(record.output || "") !== resolvedPdf) {
    throw new Error("Assembly record output does not match the PDF path");
  }
  if (!Number.isInteger(record.pageCount) || record.pageCount < 1) {
    throw new Error("Assembly record has an invalid page count");
  }
  if (!Array.isArray(record.pages) || record.pages.length !== record.pageCount) {
    throw new Error("Assembly record page list does not match its page count");
  }
  for (const [index, page] of record.pages.entries()) {
    if (!page || !page.source || !page.sha256 || !page.width || !page.height) {
      throw new Error(`Assembly record page ${index + 1} is incomplete`);
    }
  }
  return {
    pdfPath: resolvedPdf,
    assemblyRecordPath: resolvedRecord,
    sha256: sha256File(resolvedPdf),
    pageCount: record.pageCount,
    dimensions: record.dimensions || null,
    ratio: record.ratio || null,
  };
}

function startPdfProduction(state, expectedPages, evidence, options = {}) {
  if (!Number.isInteger(expectedPages) || expectedPages < 1) {
    throw new Error("expected PDF page count must be a positive integer");
  }
  validateGate(state, "pdf-production");
  state.routeLocked = true;
  const executionProfile = options.executionProfile || state.artifacts.pdfProduction?.executionProfile || "standard";
  if (!["standard", "terra-stable"].includes(executionProfile)) {
    throw new Error("--execution-profile must be standard or terra-stable");
  }
  const timestamp = recordTransition(state, "pdf_production", evidence, { expectedPages });
  const prior = state.artifacts.pdfProduction;
  const reusablePages = prior?.revisionScope && prior.expectedPages === expectedPages ? prior.pages : [];
  const reusableHashes = new Set(reusablePages.map((page) => page.sha256));
  const reusableInspections = prior?.revisionScope
    ? (prior.pageInspections || []).filter((item) => reusableHashes.has(item.pageSha256))
    : [];
  let geometryContractVersion = 1;
  if (options.packetsPath) {
    const packetPath = path.resolve(options.packetsPath);
    if (fs.existsSync(packetPath) && fs.statSync(packetPath).isFile()) {
      const packetDocument = JSON.parse(fs.readFileSync(packetPath, "utf8"));
      if (Array.isArray(packetDocument.packets) && packetDocument.packets.length > 0
        && packetDocument.packets.every((packet) => packet.generatedGeometry && packet.deliveryGeometry)) {
        geometryContractVersion = 2;
      }
    }
  }
  state.artifacts.pdfProduction = {
    expectedPages,
    executionProfile,
    startedAt: timestamp,
    activeStartedAt: timestamp,
    targetMinutes: Number.isFinite(options.targetMinutes) ? options.targetMinutes : (
      expectedPages <= 5 ? 15 : expectedPages <= 10 ? 25 : expectedPages <= 20 ? 40 : expectedPages <= 30 ? 60 : null
    ),
    packetsPath: options.packetsPath ? path.resolve(options.packetsPath) : null,
    outputDirectory: options.outputDirectory ? path.resolve(options.outputDirectory) : null,
    geometryContractVersion,
    currentBatch: null,
    currentSlides: [],
    currentConcurrency: 0,
    stableBatches: 0,
    retries: 0,
    failures: [],
    events: [],
    batches: [],
    pageInspections: reusableInspections,
    regenerationQueue: [],
    localEditQueue: [],
    upstreamFixQueue: [],
    pageVersions: prior?.revisionScope ? (prior.pageVersions || []) : [],
    revisionScope: prior?.revisionScope || null,
    pages: reusablePages,
  };
  ensureRecoveryState(state.artifacts.pdfProduction);
  state.artifacts.pdfProduction.latestSchedule = scheduleProduction(state.artifacts.pdfProduction);
  state.artifacts.pdf = null;
  state.approvals.pdfPresentation = null;
  state.approvals.pdfApproval = null;
  state.artifacts.selectiveHandoff = null;
}

function startNativeProduction(state, storyboardPath, visualSystemPath, evidence, visualSystemMarkdownPath = null) {
  validateGate(state, "native-production");
  const storyboard = path.resolve(assertNonempty(storyboardPath, "storyboard"));
  if (!fs.existsSync(storyboard) || !fs.statSync(storyboard).isFile()) throw new Error(`Storyboard does not exist: ${storyboard}`);
  if (!visualSystemPath || !visualSystemMarkdownPath) throw new Error("Native production requires paired visual-system JSON and Markdown artifacts");
  const visualSystem = path.resolve(visualSystemPath);
  if (visualSystem && (!fs.existsSync(visualSystem) || !fs.statSync(visualSystem).isFile())) throw new Error(`Visual system does not exist: ${visualSystem}`);
  const visualSystemMarkdown = path.resolve(visualSystemMarkdownPath);
  if (visualSystemMarkdown && (!fs.existsSync(visualSystemMarkdown) || !fs.statSync(visualSystemMarkdown).isFile())) throw new Error(`Visual-system Markdown does not exist: ${visualSystemMarkdown}`);
  const timestamp = recordTransition(state, "native_production", evidence, { storyboardSha256: sha256File(storyboard) });
  state.routeLocked = true;
  state.artifacts.nativeProduction = {
    status: "building", storyboardPath: storyboard, storyboardSha256: sha256File(storyboard),
    visualSystemPath: visualSystem, visualSystemSha256: visualSystem ? sha256File(visualSystem) : null,
    visualSystemJsonPath: visualSystem, visualSystemJsonSha256: visualSystem ? sha256File(visualSystem) : null,
    visualSystemMarkdownPath: visualSystemMarkdown, visualSystemMarkdownSha256: visualSystemMarkdown ? sha256File(visualSystemMarkdown) : null,
    startedAt: timestamp, deckJob: null, pptx: null, previews: null, audit: null,
  };
}

function recordNativeGenerated(state, deckJobPath, pptxPath, previewsPath, auditPath, evidence) {
  if (state.currentStage !== "native_production") throw new Error(`Native result requires native_production; current stage is ${state.currentStage}`);
  const resolved = {};
  for (const [name, value] of Object.entries({ deckJobPath, pptxPath, auditPath })) {
    const file = path.resolve(assertNonempty(value, name));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`${name} does not exist: ${file}`);
    resolved[name] = file;
  }
  if (fs.readFileSync(resolved.pptxPath).subarray(0, 2).toString("ascii") !== "PK") throw new Error("Native PPTX has an invalid file signature");
  const audit = JSON.parse(fs.readFileSync(resolved.auditPath, "utf8"));
  if (audit.passed !== true || (audit.hardFailures || []).length) throw new Error("Native audit must pass with zero hard failures");
  const previews = path.resolve(assertNonempty(previewsPath, "previewsPath"));
  if (!fs.existsSync(previews) || !fs.statSync(previews).isDirectory()) throw new Error(`Preview directory does not exist: ${previews}`);
  const timestamp = recordTransition(state, "native_generated", evidence, { pptxSha256: sha256File(resolved.pptxPath) });
  Object.assign(state.artifacts.nativeProduction, {
    status: "generated", deckJob: { path: resolved.deckJobPath, sha256: sha256File(resolved.deckJobPath) },
    pptx: { path: resolved.pptxPath, sha256: sha256File(resolved.pptxPath) }, previews: { path: previews },
    audit: { path: resolved.auditPath, sha256: sha256File(resolved.auditPath) }, generatedAt: timestamp,
  });
}

function markNativePresented(state, evidence) {
  if (state.currentStage !== "native_generated") throw new Error(`Native presentation requires native_generated; current stage is ${state.currentStage}`);
  const timestamp = recordTransition(state, "native_presented", evidence);
  state.artifacts.nativeProduction.presentedAt = timestamp;
}

function approveNative(state, evidence) {
  if (state.currentStage !== "native_presented") throw new Error(`Native approval requires native_presented; current stage is ${state.currentStage}`);
  const explicitEvidence = assertExplicitApprovalEvidence(evidence);
  const timestamp = recordTransition(state, "native_approved", explicitEvidence);
  state.approvals.nativeApproval = { at: timestamp, evidence: explicitEvidence, pptxSha256: state.artifacts.nativeProduction?.pptx?.sha256 || null };
}

function recordPdfPage(state, slideNumber, imagePath, evidence, details = {}) {
  if (state.currentStage !== "pdf_production") {
    throw new Error(`PDF pages can be recorded only during pdf_production; current stage is ${state.currentStage}`);
  }
  const production = state.artifacts.pdfProduction;
  if (!["imagegen_a", "imagegen_b"].includes(details.agent)) {
    throw new Error("record-page --agent must be imagegen_a or imagegen_b");
  }
  if (production?.executionProfile === "terra-stable" && details.agent !== "imagegen_a") {
    throw new Error("terra-stable permits record-page only from imagegen_a");
  }
  if (!["initial", "retry", "local-edit", "full-regenerate"].includes(details.attempt)) {
    throw new Error("record-page --attempt must be initial, retry, local-edit, or full-regenerate");
  }
  if (!production || !Number.isInteger(production.expectedPages)) {
    throw new Error("PDF production manifest is missing");
  }
  if (!Number.isInteger(slideNumber) || slideNumber < 1 || slideNumber > production.expectedPages) {
    throw new Error(`slide number must be between 1 and ${production.expectedPages}`);
  }
  const sourceImage = path.resolve(assertNonempty(imagePath, "page image"));
  if (!fs.existsSync(sourceImage) || !fs.statSync(sourceImage).isFile()) {
    throw new Error(`Page image does not exist: ${sourceImage}`);
  }
  const sourceMetadata = imageMetadata(sourceImage);
  const extension = sourceMetadata.format === "jpeg" ? ".jpg" : ".png";
  const sourceSha256 = sha256File(sourceImage);
  let geometryRecordPath = null;
  let geometryRecord = null;
  if (production.geometryContractVersion >= 2 || details.geometryRecordPath) {
    geometryRecordPath = path.resolve(assertNonempty(details.geometryRecordPath, "geometry record"));
    if (!fs.existsSync(geometryRecordPath) || !fs.statSync(geometryRecordPath).isFile()) {
      throw new Error(`Geometry record does not exist: ${geometryRecordPath}`);
    }
    geometryRecord = JSON.parse(fs.readFileSync(geometryRecordPath, "utf8"));
    if (geometryRecord.valid !== true || !geometryRecord.generatedGeometry || !geometryRecord.deliveryGeometry || !geometryRecord.deliveryMapping) {
      throw new Error("Geometry record is incomplete or invalid");
    }
    if (path.resolve(geometryRecord.acceptedImage) !== sourceImage || geometryRecord.acceptedSha256 !== sourceSha256) {
      throw new Error("Recorded page does not match the geometry record accepted image and SHA-256");
    }
    if (sourceMetadata.width !== geometryRecord.generatedGeometry.width || sourceMetadata.height !== geometryRecord.generatedGeometry.height) {
      throw new Error("Recorded page does not match the validated generated geometry");
    }
    if (production.geometryContractVersion >= 2) {
      const packetDocument = JSON.parse(fs.readFileSync(production.packetsPath, "utf8"));
      const packet = packetDocument.packets.find((item) => item.slideNumber === slideNumber);
      if (!packet) throw new Error(`Production packet is missing slide ${slideNumber}`);
      const expectedGenerated = packet.generatedGeometry;
      const expectedDelivery = packet.deliveryGeometry;
      if (geometryRecord.generatedGeometry.minimumWidth !== expectedGenerated.minimumWidth
        || geometryRecord.generatedGeometry.minimumHeight !== expectedGenerated.minimumHeight
        || geometryRecord.deliveryGeometry.width !== expectedDelivery.width
        || geometryRecord.deliveryGeometry.height !== expectedDelivery.height
        || geometryRecord.deliveryGeometry.ratio !== expectedDelivery.ratio) {
        throw new Error("Geometry record does not match the slide packet geometry contracts");
      }
    }
  }
  production.pageVersions ||= [];
  let resolvedImage = sourceImage;
  let revisionImagePath = sourceImage;
  const existingPage = production.pages.find((item) => item.slideNumber === slideNumber) || null;
  const matchingVersion = production.pageVersions.find((item) => item.slideNumber === slideNumber && item.sha256 === sourceSha256) || null;
  const generationNumber = matchingVersion?.generationNumber || (
    Math.max(0, ...production.pageVersions.filter((item) => item.slideNumber === slideNumber).map((item) => item.generationNumber || 0)) + 1
  );
  let repair = null;
  if (details.attempt === "local-edit") {
    repair = (production.localEditQueue || []).find((item) => item.repairId === details.repairId && item.slideNumber === slideNumber && item.status === "queued");
    if (!repair) throw new Error("local-edit requires a matching queued --repair-id");
    if (!existingPage || existingPage.sha256 !== repair.sourceSha256) {
      throw new Error("local-edit source page no longer matches the queued repair");
    }
  }
  if (production.outputDirectory) {
    fs.mkdirSync(production.outputDirectory, { recursive: true });
    revisionImagePath = matchingVersion?.imagePath || path.join(
      production.outputDirectory,
      `slide-${String(slideNumber).padStart(3, "0")}-v${String(generationNumber).padStart(3, "0")}${extension}`,
    );
    if (!matchingVersion && path.resolve(revisionImagePath) !== sourceImage) {
      const relative = path.relative(production.outputDirectory, sourceImage);
      const disposableIncoming = relative && !relative.startsWith("..") && !path.isAbsolute(relative)
        && /^incoming-slide-/i.test(path.basename(sourceImage));
      if (disposableIncoming) {
        try {
          fs.renameSync(sourceImage, revisionImagePath);
        } catch {
          fs.copyFileSync(sourceImage, revisionImagePath);
          fs.unlinkSync(sourceImage);
        }
      } else {
        fs.copyFileSync(sourceImage, revisionImagePath);
      }
    } else if (matchingVersion) {
      const relative = path.relative(production.outputDirectory, sourceImage);
      const disposableIncoming = relative && !relative.startsWith("..") && !path.isAbsolute(relative)
        && /^incoming-slide-/i.test(path.basename(sourceImage));
      if (disposableIncoming && path.resolve(sourceImage) !== path.resolve(revisionImagePath)) fs.unlinkSync(sourceImage);
    }
    resolvedImage = revisionImagePath;
  }
  if (!fs.existsSync(resolvedImage) || !fs.statSync(resolvedImage).isFile()) {
    throw new Error(`Page image does not exist: ${resolvedImage}`);
  }
  const metadata = imageMetadata(resolvedImage);
  const timestamp = now();
  const startedAt = details.startedAt || timestamp;
  const durationMs = Math.max(0, Date.parse(timestamp) - Date.parse(startedAt) || 0);
  const page = {
    slideNumber,
    pageClass: details.pageClass || existingPage?.pageClass || null,
    pageSystem: details.pageSystem || existingPage?.pageSystem || null,
    originImagePath: sourceImage,
    sourceImagePath: revisionImagePath,
    revisionImagePath,
    imagePath: resolvedImage,
    sha256: sha256File(resolvedImage),
    width: metadata.width,
    height: metadata.height,
    ratio: metadata.ratio,
    startedAt,
    completedAt: timestamp,
    durationMs,
    retries: Number.isInteger(details.retries) ? details.retries : 0,
    concurrency: Number.isInteger(details.concurrency) ? details.concurrency : null,
    batch: details.batch || null,
    agent: details.agent,
    attempt: details.attempt,
    repairId: details.repairId || null,
    duplicateContent: Boolean(matchingVersion),
    recordedAt: timestamp,
    generationNumber,
    geometryRecord: geometryRecordPath ? { path: geometryRecordPath, sha256: sha256File(geometryRecordPath) } : null,
    generatedGeometry: geometryRecord?.generatedGeometry || null,
    deliveryGeometry: geometryRecord?.deliveryGeometry || null,
    deliveryMapping: geometryRecord?.deliveryMapping || null,
  };
  const existingIndex = production.pages.findIndex((item) => item.slideNumber === slideNumber);
  if (existingIndex >= 0) production.pages[existingIndex] = page;
  else production.pages.push(page);
  production.pages.sort((left, right) => left.slideNumber - right.slideNumber);
  for (const version of production.pageVersions) {
    if (version.slideNumber === slideNumber && version.status === "current") {
      version.status = "superseded";
      version.supersededAt = timestamp;
    }
  }
  let currentVersion = matchingVersion;
  if (matchingVersion) {
    matchingVersion.status = "current";
    matchingVersion.reusedAt ||= [];
    matchingVersion.reusedAt.push(timestamp);
  } else {
    currentVersion = {
      versionId: `slide-${String(slideNumber).padStart(3, "0")}-v${String(generationNumber).padStart(3, "0")}`,
      slideNumber,
      generationNumber,
      imagePath: revisionImagePath,
      stableImagePath: revisionImagePath,
      sha256: page.sha256,
      width: page.width,
      height: page.height,
      attempt: page.attempt,
      repairId: page.repairId,
      status: "current",
      recordedAt: timestamp,
    };
    production.pageVersions.push(currentVersion);
  }
  if (repair) {
    repair.status = "awaiting-verification";
    repair.editedSha256 = page.sha256;
    repair.editedVersionId = currentVersion.versionId;
    repair.editedAt = timestamp;
  }
  for (const queued of production.regenerationQueue || []) {
    if (queued.slideNumber === slideNumber && queued.status === "queued" && details.attempt === "full-regenerate") {
      queued.status = "completed";
      queued.completedAt = timestamp;
      queued.replacementSha256 = page.sha256;
    }
  }
  production.retries = production.pages.reduce((sum, item) => sum + (item.retries || 0), 0);
  recordStableCompletion(production, {
    agent: details.agent,
    attempt: details.attempt,
    durationMs,
  });
  production.latestSchedule = scheduleProduction(production);
  state.history.push({
    from: state.currentStage,
    to: state.currentStage,
    at: timestamp,
    evidence: assertNonempty(evidence, "page-generation evidence"),
    recordedPage: slideNumber,
    pageSha256: page.sha256,
    reusedExistingVersion: Boolean(matchingVersion),
    generationLine: page.agent,
    schedulerMode: production.scheduler.mode,
  });
}

function normalizeDefects(defects, slideNumber, page) {
  if (!Array.isArray(defects) || defects.length === 0) throw new Error("A non-pass inspection requires at least one structured defect");
  const allowedTypes = new Set(["extra-copy", "wrong-copy", "missing-copy", "local-visual", "layout", "structure", "system-drift", "data", "other"]);
  const allowedSeverity = new Set(["low", "medium", "high", "critical"]);
  return defects.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`Defect ${index + 1} must be an object`);
    const type = assertNonempty(raw.type, `defect ${index + 1} type`);
    if (!allowedTypes.has(type)) throw new Error(`Unsupported defect type: ${type}`);
    const severity = raw.severity || "medium";
    if (!allowedSeverity.has(severity)) throw new Error(`Unsupported defect severity: ${severity}`);
    const observed = assertNonempty(raw.observed, `defect ${index + 1} observed`);
    const expected = assertNonempty(raw.expected, `defect ${index + 1} expected`);
    const allowedChanges = Array.isArray(raw.allowedChanges) ? raw.allowedChanges.map(String).filter(Boolean) : [];
    const preserve = Array.isArray(raw.preserve) ? raw.preserve.map(String).filter(Boolean) : [];
    return {
      defectId: raw.defectId || `s${String(slideNumber).padStart(3, "0")}-${page.generationNumber || 1}-d${index + 1}`,
      type,
      severity,
      region: raw.region || "specified defect region",
      bbox: raw.bbox || null,
      observed,
      expected,
      allowedChanges,
      preserve,
      repairMode: raw.repairMode || null,
      sourceLocation: raw.sourceLocation || null,
    };
  });
}

function recordPageInspection(state, slideNumber, expectedSha256, status, agent, details, evidence, durationMs = null, defects = []) {
  if (state.currentStage !== "pdf_production") {
    throw new Error(`Page inspection is available only during pdf_production; current stage is ${state.currentStage}`);
  }
  if (status === "regenerate") status = "regenerate-full";
  if (!["pass", "repair-local", "regenerate-full", "upstream-fix", "user-review"].includes(status)) {
    throw new Error("Inspection status must be pass, repair-local, regenerate-full, upstream-fix, or user-review");
  }
  const production = state.artifacts.pdfProduction;
  const page = production.pages.find((item) => item.slideNumber === slideNumber);
  if (!page) throw new Error(`Cannot inspect unrecorded slide ${slideNumber}`);
  if (assertNonempty(expectedSha256, "page SHA-256") !== page.sha256) {
    throw new Error(`Inspection SHA-256 is stale for slide ${slideNumber}`);
  }
  const timestamp = now();
  if ((production.pageInspections || []).some((item) => item.slideNumber === slideNumber && item.pageSha256 === page.sha256)) {
    throw new Error(`The current image for slide ${slideNumber} is already inspected`);
  }
  const normalizedDefects = Array.isArray(defects) && defects.length
    ? normalizeDefects(defects, slideNumber, page)
    : [];
  if (status !== "pass" && normalizedDefects.length === 0) {
    throw new Error("A non-pass inspection requires at least one structured defect");
  }
  const actionableDefects = normalizedDefects.filter((defect) => defect.severity === "critical");
  const ignoredDefects = normalizedDefects.filter((defect) => defect.severity !== "critical");
  const requestedStatus = status;
  if (status !== "pass" && actionableDefects.length === 0) status = "pass";
  const inspection = {
    slideNumber,
    pageSha256: page.sha256,
    generationNumber: page.generationNumber || 1,
    status,
    agent: assertNonempty(agent, "inspection agent"),
    details: assertNonempty(details, "inspection details"),
    defects: actionableDefects,
    ignoredDefects,
    requestedStatus,
    durationMs: Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : null,
    inspectedAt: timestamp,
  };
  production.pageInspections.push(inspection);
  if (status === "repair-local") {
    const repairId = `repair-${String(slideNumber).padStart(3, "0")}-${page.generationNumber || 1}`;
    production.localEditQueue.push({
      sequence: production.localEditQueue.length + 1,
      repairId,
      slideNumber,
      pageSystem: page.pageSystem,
      sourceSha256: page.sha256,
      sourceImagePath: page.revisionImagePath || page.imagePath,
      defects: actionableDefects,
      maxAttempts: 1,
      attempts: 0,
      status: "queued",
      queuedAt: timestamp,
    });
  } else if (status === "regenerate-full") {
    production.regenerationQueue.push({
      sequence: production.regenerationQueue.length + 1,
      slideNumber,
      rejectedSha256: page.sha256,
      reason: inspection.details,
      defects: actionableDefects,
      mode: "full-regenerate",
      status: "queued",
      queuedAt: timestamp,
    });
  } else if (status === "upstream-fix") {
    production.upstreamFixQueue.push({
      fixId: `upstream-${String(slideNumber).padStart(3, "0")}-${page.generationNumber || 1}`,
      slideNumber,
      pageSystem: page.pageSystem,
      sourceSha256: page.sha256,
      defects: actionableDefects,
      status: "queued",
      queuedAt: timestamp,
    });
  }
  const recurringTypes = new Set(actionableDefects.map((defect) => defect.type));
  for (const type of recurringTypes) {
    const affected = production.pageInspections.filter((item) =>
      item.defects?.some((defect) => defect.type === type)
      && production.pages.find((candidate) => candidate.slideNumber === item.slideNumber)?.pageSystem === page.pageSystem
    );
    if (affected.length >= 2 && !production.upstreamFixQueue.some((item) => item.pageSystem === page.pageSystem && item.defects?.some((defect) => defect.type === type) && item.status === "queued")) {
      const affectedSlides = [...new Set(affected.map((item) => item.slideNumber))];
      for (const item of production.localEditQueue) {
        if (affectedSlides.includes(item.slideNumber) && item.status === "queued" && item.defects?.some((defect) => defect.type === type)) {
          item.status = "superseded-by-upstream-fix";
          item.supersededAt = timestamp;
        }
      }
      production.upstreamFixQueue.push({
        fixId: `upstream-${page.pageSystem}-${type}-${timestamp.replace(/\D/g, "").slice(0, 14)}`,
        slideNumber: null,
        affectedSlides,
        pageSystem: page.pageSystem,
        sourceSha256: null,
        defects: actionableDefects.filter((defect) => defect.type === type),
        status: "queued",
        queuedAt: timestamp,
      });
    }
  }
  state.history.push({
    from: state.currentStage,
    to: state.currentStage,
    at: timestamp,
    evidence: assertNonempty(evidence, "page-inspection evidence"),
    inspectedPage: slideNumber,
    inspectionStatus: status,
    pageSha256: page.sha256,
  });
  applySchedulerEvent(production, { type: "inspection-complete", agent: "checker", slideNumber });
  production.latestSchedule = scheduleProduction(production);
}

function resolveUpstreamFix(state, fixId, evidence) {
  if (state.currentStage !== "pdf_production") throw new Error("Upstream fixes are available only during pdf_production");
  const production = state.artifacts.pdfProduction;
  const fix = (production.upstreamFixQueue || []).find((item) => item.fixId === fixId && item.status === "queued");
  if (!fix) throw new Error("Queued upstream fix was not found");
  const timestamp = now();
  fix.status = "resolved";
  fix.resolvedAt = timestamp;
  fix.evidence = assertNonempty(evidence, "upstream-fix evidence");
  const affectedSlides = fix.affectedSlides || (Number.isInteger(fix.slideNumber) ? [fix.slideNumber] : []);
  for (const slideNumber of affectedSlides) {
    const page = production.pages.find((item) => item.slideNumber === slideNumber);
    if (!page) continue;
    if (!production.regenerationQueue.some((item) => item.slideNumber === slideNumber && item.status === "queued")) {
      production.regenerationQueue.push({
        sequence: production.regenerationQueue.length + 1,
        slideNumber,
        rejectedSha256: page.sha256,
        reason: `Shared production rule corrected by ${fixId}`,
        defects: fix.defects,
        mode: "full-regenerate-after-upstream-fix",
        status: "queued",
        queuedAt: timestamp,
      });
    }
  }
  state.history.push({
    from: state.currentStage,
    to: state.currentStage,
    at: timestamp,
    evidence: fix.evidence,
    resolvedUpstreamFix: fixId,
    affectedSlides,
  });
  production.latestSchedule = scheduleProduction(production);
}

function verifyPageRepair(state, repairId, editedSha256, status, details, evidence) {
  if (state.currentStage !== "pdf_production") throw new Error("Repair verification is available only during pdf_production");
  if (!["accept", "reject"].includes(status)) throw new Error("Repair verification status must be accept or reject");
  const production = state.artifacts.pdfProduction;
  const repair = (production.localEditQueue || []).find((item) => item.repairId === repairId);
  if (!repair || repair.status !== "awaiting-verification") throw new Error("Repair is not awaiting verification");
  const page = production.pages.find((item) => item.slideNumber === repair.slideNumber);
  if (!page || page.sha256 !== assertNonempty(editedSha256, "edited SHA-256") || page.sha256 !== repair.editedSha256) {
    throw new Error("Edited page SHA-256 does not match the pending repair");
  }
  const timestamp = now();
  repair.attempts += 1;
  repair.verification = {
    status,
    details: assertNonempty(details, "repair verification details"),
    verifiedAt: timestamp,
  };
  if (status === "accept") {
    repair.status = "completed";
    production.pageInspections.push({
      slideNumber: page.slideNumber,
      pageSha256: page.sha256,
      generationNumber: page.generationNumber,
      status: "pass",
      agent: "checker",
      details: repair.verification.details,
      defects: [],
      repairId,
      durationMs: null,
      inspectedAt: timestamp,
    });
  } else {
    repair.status = "rejected";
    const priorVersion = [...production.pageVersions].reverse().find((version) =>
      version.slideNumber === page.slideNumber && version.sha256 === repair.sourceSha256
    );
    if (!priorVersion || !fs.existsSync(priorVersion.imagePath)) throw new Error("Original page revision is unavailable for rollback");
    const restoredMetadata = imageMetadata(priorVersion.imagePath);
    Object.assign(page, {
      originImagePath: priorVersion.imagePath,
      sourceImagePath: priorVersion.imagePath,
      revisionImagePath: priorVersion.imagePath,
      imagePath: priorVersion.imagePath,
      sha256: sha256File(priorVersion.imagePath),
      width: restoredMetadata.width,
      height: restoredMetadata.height,
      ratio: restoredMetadata.ratio,
      attempt: priorVersion.attempt,
      repairId: null,
      generationNumber: priorVersion.generationNumber,
      recordedAt: timestamp,
    });
    for (const version of production.pageVersions) {
      if (version.slideNumber === page.slideNumber) version.status = version.versionId === priorVersion.versionId ? "current" : (version.status === "current" ? "rejected" : version.status);
    }
    const severe = repair.defects.some((defect) => ["high", "critical"].includes(defect.severity) || ["layout", "structure", "data"].includes(defect.type));
    if (severe) {
      production.regenerationQueue.push({
        sequence: production.regenerationQueue.length + 1,
        slideNumber: page.slideNumber,
        rejectedSha256: page.sha256,
        reason: `Local edit rejected: ${repair.verification.details}`,
        defects: repair.defects,
        mode: "full-regenerate",
        status: "queued",
        queuedAt: timestamp,
      });
    } else {
      production.pageInspections.push({
        slideNumber: page.slideNumber,
        pageSha256: page.sha256,
        generationNumber: page.generationNumber,
        status: "user-review",
        agent: "checker",
        details: `Local edit rejected and original restored: ${repair.verification.details}`,
        defects: repair.defects,
        repairId,
        durationMs: null,
        inspectedAt: timestamp,
      });
    }
  }
  state.history.push({
    from: state.currentStage,
    to: state.currentStage,
    at: timestamp,
    evidence: assertNonempty(evidence, "repair-verification evidence"),
    repairId,
    repairStatus: status,
    slideNumber: repair.slideNumber,
  });
  applySchedulerEvent(production, { type: "inspection-complete", agent: "checker", slideNumber: repair.slideNumber });
  production.latestSchedule = scheduleProduction(production);
}

function recordPdfEvent(state, event) {
  if (state.currentStage !== "pdf_production") throw new Error("PDF events can be recorded only during pdf_production");
  const production = state.artifacts.pdfProduction;
  if (production.executionProfile === "terra-stable" && event.agent === "imagegen_b") {
    throw new Error("terra-stable does not permit imagegen_b events");
  }
  const timestamp = now();
  const type = assertNonempty(event.type, "event type");
  const status = event.status || "recorded";
  if (event.agent && !["imagegen_a", "imagegen_b", "checker"].includes(event.agent)) {
    throw new Error("record-event --agent must be imagegen_a, imagegen_b, or checker");
  }
  if (["timeout", "generation-timeout"].includes(type)) {
    if (!Number.isFinite(event.durationMs) || event.durationMs <= 10 * 60 * 1000 || event.hasProgress === true) {
      throw new Error("timeout requires duration greater than 10 minutes and no progress signal");
    }
  }
  if (type === "material-latency") {
    const latency = normalLatency(production);
    if (event.hasProgress !== true) throw new Error("material-latency requires --has-progress true");
    const materialThresholdMs = latency.materialGrowthMs ?? 6 * 60 * 1000;
    if (!Number.isFinite(event.durationMs) || event.durationMs <= materialThresholdMs) {
      throw new Error(`material-latency duration must exceed ${materialThresholdMs} ms`);
    }
  }
  production.events.push({
    type,
    status,
    slideNumber: Number.isInteger(event.slideNumber) ? event.slideNumber : null,
    batch: event.batch || null,
    concurrency: Number.isInteger(event.concurrency) ? event.concurrency : null,
    durationMs: Number.isFinite(event.durationMs) ? event.durationMs : null,
    details: event.details || null,
    agent: event.agent || null,
    hasProgress: event.hasProgress === true,
    at: timestamp,
  });
  if (["queue", "reconnect", "disconnect", "rate-limit", "timeout", "failure", "latency", "material-latency", "generation-failure", "generation-timeout", "generation-disconnect", "probe-failure", "text-error", "visual-drift"].includes(type)) {
    production.failures.push({ type, slideNumber: event.slideNumber || null, agent: event.agent || null, at: timestamp, details: event.details || null });
    if (Number.isInteger(event.slideNumber)) {
      production.currentSlides = (production.currentSlides || []).filter((slide) => slide !== event.slideNumber);
      production.currentConcurrency = production.currentSlides.length;
    }
  }
  if (type === "retry") production.retries += 1;
  if (type === "batch-start") {
    production.currentBatch = event.batch || null;
    production.currentSlides = event.slides || [];
    production.currentConcurrency = event.concurrency || 1;
  }
  if (type === "batch-complete") {
    production.batches.push({
      batch: event.batch || null,
      slides: event.slides || [],
      concurrency: event.concurrency || production.currentConcurrency,
      durationMs: Number.isFinite(event.durationMs) ? event.durationMs : null,
      stable: event.status === "stable",
      completedAt: timestamp,
    });
    production.stableBatches = event.status === "stable" ? production.stableBatches + 1 : 0;
    production.currentBatch = null;
    production.currentSlides = [];
    production.currentConcurrency = 0;
  }
  applySchedulerEvent(production, {
    type,
    agent: event.agent,
    slideNumber: event.slideNumber,
    durationMs: event.durationMs,
    hasProgress: event.hasProgress === true,
  });
  production.latestSchedule = scheduleProduction(production);
}

function recordPdfQa(state, durationMs, evidence, consistencyReportPath = null) {
  if (state.currentStage !== "pdf_production") throw new Error("PDF QA can be recorded only during pdf_production");
  const production = state.artifacts.pdfProduction;
  if (production.qualityCheck) throw new Error("Bounded visual quality check is already recorded");
  let consistencyReport = null;
  if (consistencyReportPath) {
    const resolved = path.resolve(consistencyReportPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw new Error(`Consistency report does not exist: ${resolved}`);
    const report = JSON.parse(fs.readFileSync(resolved, "utf8"));
    if (report.script !== "validate-page-system-consistency.js" || report.valid !== true) {
      throw new Error("Consistency report must be a passing validate-page-system-consistency.js result");
    }
    if (report.pageCount !== production.expectedPages || report.visuallyReviewedPages !== production.expectedPages) {
      throw new Error("Consistency report must cover every expected PDF page with completed visual observations");
    }
    consistencyReport = { path: resolved, sha256: sha256File(resolved), pageCount: report.pageCount };
  }
  production.qualityCheck = {
    at: now(),
    durationMs: Number.isFinite(durationMs) ? durationMs : null,
    evidence: assertNonempty(evidence, "quality-check evidence"),
    consistencyReport,
  };
}

function validatePdfProductionComplete(state, artifact) {
  const production = state.artifacts.pdfProduction;
  if (!production || !Number.isInteger(production.expectedPages)) {
    throw new Error("PDF production manifest is missing");
  }
  if (artifact.pageCount !== production.expectedPages) {
    throw new Error(`PDF page count ${artifact.pageCount} does not match expected production count ${production.expectedPages}`);
  }
  if (!Array.isArray(production.pages) || production.pages.length !== production.expectedPages) {
    throw new Error(`PDF production is incomplete: recorded ${production.pages?.length || 0} of ${production.expectedPages} pages`);
  }
  const pendingRegeneration = (production.regenerationQueue || []).filter((item) => item.status === "queued");
  const pendingLocalEdits = (production.localEditQueue || []).filter((item) => ["queued", "awaiting-verification"].includes(item.status));
  const pendingUpstreamFixes = (production.upstreamFixQueue || []).filter((item) => item.status === "queued");
  if (pendingRegeneration.length) {
    throw new Error(`PDF production has ${pendingRegeneration.length} queued regeneration item(s)`);
  }
  if (pendingLocalEdits.length) throw new Error(`PDF production has ${pendingLocalEdits.length} unresolved local repair item(s)`);
  if (pendingUpstreamFixes.length) throw new Error(`PDF production has ${pendingUpstreamFixes.length} unresolved upstream fix item(s)`);
  for (const page of production.pages) {
    const inspection = [...(production.pageInspections || [])]
      .reverse()
      .find((item) => item.slideNumber === page.slideNumber && item.pageSha256 === page.sha256);
    if (!inspection || !["pass", "user-review"].includes(inspection.status)) {
      throw new Error(`Slide ${page.slideNumber} requires an inspection result for its current image before assembly`);
    }
  }
  const record = JSON.parse(fs.readFileSync(artifact.assemblyRecordPath, "utf8"));
  for (let index = 0; index < production.expectedPages; index += 1) {
    const expectedSlide = index + 1;
    const page = production.pages[index];
    const assembled = record.pages[index];
    if (!page || page.slideNumber !== expectedSlide) {
      throw new Error(`PDF production is missing recorded slide ${expectedSlide}`);
    }
    if (path.resolve(assembled.source) !== path.resolve(page.imagePath)) {
      throw new Error(`Assembly source for slide ${expectedSlide} does not match the recorded generated page`);
    }
    if (assembled.sha256 !== page.sha256) {
      throw new Error(`Assembly hash for slide ${expectedSlide} does not match the recorded generated page`);
    }
  }
}

function recordPdfGenerated(state, pdfPath, assemblyRecordPath, evidence) {
  requireNextStage(state, "pdf_generated");
  const artifact = validateAssemblyRecord(pdfPath, assemblyRecordPath);
  validatePdfProductionComplete(state, artifact);
  const timestamp = recordTransition(state, "pdf_generated", evidence, {
    pdfSha256: artifact.sha256,
  });
  state.artifacts.pdf = { ...artifact, generatedAt: timestamp };
  state.approvals.pdfPresentation = null;
  state.approvals.pdfApproval = null;
  state.artifacts.selectiveHandoff = null;
}

function markPdfPresented(state, evidence) {
  if (!state.artifacts.pdf) throw new Error("Cannot present PDF: no validated PDF artifact is recorded");
  const timestamp = recordTransition(state, "pdf_presented", evidence, {
    pdfSha256: state.artifacts.pdf.sha256,
  });
  state.approvals.pdfPresentation = {
    at: timestamp,
    evidence: evidence.trim(),
    pdfSha256: state.artifacts.pdf.sha256,
  };
}

function approvePdf(state,evidence){
  if(state.currentStage!=="pdf_presented")throw new Error(`PDF approval requires pdf_presented; current stage is ${state.currentStage}`);
  const explicitEvidence=assertExplicitApprovalEvidence(evidence);
  const artifact=verifyPdfArtifact(state);
  const timestamp=recordTransition(state,"pdf_approved",explicitEvidence,{pdfSha256:artifact.sha256,pdfPath:artifact.pdfPath});
  state.approvals.pdfApproval={
    at:timestamp,evidence:explicitEvidence,pdfPath:artifact.pdfPath,pdfSha256:artifact.sha256,pageCount:artifact.pageCount
  };
  state.artifacts.selectiveHandoff=null;
}

function verifyApprovedPdf(state){
  const artifact=verifyPdfArtifact(state);
  const approval=state.approvals.pdfApproval;
  if(!approval)throw new Error("The current PDF has not been explicitly approved");
  if(path.resolve(approval.pdfPath)!==path.resolve(artifact.pdfPath)||approval.pdfSha256!==artifact.sha256){
    throw new Error("The approved PDF path or SHA-256 does not match the current PDF artifact");
  }
  return artifact;
}

function startSelectiveHandoff(state,evidence){
  if(state.currentStage!=="pdf_approved"&&state.currentStage!=="handoff_failed"){
    throw new Error(`Selective Editable PPT handoff requires pdf_approved or handoff_failed; current stage is ${state.currentStage}`);
  }
  const artifact=verifyApprovedPdf(state);
  const timestamp=now();
  state.history.push({
    from:state.currentStage,to:"selective_workbench_starting",at:timestamp,
    evidence:assertNonempty(evidence,"handoff-start evidence"),pdfPath:artifact.pdfPath,pdfSha256:artifact.sha256
  });
  state.currentStage="selective_workbench_starting";
  state.artifacts.selectiveHandoff={
    status:"starting",approvedPdfPath:artifact.pdfPath,approvedPdfSha256:artifact.sha256,
    pageCount:artifact.pageCount,startedAt:timestamp,events:[],failures:[],
  };
}

function recordWorkbenchOpened(state,url,evidence){
  if(state.currentStage!=="selective_workbench_starting")throw new Error(`Workbench-open evidence requires selective_workbench_starting; current stage is ${state.currentStage}`);
  verifyApprovedPdf(state);
  const workbenchUrl=assertNonempty(url,"workbench URL");
  if(!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(workbenchUrl))throw new Error("Workbench URL must be a loopback HTTP URL");
  const timestamp=recordTransition(state,"selective_workbench_opened",evidence,{workbenchUrl});
  Object.assign(state.artifacts.selectiveHandoff,{status:"opened",workbenchUrl,openedAt:timestamp});
}

function startSelectiveImport(state,quality,evidence){
  if(state.currentStage!=="selective_workbench_opened")throw new Error(`Selective PDF import requires selective_workbench_opened; current stage is ${state.currentStage}`);
  verifyApprovedPdf(state);
  const tier=quality||"balanced";
  if(!["fast","balanced","high-quality"].includes(tier))throw new Error("Import quality must be fast, balanced, or high-quality");
  const timestamp=recordTransition(state,"selective_pdf_importing",evidence,{quality:tier});
  Object.assign(state.artifacts.selectiveHandoff,{status:"importing",quality:tier,importStartedAt:timestamp});
}

function recordSelectiveImport(state,resultPath,evidence){
  if(state.currentStage!=="selective_pdf_importing")throw new Error(`Selective import result requires selective_pdf_importing; current stage is ${state.currentStage}`);
  const artifact=verifyApprovedPdf(state);
  const resolved=path.resolve(assertNonempty(resultPath,"plugin result"));
  if(!fs.existsSync(resolved)||!fs.statSync(resolved).isFile())throw new Error(`Plugin result does not exist: ${resolved}`);
  const result=JSON.parse(fs.readFileSync(resolved,"utf8"));
  const imported=result.import||result;
  if(result.ok!==true||imported.status!=="imported")throw new Error("Plugin result does not report a completed import");
  if(path.resolve(result.pdf?.path||"")!==path.resolve(artifact.pdfPath)||result.pdf?.sha256!==artifact.sha256){
    throw new Error("Plugin result PDF path or SHA-256 does not match the approved PDF");
  }
  if(imported.pageCount!==artifact.pageCount||imported.importedPages!==artifact.pageCount){
    throw new Error("Plugin import page count does not match the approved PDF");
  }
  if(!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(result.url||""))throw new Error("Plugin result is missing a valid local workbench URL");
  const timestamp=recordTransition(state,"selective_pdf_imported",evidence,{
    pdfSha256:artifact.sha256,pageCount:artifact.pageCount,quality:imported.quality,workbenchUrl:result.url
  });
  Object.assign(state.artifacts.selectiveHandoff,{
    status:"imported",resultPath:resolved,resultSha256:sha256File(resolved),workbenchUrl:result.url,
    quality:imported.quality,importedPages:imported.importedPages,failedPages:imported.failedPages||[],
    warnings:imported.warnings||[],projectPath:imported.projectPath||null,importCompletedAt:timestamp
  });
}

function completeSelectiveHandoff(state,evidence){
  if(state.currentStage!=="selective_pdf_imported")throw new Error(`Handoff completion requires selective_pdf_imported; current stage is ${state.currentStage}`);
  verifyApprovedPdf(state);
  const timestamp=recordTransition(state,"handoff_complete",evidence);
  Object.assign(state.artifacts.selectiveHandoff,{status:"complete",completedAt:timestamp});
}

function recordHandoffFailure(state,step,error,retryable,evidence){
  if(!["selective_workbench_starting","selective_workbench_opened","selective_pdf_importing"].includes(state.currentStage)){
    throw new Error(`Handoff failure cannot be recorded from ${state.currentStage}`);
  }
  verifyApprovedPdf(state);
  const timestamp=now();
  const failure={
    at:timestamp,from:state.currentStage,step:assertNonempty(step,"failed step"),
    error:assertNonempty(error,"handoff error"),retryable:retryable!==false,evidence:assertNonempty(evidence,"failure evidence")
  };
  state.history.push({from:state.currentStage,to:"handoff_failed",...failure});
  state.currentStage="handoff_failed";
  state.artifacts.selectiveHandoff||={events:[],failures:[]};
  state.artifacts.selectiveHandoff.failures||=[];
  state.artifacts.selectiveHandoff.failures.push(failure);
  state.artifacts.selectiveHandoff.status="failed";
}

function reopenPdf(state, evidence, slides = []) {
  if (!["pdf_presented","pdf_approved","handoff_failed"].includes(state.currentStage)) {
    throw new Error(`PDF revision can be opened only from pdf_presented, pdf_approved, or handoff_failed; current stage is ${state.currentStage}`);
  }
  const timestamp = now();
  state.history.push({
    from: state.currentStage,
    to: "visual_direction_approved",
    at: timestamp,
    evidence: assertNonempty(evidence, "PDF revision evidence"),
    revisionOfPdfSha256: state.artifacts.pdf?.sha256 || null,
    revisionSlides: slides,
  });
  state.currentStage = "visual_direction_approved";
  const production = state.artifacts.pdfProduction;
  if (production) {
    const uniqueSlides = [...new Set(slides)].filter((slide) => Number.isInteger(slide) && slide >= 1 && slide <= production.expectedPages);
    production.revisionScope = uniqueSlides.length ? uniqueSlides : "user-specified";
    if (uniqueSlides.length) production.pages = production.pages.filter((page) => !uniqueSlides.includes(page.slideNumber));
    production.currentBatch = null;
    production.currentSlides = [];
    production.currentConcurrency = 0;
  }
  state.artifacts.pdf = null;
  state.approvals.pdfPresentation = null;
  state.approvals.pdfApproval = null;
  state.artifacts.selectiveHandoff = null;
}

function verifyPdfArtifact(state) {
  const artifact = state.artifacts.pdf;
  if (!artifact) throw new Error("Validated PDF artifact is missing from workflow state");
  if (!fs.existsSync(artifact.pdfPath) || !fs.statSync(artifact.pdfPath).isFile()) {
    throw new Error(`Recorded PDF no longer exists: ${artifact.pdfPath}`);
  }
  const currentHash = sha256File(artifact.pdfPath);
  if (currentHash !== artifact.sha256) throw new Error("Recorded PDF hash no longer matches the current file");
  validateAssemblyRecord(artifact.pdfPath, artifact.assemblyRecordPath);
  return artifact;
}

function validateGate(state, gate) {
  if (gate === "source-readiness") {
    const registry = state.artifacts.sourceRegistry;
    const cacheArtifact = state.artifacts.sourceCache;
    if (!registry) throw new Error("Source readiness requires a locked source registry");
    if (!cacheArtifact) throw new Error("Source readiness requires hydrated source content");
    if (!fs.existsSync(cacheArtifact.path) || !fs.statSync(cacheArtifact.path).isFile()) {
      throw new Error(`Hydrated source cache does not exist: ${cacheArtifact.path}`);
    }
    const cache = JSON.parse(fs.readFileSync(cacheArtifact.path, "utf8"));
    const currentCacheSha256 = sha256File(cacheArtifact.path);
    const cacheMetadataChanged = currentCacheSha256 !== cacheArtifact.sha256;
    if (cacheMetadataChanged && !sameContentFingerprints(cacheArtifact.contentFingerprints, contentFingerprints(cache))) {
      throw new Error("Hydrated source cache content hash mismatch");
    }
    const fingerprints = sourceFingerprints(cache);
    if (!sameSourceRegistry(registry, fingerprints)) throw new Error("Hydrated source cache no longer matches the source registry");
    const readiness = sourceReadiness(cache);
    if (readiness.status !== "content_ready") throw new Error(`Source content is incomplete for: ${readiness.missingSourceIds.join(", ")}`);
    return { gate, contentReadiness: readiness.status, sourceCount: registry.sourceCount || fingerprints.length, cacheMetadataChanged };
  }
  if (gate === "pdf-production") {
    if (state.currentStage !== "visual_direction_approved") {
      throw new Error(`PDF production requires visual_direction_approved; current stage is ${state.currentStage}`);
    }
    if (!state.productionRoute) resolveProductionRoute(state, "visual_pdf_selective", "default", "No explicit production route; default Visual-First PDF route selected.");
    if (state.productionRoute !== "visual_pdf_selective") throw new Error(`PDF production is not allowed for route ${state.productionRoute}`);
    if (state.approvals.visualDirection?.mode === "user-specified-reference") {
      const reference = state.artifacts.visualReference;
      if (!reference || !fs.existsSync(reference.path) || !fs.statSync(reference.path).isFile()) {
        throw new Error("The approved user-specified visual reference is missing");
      }
      if (sha256File(reference.path) !== reference.sha256) {
        throw new Error("The approved user-specified visual reference hash has changed");
      }
    }
  } else if (gate === "native-production") {
    if (state.currentStage !== "visual_direction_approved") throw new Error(`Native production requires visual_direction_approved; current stage is ${state.currentStage}`);
    if (state.productionRoute !== "native_ppt") throw new Error("Native production requires an explicitly selected native_ppt route");
  } else if (gate === "native-completion" || gate === "native-presentation") {
    if (state.currentStage !== "native_generated") throw new Error(`${gate} requires native_generated; current stage is ${state.currentStage}`);
    const native = state.artifacts.nativeProduction;
    if (!native?.pptx?.path || !fs.existsSync(native.pptx.path) || sha256File(native.pptx.path) !== native.pptx.sha256) throw new Error("Recorded native PPTX is missing or changed");
  } else if (gate === "native-approval") {
    if (state.currentStage !== "native_presented") throw new Error(`Native approval requires native_presented; current stage is ${state.currentStage}`);
  } else if (gate === "pdf-resume") {
    if (state.currentStage !== "pdf_production") {
      throw new Error(`PDF resume requires pdf_production; current stage is ${state.currentStage}`);
    }
    const production = state.artifacts.pdfProduction;
    if (!production) throw new Error("PDF production manifest is missing");
    for (const page of production.pages) {
      if (!fs.existsSync(page.imagePath) || !fs.statSync(page.imagePath).isFile()) {
        throw new Error(`Recorded page image is missing for slide ${page.slideNumber}: ${page.imagePath}`);
      }
      if (sha256File(page.imagePath) !== page.sha256) {
        throw new Error(`Recorded page hash changed for slide ${page.slideNumber}`);
      }
    }
  } else if (gate === "pdf-completion" || gate === "pdf-presentation") {
    if (state.currentStage !== "pdf_generated") {
      throw new Error(`${gate} requires pdf_generated; current stage is ${state.currentStage}`);
    }
    verifyPdfArtifact(state);
  } else if(gate==="pdf-approval"){
    if(state.currentStage!=="pdf_presented")throw new Error(`PDF approval requires pdf_presented; current stage is ${state.currentStage}`);
    verifyPdfArtifact(state);
  } else if(gate==="selective-handoff"){
    if(state.currentStage!=="pdf_approved"&&state.currentStage!=="handoff_failed"){
      throw new Error(`Selective handoff requires pdf_approved or handoff_failed; current stage is ${state.currentStage}`);
    }
    verifyApprovedPdf(state);
  } else if(gate==="handoff-completion"){
    if(state.currentStage!=="handoff_complete")throw new Error(`Handoff completion requires handoff_complete; current stage is ${state.currentStage}`);
    verifyApprovedPdf(state);
  } else {
    throw new Error(`Unknown workflow gate: ${gate}`);
  }
  return {
    valid: true,
    gate,
    currentStage: state.currentStage,
    scope: state.scope,
    pdf: state.artifacts.pdf
      ? {
          path: state.artifacts.pdf.pdfPath,
          sha256: state.artifacts.pdf.sha256,
          pageCount: state.artifacts.pdf.pageCount,
        }
      : null,
    pdfProduction: state.artifacts.pdfProduction
      ? {
          expectedPages: state.artifacts.pdfProduction.expectedPages,
          completedPages: state.artifacts.pdfProduction.pages.length,
          remainingPages: state.artifacts.pdfProduction.expectedPages - state.artifacts.pdfProduction.pages.length,
        }
      : null,
    productionRoute: state.productionRoute,
    routeResolutionSource: state.routeResolutionSource,
    routeLocked: state.routeLocked,
    nativeProduction: state.artifacts.nativeProduction,
  };
}

module.exports = {
  SCHEMA,
  SCOPES,
  STAGES,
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
  verifyPageRepair,
  recordPdfQa,
  recordPdfGenerated,
  recordNativeGenerated,
  resolveUpstreamFix,
  resolveProductionRoute,
  recordSelectiveImport,
  recordWorkbenchOpened,
  recordTransition,
  startPdfProduction,
  startNativeProduction,
  startSelectiveHandoff,
  startSelectiveImport,
  validateGate,
  validateState,
  verifyPdfArtifact,
  verifyApprovedPdf,
  writeState,
};
