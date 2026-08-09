"use strict";

const fs = require("fs");

const MAX_CHILD_AGENTS = 3;
const MAX_IMAGEGEN_IN_FLIGHT = 2;
const GENERATION_LINES = ["imagegen_a", "imagegen_b"];
const CHECKER_LINE = "checker";
const CHECKER_BATCH_LIMIT = 4;
const EXECUTION_PROFILES = new Set(["standard", "terra-stable"]);
const INSTABILITY_TYPES = new Set([
  "queue",
  "reconnect",
  "disconnect",
  "rate-limit",
  "timeout",
  "failure",
  "latency",
  "material-latency",
  "generation-failure",
  "generation-timeout",
  "generation-disconnect",
  "probe-failure",
  "text-error",
  "visual-drift",
]);

function latestInspectionForPage(production, page) {
  return [...(production.pageInspections || [])]
    .reverse()
    .find((item) => item.slideNumber === page.slideNumber && item.pageSha256 === page.sha256) || null;
}

function average(values, fallback) {
  const usable = values.filter((value) => Number.isFinite(value) && value > 0 && value < 30 * 60 * 1000);
  return usable.length ? usable.reduce((sum, value) => sum + value, 0) / usable.length : fallback;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function normalLatency(production) {
  const recent = [...(production.pages || [])]
    .filter((page) => Number.isFinite(page.durationMs) && page.durationMs > 0)
    .sort((left, right) => Date.parse(left.completedAt || 0) - Date.parse(right.completedAt || 0))
    .slice(-5)
    .map((page) => page.durationMs);
  const recentMedianMs = median(recent);
  return {
    recentMedianMs,
    materialGrowthMs: recentMedianMs ? recentMedianMs * 2 : null,
    normalThresholdMs: Math.max(6 * 60 * 1000, recentMedianMs ? recentMedianMs * 2 : 0),
    timeoutMs: 10 * 60 * 1000,
  };
}

function executionProfile(production, requested = null) {
  if (requested && production.executionProfile && requested !== production.executionProfile) {
    throw new Error(
      `Execution profile is locked to ${production.executionProfile}; requested ${requested}`,
    );
  }
  const profile = production.executionProfile || requested || "standard";
  if (!EXECUTION_PROFILES.has(profile)) {
    throw new Error(`Unsupported execution profile: ${profile}`);
  }
  production.executionProfile = profile;
  return profile;
}

function profilePolicy(production, options = {}) {
  const profile = executionProfile(production, options.executionProfile);
  if (profile === "terra-stable") {
    return {
      executionProfile: profile,
      childAgentLimit: 2,
      imageGenInFlightLimit: 1,
      generationLines: ["imagegen_a"],
      checkerEnabled: true,
      checkerBatchLimit: 1,
      allowsDualGeneration: false,
    };
  }
  return {
    executionProfile: profile,
    childAgentLimit: MAX_CHILD_AGENTS,
    imageGenInFlightLimit: MAX_IMAGEGEN_IN_FLIGHT,
    generationLines: GENERATION_LINES,
    checkerEnabled: true,
    checkerBatchLimit: CHECKER_BATCH_LIMIT,
    allowsDualGeneration: true,
  };
}

function ensureRecoveryState(production) {
  const policy = profilePolicy(production);
  production.scheduler ||= {
    mode: policy.allowsDualGeneration ? "dual-generation" : "stable-single",
    stableCompletions: 0,
    failedLine: null,
    failedSlide: null,
    recoveryProbePending: false,
    recoveryProbeLine: null,
    extendedBackoffRemainingStable: 0,
    consecutiveFailures: { imagegen_a: 0, imagegen_b: 0 },
    lastEvent: null,
    latestAssignments: null,
  };
  const scheduler = production.scheduler;
  scheduler.mode ||= policy.allowsDualGeneration ? "dual-generation" : "stable-single";
  scheduler.stableCompletions ??= 0;
  scheduler.failedLine ??= null;
  scheduler.failedSlide ??= null;
  scheduler.recoveryProbePending ??= false;
  scheduler.recoveryProbeLine ??= null;
  scheduler.extendedBackoffRemainingStable ??= 0;
  scheduler.consecutiveFailures ||= { imagegen_a: 0, imagegen_b: 0 };
  for (const line of GENERATION_LINES) scheduler.consecutiveFailures[line] ??= 0;
  if (!policy.allowsDualGeneration && scheduler.mode !== "degraded-single") {
    scheduler.mode = "stable-single";
    scheduler.recoveryProbePending = false;
    scheduler.recoveryProbeLine = null;
  }
  return scheduler;
}

function recordInstability(production, event) {
  const scheduler = ensureRecoveryState(production);
  if (!GENERATION_LINES.includes(event.agent)) {
    scheduler.lastEvent = { type: event.type, agent: event.agent || null, at: new Date().toISOString() };
    return;
  }
  const line = event.agent;
  const probeFailure = scheduler.recoveryProbePending && scheduler.recoveryProbeLine === line;
  scheduler.consecutiveFailures[line] = (scheduler.consecutiveFailures[line] || 0) + 1;
  scheduler.failedLine = line;
  scheduler.failedSlide = Number.isInteger(event.slideNumber) ? event.slideNumber : null;
  scheduler.mode = "degraded-single";
  scheduler.stableCompletions = 0;
  scheduler.recoveryProbePending = false;
  scheduler.recoveryProbeLine = null;
  if (probeFailure || scheduler.consecutiveFailures[line] >= 2) {
    scheduler.extendedBackoffRemainingStable = 2;
  }
  scheduler.lastEvent = { type: event.type, agent: line, at: new Date().toISOString() };
}

function recordStableCompletion(production, completion = {}) {
  const policy = profilePolicy(production);
  const scheduler = ensureRecoveryState(production);
  const latency = normalLatency(production);
  if (Number.isFinite(completion.durationMs) && completion.durationMs > latency.normalThresholdMs) {
    recordInstability(production, {
      type: "material-latency",
      agent: completion.agent,
      slideNumber: null,
    });
    return { stable: false, reason: "material-latency", latency };
  }
  if (GENERATION_LINES.includes(completion.agent)) {
    scheduler.consecutiveFailures[completion.agent] = 0;
  }
  if (completion.agent === scheduler.failedLine && completion.attempt === "retry") {
    scheduler.failedSlide = null;
  }
  if (!policy.allowsDualGeneration) {
    scheduler.mode = "stable-single";
    scheduler.stableCompletions = 0;
    scheduler.extendedBackoffRemainingStable = 0;
    scheduler.recoveryProbePending = false;
    scheduler.recoveryProbeLine = null;
    scheduler.failedLine = null;
    scheduler.failedSlide = null;
    scheduler.lastEvent = {
      type: completion.attempt === "retry" ? "retry-page-recorded" : "page-integrity-recorded",
      agent: completion.agent || null,
      at: new Date().toISOString(),
    };
    return { stable: true, latency };
  }
  if (scheduler.mode === "degraded-single") {
    scheduler.stableCompletions += 1;
    if (scheduler.extendedBackoffRemainingStable > 0) {
      scheduler.extendedBackoffRemainingStable -= 1;
    }
    if (scheduler.stableCompletions >= 2 && scheduler.extendedBackoffRemainingStable === 0) {
      scheduler.mode = "dual-generation";
      scheduler.recoveryProbePending = true;
      scheduler.recoveryProbeLine = scheduler.failedLine || "imagegen_b";
    }
  } else if (scheduler.recoveryProbePending && completion.agent === scheduler.recoveryProbeLine) {
    scheduler.recoveryProbePending = false;
    scheduler.recoveryProbeLine = null;
    scheduler.failedLine = null;
    scheduler.failedSlide = null;
    scheduler.stableCompletions = 0;
  }
  scheduler.lastEvent = {
    type: completion.attempt === "retry" ? "retry-page-recorded" : "page-integrity-recorded",
    agent: completion.agent || null,
    at: new Date().toISOString(),
  };
  return { stable: true, latency };
}

function applySchedulerEvent(production, event) {
  const scheduler = ensureRecoveryState(production);
  if (INSTABILITY_TYPES.has(event.type)) {
    recordInstability(production, event);
  } else {
    scheduler.lastEvent = {
      type: event.type,
      agent: event.agent || null,
      at: new Date().toISOString(),
    };
  }
  return scheduler;
}

function loadPackets(production, packets = null) {
  if (packets) return packets;
  if (!production.packetsPath || !fs.existsSync(production.packetsPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(production.packetsPath, "utf8"));
  } catch {
    return null;
  }
}

function scheduleProduction(production, suppliedPackets = null, options = {}) {
  const packets = loadPackets(production, suppliedPackets);
  const policy = profilePolicy(production, options);
  const agentCount = Math.min(
    policy.childAgentLimit,
    Math.max(1, options.agentCount || policy.childAgentLimit),
  );
  const scheduler = ensureRecoveryState(production);
  const inFlight = new Set(production.currentSlides || []);
  const pageBySlide = new Map((production.pages || []).map((page) => [page.slideNumber, page]));
  const packetBySlide = new Map((packets?.packets || []).map((packet) => [packet.slideNumber, packet]));
  const plannedSlides = [
    ...(packets?.generationPlan?.anchorBatches || []).flat(),
    ...(packets?.generationPlan?.remainingQueue || []).map((item) => item.slideNumber),
  ];
  const orderedPackets = plannedSlides.length
    ? plannedSlides.map((slideNumber) => packetBySlide.get(slideNumber)).filter(Boolean)
    : (packets?.packets || []);
  const firstPassQueue = orderedPackets
    .filter((packet) => !pageBySlide.has(packet.slideNumber) && !inFlight.has(packet.slideNumber));
  const inspectionQueue = (production.pages || [])
    .filter((page) => !inFlight.has(page.slideNumber) && !latestInspectionForPage(production, page))
    .map((page) => page.slideNumber);
  const pendingLocalEdits = (production.localEditQueue || [])
    .filter((item) => item.status === "queued" && !inFlight.has(item.slideNumber));
  const pendingRepairVerification = (production.localEditQueue || [])
    .filter((item) => item.status === "awaiting-verification");
  const pendingRegeneration = (production.regenerationQueue || [])
    .filter((item) => item.status === "queued" && !inFlight.has(item.slideNumber));
  const pendingUpstreamFix = (production.upstreamFixQueue || [])
    .filter((item) => item.status === "queued");

  const generationQueue = firstPassQueue.length
    ? firstPassQueue.map((packet) => ({ slideNumber: packet.slideNumber, kind: "first-pass" }))
    : [
        ...pendingLocalEdits.map((item) => ({
          slideNumber: item.slideNumber,
          kind: "local-edit",
          repairId: item.repairId,
          sourceImagePath: item.sourceImagePath,
          queuedAt: item.queuedAt,
        })),
        ...pendingRegeneration.map((item) => ({
          slideNumber: item.slideNumber,
          kind: "full-regeneration",
          queuedAt: item.queuedAt,
        })),
      ];
  const generationBySlide = new Map(generationQueue.map((item) => [item.slideNumber, item]));
  const assignments = [];
  const assignedSlides = new Set();
  const usableGenerationLines = policy.generationLines.slice(
    0,
    Math.min(policy.imageGenInFlightLimit, agentCount),
  );

  function assign(line, item, assignmentKind = item?.kind || null) {
    if (!line || !item || assignedSlides.has(item.slideNumber)) return;
    assignments.push({
      agent: line,
      role: "imagegen",
      slideNumber: item.slideNumber,
      queueKind: item.kind,
      assignmentKind,
      repairId: item.repairId || null,
      sourceImagePath: item.sourceImagePath || null,
    });
    assignedSlides.add(item.slideNumber);
  }

  if (scheduler.mode === "degraded-single") {
    const failedItem = scheduler.failedSlide ? generationBySlide.get(scheduler.failedSlide) : null;
    if (failedItem && usableGenerationLines.includes(scheduler.failedLine)) {
      assign(scheduler.failedLine, failedItem, "isolated-retry");
    } else {
      const activeLine = usableGenerationLines.find((line) => line !== scheduler.failedLine) || usableGenerationLines[0];
      assign(activeLine, generationQueue[0], "normal-queue");
    }
  } else if (policy.allowsDualGeneration && scheduler.recoveryProbePending && scheduler.recoveryProbeLine) {
    const probePacket = firstPassQueue.find((packet) => ["low", "medium"].includes(packet.complexity?.level || "medium"));
    const probeItem = probePacket ? generationBySlide.get(probePacket.slideNumber) : null;
    if (probeItem && usableGenerationLines.includes(scheduler.recoveryProbeLine)) {
      assign(scheduler.recoveryProbeLine, probeItem, "recovery-probe");
    }
    const normalLine = usableGenerationLines.find((line) => line !== scheduler.recoveryProbeLine);
    const normalItem = generationQueue.find((item) => !assignedSlides.has(item.slideNumber));
    assign(normalLine, normalItem, "normal-queue");
  } else {
    const firstItem = generationQueue[0];
    const firstPacket = firstItem ? packetBySlide.get(firstItem.slideNumber) : null;
    assign(usableGenerationLines[0], firstItem, firstPacket?.complexity?.level === "high" ? "high-complexity" : "normal-queue");
    const secondItem = generationQueue
      .slice(1)
      .find((item) => packetBySlide.get(item.slideNumber)?.complexity?.level !== "high");
    assign(usableGenerationLines[1], secondItem, "normal-queue");
  }

  if (policy.checkerEnabled && agentCount >= 2) {
    const verification = pendingRepairVerification[0] || null;
    const inspectionBatch = verification ? [] : inspectionQueue.slice(0, policy.checkerBatchLimit);
    assignments.push({
      agent: CHECKER_LINE,
      role: verification ? "verify-repair" : inspectionQueue.length ? "inspect" : "checker-wait",
      slideNumber: verification?.slideNumber || inspectionQueue[0] || null,
      slideNumbers: verification ? [verification.slideNumber] : inspectionBatch,
      queueKind: verification ? "repair-comparison" : inspectionQueue.length ? "completed-page" : null,
      assignmentKind: verification ? "original-versus-edit" : inspectionBatch.length ? "rolling-batch-check" : "independent-check",
      repairId: verification?.repairId || null,
      sourceImagePath: verification?.sourceImagePath || null,
      editedSha256: verification?.editedSha256 || null,
    });
  }

  const estimatedGenerationMs = average((production.pages || []).map((page) => page.durationMs), 180000);
  const estimatedInspectionMs = average((production.pageInspections || []).map((item) => item.durationMs), 30000);
  const complexityWeight = (slideNumber) => {
    const level = packetBySlide.get(slideNumber)?.complexity?.level;
    return level === "high" ? 1.8 : level === "medium" ? 1.25 : 0.8;
  };
  const generationUnits = generationQueue.reduce((sum, item) => sum + complexityWeight(item.slideNumber), 0);
  const inspectionUnits = inspectionQueue.length + generationQueue.length;
  const evaluatedPlans = [1, 2]
    .filter((count) => count <= Math.min(policy.imageGenInFlightLimit, usableGenerationLines.length))
    .map((imageGenAgents) => ({
      imageGenAgents,
      inspectionAgents: policy.checkerEnabled ? 1 : Math.max(0, agentCount - imageGenAgents),
      estimatedMakespanMs: Math.max(
        (generationUnits * estimatedGenerationMs) / imageGenAgents,
        inspectionUnits * estimatedInspectionMs,
      ),
    }));

  const unresolvedUserReview = (production.pageInspections || [])
    .filter((item) => item.status === "user-review")
    .filter((item) => pageBySlide.get(item.slideNumber)?.sha256 === item.pageSha256)
    .map((item) => item.slideNumber);
  const latency = normalLatency(production);
  const result = {
    policy: {
      executionProfile: policy.executionProfile,
      childAgentLimit: policy.childAgentLimit,
      imageGenInFlightLimit: policy.imageGenInFlightLimit,
      generationLines: policy.generationLines,
      checkerLine: CHECKER_LINE,
      checkerBatchLimit: policy.checkerBatchLimit,
      checkerPolicy: policy.checkerBatchLimit === 1
        ? "persistent-non-generation-owner-with-one-sha-bound-page-result-per-turn"
        : "persistent-non-generation-owner-with-up-to-four-sha-bound-page-results-per-turn",
      defectQueuePolicy: "fifo-after-first-pass",
      localRepairPolicy: "one-imagegen-edit-attempt-then-verify-or-fallback",
      assemblyVisualQa: false,
      schedulerMode: scheduler.mode,
      stableCompletions: scheduler.stableCompletions,
      recoveryProbePending: scheduler.recoveryProbePending,
      extendedBackoffRemainingStable: scheduler.extendedBackoffRemainingStable,
      backoffActive: scheduler.mode === "degraded-single",
      normalLatency: latency,
      estimatedGenerationMs,
      estimatedInspectionMs,
      evaluatedPlans,
    },
    queues: {
      firstPass: firstPassQueue.map((packet) => packet.slideNumber),
      inspection: inspectionQueue,
      localEdit: pendingLocalEdits.map((item) => item.slideNumber),
      repairVerification: pendingRepairVerification.map((item) => item.slideNumber),
      fullRegeneration: pendingRegeneration.map((item) => item.slideNumber),
      regeneration: pendingRegeneration.map((item) => item.slideNumber),
      upstreamFix: pendingUpstreamFix.map((item) => item.fixId),
      userReview: unresolvedUserReview,
    },
    assignments,
    assemblyReady: firstPassQueue.length === 0
      && inspectionQueue.length === 0
      && pendingLocalEdits.length === 0
      && pendingRepairVerification.length === 0
      && pendingRegeneration.length === 0
      && pendingUpstreamFix.length === 0
      && (production.pages || []).length === production.expectedPages,
  };
  scheduler.latestAssignments = {
    at: new Date().toISOString(),
    mode: scheduler.mode,
    assignments: result.assignments,
  };
  return result;
}

module.exports = {
  CHECKER_LINE,
  CHECKER_BATCH_LIMIT,
  GENERATION_LINES,
  INSTABILITY_TYPES,
  MAX_CHILD_AGENTS,
  MAX_IMAGEGEN_IN_FLIGHT,
  applySchedulerEvent,
  ensureRecoveryState,
  latestInspectionForPage,
  loadPackets,
  normalLatency,
  profilePolicy,
  recordStableCompletion,
  scheduleProduction,
};
