#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const { readState } = require("./lib/workflow-state");
const { scheduleProduction } = require("./lib/production-scheduler");

function parseArgs(argv) {
  const options = { agents: 3 };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--state") options.state = argv[++index];
    else if (value === "--packets") options.packets = argv[++index];
    else if (value === "--agents") options.agents = Number(argv[++index]);
    else if (value === "--execution-profile") options.executionProfile = argv[++index];
    else if (value === "--output") options.output = argv[++index];
    else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.state || !options.packets) throw new Error("--state and --packets are required");
  return options;
}

try {
  const options = parseArgs(process.argv.slice(2));
  const loaded = readState(path.resolve(options.state));
  const production = loaded.state.artifacts.pdfProduction;
  if (!production) throw new Error("PDF production manifest is missing");
  const packets = JSON.parse(fs.readFileSync(path.resolve(options.packets), "utf8"));
  const result = {
    script: path.basename(__filename),
    state: loaded.path,
    ...scheduleProduction(production, packets, {
      agentCount: options.agents,
      executionProfile: options.executionProfile,
    }),
  };
  if (options.output) {
    const output = path.resolve(options.output);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
