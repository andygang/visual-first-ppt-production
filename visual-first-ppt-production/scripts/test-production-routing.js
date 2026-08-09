#!/usr/bin/env node

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  approveStage, createState, resolveProductionRoute, startNativeProduction, validateGate,
} = require("./lib/workflow-state");

function approvedState() {
  const state = createState({ scope: "presentation-production", project: "routing-test" });
  approveStage(state, "type_approved", "用户明确批准演示类型");
  approveStage(state, "narrative_approved", "用户明确批准叙事逻辑");
  approveStage(state, "storyboard_approved", "用户明确批准内容故事板");
  approveStage(state, "visual_direction_approved", "用户明确批准视觉方向");
  return state;
}

const defaultState = approvedState();
assert.strictEqual(defaultState.productionRoute, null);
assert.strictEqual(validateGate(defaultState, "pdf-production").valid, true);
assert.strictEqual(defaultState.productionRoute, "visual_pdf_selective");
assert.strictEqual(defaultState.routeResolutionSource, "default");

const nativeState = approvedState();
resolveProductionRoute(nativeState, "native_ppt", "explicit-user", "用户明确要求原生可编辑PPT");
assert.throws(() => validateGate(nativeState, "pdf-production"), /not allowed/);
assert.strictEqual(validateGate(nativeState, "native-production").valid, true);
const fixture = path.join(process.cwd(), "work", "routing-storyboard.md");
const visualJson = path.join(process.cwd(), "work", "routing-visual-system.json");
const visualMarkdown = path.join(process.cwd(), "work", "routing-visual-system.md");
fs.mkdirSync(path.dirname(fixture), { recursive: true });
fs.writeFileSync(fixture, "# approved storyboard\n", "utf8");
fs.writeFileSync(visualJson, JSON.stringify({ schemaVersion: "visual-first-ppt-visual-system/v1" }), "utf8");
fs.writeFileSync(visualMarkdown, "# visual system\n", "utf8");
startNativeProduction(nativeState, fixture, visualJson, "原生生产开始", visualMarkdown);
assert.strictEqual(nativeState.currentStage, "native_production");
assert.strictEqual(nativeState.routeLocked, true);
assert.throws(() => resolveProductionRoute(nativeState, "visual_pdf_selective", "explicit-user", "改路线"), /after visual_direction_approved|locked/);

process.stdout.write(JSON.stringify({ passed: true, defaultRoute: defaultState.productionRoute, explicitRoute: nativeState.productionRoute, routeLocked: nativeState.routeLocked }) + "\n");
