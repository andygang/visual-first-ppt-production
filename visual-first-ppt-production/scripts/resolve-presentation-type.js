#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");

const TYPE_RULES = [
  {
    type: "管理汇报型",
    internalType: "Management review",
    patterns: [
      /管理汇报型|管理汇报|产品汇报型?|项目汇报型?|工作汇报型?|经营汇报型?|业务汇报型?|方案汇报型?|技术汇报型?|专题汇报型?/i,
      /管理层汇报|领导汇报|向领导汇报|用于汇报|用来汇报|作汇报|做汇报|决策汇报|评审汇报|复盘汇报/i,
    ],
  },
  {
    type: "营销提案型",
    internalType: "Persuasive",
    patterns: [
      /营销提案型?|销售提案型?|商务提案型?|客户提案型?|投标提案|融资提案|营销型PPT|销售型PPT/i,
      /用于营销|用于销售|促成购买|销售转化|招商推介|品牌推广/i,
    ],
  },
  {
    type: "阅读型",
    internalType: "Reading-led",
    patterns: [
      /阅读型|独立阅读|自主阅读|会后阅读|阅读材料|文档型PPT|说明书型|手册型|白皮书型/i,
    ],
  },
  {
    type: "演讲型",
    internalType: "Speaker-led",
    patterns: [
      /演讲型|现场演讲|主题演讲|大会演讲|演讲稿型|讲演型|路演演讲/i,
    ],
  },
];

const UNCERTAINTY_PATTERNS = [
  /不知道.{0,12}(适合|选择|类型|哪种)/i,
  /不确定.{0,12}(适合|选择|类型|哪种)/i,
  /帮我(判断|选择|推荐).{0,12}(类型|哪种)/i,
  /适合什么(类型|形式)?/i,
  /你来(判断|选择|推荐|决定)/i,
  /没有.{0,6}(偏好|倾向|要求)/i,
];

function usage() {
  process.stderr.write([
    "Usage:",
    "  node resolve-presentation-type.js --request <user-request> [--output <resolution.json>]",
    "  node resolve-presentation-type.js --request-file <utf8-text-file> [--output <resolution.json>]",
    "",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--request") options.request = argv[++index];
    else if (value === "--request-file") options.requestFile = argv[++index];
    else if (value === "--output") options.output = argv[++index];
    else if (value === "--help" || value === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (Boolean(options.request) === Boolean(options.requestFile)) {
    throw new Error("Provide exactly one of --request or --request-file");
  }
  return options;
}

function resolveRequest(options) {
  if (options.request) return options.request.trim();
  const resolved = path.resolve(options.requestFile);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`Request file does not exist: ${resolved}`);
  }
  const text = fs.readFileSync(resolved, "utf8");
  if (text.includes("\ufffd")) throw new Error("Request file contains replacement characters");
  return text.trim();
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const request = resolveRequest(options);
  if (!request) throw new Error("User request is empty");

  const matches = [];
  for (const rule of TYPE_RULES) {
    for (const pattern of rule.patterns) {
      const match = pattern.exec(request);
      if (match) {
        matches.push({
          type: rule.type,
          internalType: rule.internalType,
          trigger: match[0],
          index: match.index,
        });
        break;
      }
    }
  }

  const explicitLabels = [...request.matchAll(/管理汇报型|营销提案型|阅读型|演讲型/g)].map((match) => match[0]);
  const uniqueExplicitLabels = [...new Set(explicitLabels)];
  const typeAlternation = "(管理汇报型|营销提案型|阅读型|演讲型)";
  const primaryDirective =
    new RegExp(`(?:主类型(?:为|是|采用)?|主要采用|以)\\s*${typeAlternation}(?:\\s*为主)?`, "i").exec(request)
    || new RegExp(`${typeAlternation}\\s*为主`, "i").exec(request);
  const directedPrimary = primaryDirective?.[1] || null;
  const uncertaintyRequested = UNCERTAINTY_PATTERNS.some((pattern) => pattern.test(request));

  let result;
  if (directedPrimary) {
    const rule = TYPE_RULES.find((item) => item.type === directedPrimary);
    result = {
      mode: "explicit-user-direction",
      explicit: true,
      selectedType: rule.type,
      internalType: rule.internalType,
      triggers: [primaryDirective[0]],
      autonomousRecommendationAllowed: false,
      requiresClarification: false,
    };
  } else if (uniqueExplicitLabels.length > 1) {
    result = {
      mode: "explicit-conflict",
      explicit: true,
      selectedType: null,
      internalType: null,
      triggers: uniqueExplicitLabels,
      autonomousRecommendationAllowed: false,
      requiresClarification: true,
    };
  } else if (matches.length > 0) {
    const selected = matches[0];
    result = {
      mode: "explicit-user-direction",
      explicit: true,
      selectedType: selected.type,
      internalType: selected.internalType,
      triggers: matches.map((match) => match.trigger),
      autonomousRecommendationAllowed: false,
      requiresClarification: false,
    };
  } else {
    result = {
      mode: uncertaintyRequested ? "user-requested-recommendation" : "no-explicit-direction",
      explicit: false,
      selectedType: null,
      internalType: null,
      triggers: [],
      autonomousRecommendationAllowed: true,
      requiresClarification: false,
    };
  }

  const output = {
    script: path.basename(__filename),
    ...result,
  };
  if (options.output) {
    const outputPath = path.resolve(options.output);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
    output.output = outputPath;
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
