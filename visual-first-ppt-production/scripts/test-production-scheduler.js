#!/usr/bin/env node

"use strict";

const assert = require("assert");
const {
  applySchedulerEvent,
  ensureRecoveryState,
  normalLatency,
  recordStableCompletion,
  scheduleProduction,
} = require("./lib/production-scheduler");

function makePackets(count, level = "medium") {
  return {
    packets: Array.from({ length: count }, (_, index) => ({
      slideNumber: index + 1,
      pageSystem: "standard",
      complexity: { level },
    })),
  };
}

function testV32Queues() {
  const packets = makePackets(6);
  const production = {
    expectedPages: 6,
    pages: [],
    pageInspections: [],
    regenerationQueue: [],
    currentSlides: [],
    events: [],
  };

  let result = scheduleProduction(production, packets);
  assert.deepStrictEqual(result.assignments.filter((item) => item.role === "imagegen").map((item) => item.slideNumber), [1, 2]);
  assert.strictEqual(result.assignments.find((item) => item.agent === "checker").role, "checker-wait");

  production.pages.push(
    { slideNumber: 1, sha256: "sha-1a" },
    { slideNumber: 2, sha256: "sha-2a" },
  );
  result = scheduleProduction(production, packets);
  assert.deepStrictEqual(result.assignments.filter((item) => item.role === "imagegen").map((item) => item.slideNumber), [3, 4]);
  assert.strictEqual(result.assignments.find((item) => item.agent === "checker").slideNumber, 1);
  assert.deepStrictEqual(result.assignments.find((item) => item.agent === "checker").slideNumbers, [1, 2]);
  assert.strictEqual(result.assignments.find((item) => item.agent === "checker").assignmentKind, "rolling-batch-check");

  production.pageInspections.push(
    { slideNumber: 1, pageSha256: "sha-1a", status: "regenerate" },
    { slideNumber: 2, pageSha256: "sha-2a", status: "pass" },
  );
  production.regenerationQueue.push({ sequence: 1, slideNumber: 1, status: "queued", queuedAt: "t1" });
  result = scheduleProduction(production, packets);
  assert.deepStrictEqual(result.queues.firstPass, [3, 4, 5, 6]);
  assert.deepStrictEqual(result.queues.regeneration, [1]);
  assert.deepStrictEqual(result.assignments.filter((item) => item.role === "imagegen").map((item) => item.slideNumber), [3, 4]);

  for (let slide = 3; slide <= 6; slide += 1) {
    production.pages.push({ slideNumber: slide, sha256: `sha-${slide}a` });
    production.pageInspections.push({ slideNumber: slide, pageSha256: `sha-${slide}a`, status: "pass" });
  }
  result = scheduleProduction(production, packets);
  assert.deepStrictEqual(result.queues.firstPass, []);
  assert.deepStrictEqual(result.assignments.filter((item) => item.role === "imagegen").map((item) => item.slideNumber), [1]);
  assert.strictEqual(result.assignments.find((item) => item.role === "imagegen").queueKind, "full-regeneration");

  production.pages[0] = { slideNumber: 1, sha256: "sha-1b" };
  production.regenerationQueue[0].status = "completed";
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.assignments.find((item) => item.agent === "checker").slideNumber, 1);
  assert.strictEqual(result.assemblyReady, false);

  production.pageInspections.push({ slideNumber: 1, pageSha256: "sha-1b", status: "user-review" });
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.assemblyReady, true);
  assert.deepStrictEqual(result.queues.userReview, [1]);
  assert.strictEqual(result.policy.assemblyVisualQa, false);
  return result;
}

function testRecoveryStateMachine() {
  const packets = makePackets(8);
  const production = {
    expectedPages: 8,
    pages: [],
    pageInspections: [],
    regenerationQueue: [],
    currentSlides: [],
    events: [],
  };
  ensureRecoveryState(production);
  let result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.schedulerMode, "dual-generation");
  assert.strictEqual(result.assignments.filter((item) => item.role === "imagegen").length, 2);

  applySchedulerEvent(production, { type: "timeout", agent: "imagegen_b", slideNumber: 2 });
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.schedulerMode, "degraded-single");
  assert.strictEqual(result.assignments.filter((item) => item.role === "imagegen").length, 1);
  assert.strictEqual(result.assignments.find((item) => item.role === "imagegen").agent, "imagegen_b");
  assert.strictEqual(result.assignments.find((item) => item.role === "imagegen").assignmentKind, "isolated-retry");

  production.pages.push({ slideNumber: 2, sha256: "sha-2", durationMs: 60000, completedAt: "2026-07-30T00:01:00Z" });
  recordStableCompletion(production, { agent: "imagegen_b", attempt: "retry", durationMs: 60000 });
  assert.strictEqual(production.scheduler.stableCompletions, 1);
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.schedulerMode, "degraded-single");
  assert.strictEqual(result.assignments.find((item) => item.role === "imagegen").agent, "imagegen_a");

  production.pages.push({ slideNumber: 1, sha256: "sha-1", durationMs: 60000, completedAt: "2026-07-30T00:02:00Z" });
  recordStableCompletion(production, { agent: "imagegen_a", attempt: "initial", durationMs: 60000 });
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.schedulerMode, "dual-generation");
  assert.strictEqual(result.policy.stableCompletions, 2);
  const probe = result.assignments.find((item) => item.assignmentKind === "recovery-probe");
  assert.strictEqual(probe.agent, "imagegen_b");
  assert.strictEqual(probe.slideNumber, 3);
  assert.strictEqual(result.assignments.filter((item) => item.role === "imagegen").length, 2);

  applySchedulerEvent(production, { type: "probe-failure", agent: "imagegen_b", slideNumber: 3 });
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.schedulerMode, "degraded-single");
  assert.strictEqual(result.policy.extendedBackoffRemainingStable, 2);
  assert.strictEqual(result.policy.stableCompletions, 0);

  recordStableCompletion(production, { agent: "imagegen_a", attempt: "initial", durationMs: 60000 });
  recordStableCompletion(production, { agent: "imagegen_a", attempt: "initial", durationMs: 60000 });
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.schedulerMode, "dual-generation");
  assert.strictEqual(result.policy.recoveryProbePending, true);

  const stableBeforeChecker = production.scheduler.stableCompletions;
  applySchedulerEvent(production, { type: "inspection-complete", agent: "checker", slideNumber: 1 });
  assert.strictEqual(production.scheduler.stableCompletions, stableBeforeChecker);

  const latency = normalLatency({
    pages: Array.from({ length: 5 }, (_, index) => ({
      slideNumber: index + 1,
      durationMs: 60000,
      completedAt: `2026-07-30T00:0${index + 1}:00Z`,
    })),
  });
  assert.strictEqual(latency.recentMedianMs, 60000);
  assert.strictEqual(latency.materialGrowthMs, 120000);
  assert.strictEqual(latency.normalThresholdMs, 360000);
  assert.strictEqual(latency.timeoutMs, 600000);
  return { probeSlide: probe.slideNumber, latency };
}

function testTerraStableProfile() {
  const packets = makePackets(6);
  const production = {
    executionProfile: "terra-stable",
    expectedPages: 6,
    pages: [],
    pageInspections: [],
    regenerationQueue: [],
    currentSlides: [],
    events: [],
  };
  ensureRecoveryState(production);
  let result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.executionProfile, "terra-stable");
  assert.strictEqual(result.policy.schedulerMode, "stable-single");
  assert.strictEqual(result.policy.childAgentLimit, 2);
  assert.strictEqual(result.policy.imageGenInFlightLimit, 1);
  assert.strictEqual(result.policy.checkerBatchLimit, 1);
  assert.deepStrictEqual(result.policy.generationLines, ["imagegen_a"]);
  assert.deepStrictEqual(result.assignments.filter((item) => item.role === "imagegen").map((item) => item.agent), ["imagegen_a"]);
  assert.strictEqual(result.assignments.find((item) => item.agent === "checker").role, "checker-wait");

  applySchedulerEvent(production, { type: "timeout", agent: "imagegen_a", slideNumber: 1 });
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.schedulerMode, "degraded-single");
  assert.strictEqual(result.assignments.find((item) => item.role === "imagegen").agent, "imagegen_a");
  assert.strictEqual(result.assignments.find((item) => item.role === "imagegen").assignmentKind, "isolated-retry");

  production.pages.push({ slideNumber: 1, sha256: "sha-1", durationMs: 60000, completedAt: "2026-07-30T00:01:00Z" });
  recordStableCompletion(production, { agent: "imagegen_a", attempt: "retry", durationMs: 60000 });
  result = scheduleProduction(production, packets);
  assert.strictEqual(result.policy.schedulerMode, "stable-single");
  assert.strictEqual(result.policy.recoveryProbePending, false);
  assert.deepStrictEqual(result.assignments.filter((item) => item.role === "imagegen").map((item) => item.agent), ["imagegen_a"]);
  assert.strictEqual(result.assignments.some((item) => item.agent === "imagegen_b"), false);

  production.pageInspections.push({ slideNumber: 1, pageSha256: "sha-1", status: "pass" });
  production.pages.push({ slideNumber: 2, sha256: "sha-2" }, { slideNumber: 3, sha256: "sha-3" });
  result = scheduleProduction(production, packets);
  assert.deepStrictEqual(result.assignments.find((item) => item.agent === "checker").slideNumbers, [2]);
  return result;
}

const preserved = testV32Queues();
const recovery = testRecoveryStateMachine();
const terraStable = testTerraStableProfile();
process.stdout.write(`${JSON.stringify({
  passed: true,
  childAgentLimit: preserved.policy.childAgentLimit,
  imageGenInFlightLimit: preserved.policy.imageGenInFlightLimit,
  checkerBatchLimit: preserved.policy.checkerBatchLimit,
  defectQueuePolicy: preserved.policy.defectQueuePolicy,
  assemblyVisualQa: preserved.policy.assemblyVisualQa,
  schedulerModes: ["dual-generation", "degraded-single"],
  stableCompletionsToRecover: 2,
  recoveryProbeSlide: recovery.probeSlide,
  normalLatencyFloorMs: recovery.latency.normalThresholdMs,
  timeoutMs: recovery.latency.timeoutMs,
  terraStableImageGenInFlightLimit: terraStable.policy.imageGenInFlightLimit,
  terraStableCheckerBatchLimit: terraStable.policy.checkerBatchLimit,
})}\n`);
