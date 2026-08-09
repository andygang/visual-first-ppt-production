#!/usr/bin/env node

"use strict";

const path = require("path");
const { readState, validateGate } = require("./lib/workflow-state");

function usage() {
  process.stderr.write([
    "Usage:",
    "  node validate-workflow-gate.js --state <state.json> --gate <source-readiness|pdf-production|pdf-resume|pdf-completion|pdf-presentation|pdf-approval|selective-handoff|handoff-completion|native-production|native-completion|native-presentation|native-approval>",
    "",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--state") options.statePath = argv[++index];
    else if (value === "--gate") options.gate = argv[++index];
    else if (value === "--help" || value === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.statePath || !options.gate) {
    usage();
    throw new Error("--state and --gate are required");
  }
  return options;
}

try {
  const options = parseArgs(process.argv.slice(2));
  const loaded = readState(path.resolve(options.statePath));
  const result = validateGate(loaded.state, options.gate);
  process.stdout.write(`${JSON.stringify({ state: loaded.path, ...result })}\n`);
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
