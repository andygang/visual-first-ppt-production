#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SOURCE_INDEX_SCHEMA = "visual-first-ppt-source-index/v2";
const DERIVED_CONTEXT_VERSION = "1.0.0";
const CONTENT_REQUIRED_KINDS = new Set(["pdf", "word-document", "markdown", "text", "structured-text", "spreadsheet-text"]);

const DEFAULT_MAX_ENTRIES = 28;
const DEFAULT_MAX_CHARACTERS = 12000;
const DEFAULT_MAX_ENTRY_CHARACTERS = 1600;
const DEFAULT_EXPANSION_CHARACTERS = 6000;

const FIELD_RULES = {
  audience: {
    limit: 4,
    pattern: /^(?:受众|对象|听众|面向)[：:]|(?:受众|对象|听众)(?:为|是)|管理层|领导|决策者|audience|stakeholder|decision.?maker/i,
  },
  occasion: {
    limit: 4,
    pattern: /场景|会议|汇报|演示|评审|路演|沟通|occasion|meeting|presentation|review/i,
  },
  decisionIntent: {
    limit: 5,
    pattern: /决策|批准|审批|评审|选择|判断|确认|立项|资源.+(?:批准|配置|调整|投入)|decision|approve|review|select/i,
  },
  requestedDeliverable: {
    limit: 3,
    pattern: /交付物|PPT|PPTX|PDF|演示文稿|演示材料|汇报材料|幻灯片|presentation|deck|deliverable/i,
  },
  keyConclusions: {
    limit: 6,
    pattern: /结论|结果|成果|成效|达成|提升|降低|增长|减少|优势|价值|表明|result|outcome|conclusion|increase|decrease/i,
  },
  keyTensionsOrProblems: {
    limit: 6,
    pattern: /问题|差距|矛盾|风险|挑战|痛点|瓶颈|根因|不足|失败|problem|gap|risk|challenge|cause|constraint/i,
  },
  keyEvidence: {
    limit: 10,
    pattern: /\d|%|％|≤|≥|<|>|数据|指标|证据|测试|案例|样本|来源|evidence|metric|test|case|source/i,
  },
  majorLimitations: {
    limit: 6,
    pattern: /限制|约束|缺口|不足|尚未|未提供|待验证|假设|口径|范围|仅限|不代表|limitation|constraint|missing|assumption|scope/i,
  },
  requestedActionOrCallToAction: {
    limit: 5,
    pattern: /行动|动作|下一步|建议|需要.+决策|请.+批准|推进|实施|验证|试点|action|next step|recommend|approve|implement|pilot/i,
  },
};

function usage() {
  process.stderr.write([
    "Usage:",
    "  node build-narrative-context.js --index <source-index.json> --output <context.json> [--request <text> | --request-file <file>] [--max-entries <n>] [--max-characters <n>]",
    "  node build-narrative-context.js --index <source-index.json> --output <fragment.json> --locations <S01:10-12,S02:8> [--max-characters <n>]",
    "",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--index") options.indexPath = argv[++index];
    else if (value === "--output") options.outputPath = argv[++index];
    else if (value === "--request") options.request = argv[++index];
    else if (value === "--request-file") options.requestFile = argv[++index];
    else if (value === "--locations") options.locations = argv[++index];
    else if (value === "--max-entries") options.maxEntries = Number(argv[++index]);
    else if (value === "--max-characters") options.maxCharacters = Number(argv[++index]);
    else if (value === "--help" || value === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.indexPath || !options.outputPath) {
    usage();
    throw new Error("--index and --output are required");
  }
  if (options.request && options.requestFile) {
    throw new Error("Use only one of --request or --request-file");
  }
  return options;
}

function boundedPositiveInteger(value, fallback, maximum, label) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 1) throw new Error(`${label} must be a positive integer`);
  if (value > maximum) throw new Error(`${label} cannot exceed ${maximum}`);
  return value;
}

function readJson(filePath, label) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`${label} does not exist: ${resolved}`);
  }
  try {
    return { resolved, value: JSON.parse(fs.readFileSync(resolved, "utf8")) };
  } catch {
    throw new Error(`${label} must be a JSON machine cache; direct DOCX/PDF/source input is prohibited`);
  }
}

function sha256Text(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function validateMachineCache(index) {
  if (!index || index.schema !== SOURCE_INDEX_SCHEMA || !Array.isArray(index.sources)) {
    throw new Error("Valid machine source cache is required; rebuild it upstream with inspect-input-files.js --inspect-and-index");
  }
  if (index.decodeCompleted !== true) {
    throw new Error("Machine source cache decoding is incomplete; upstream must decide whether to rebuild");
  }
  for (const source of index.sources) {
    if (CONTENT_REQUIRED_KINDS.has(source.kind) && (
      source.decodeStatus !== "complete"
      || typeof source.content !== "string"
      || source.content.length < 1
      || source.contentIntegrity?.characterCount < 1
    )) {
      throw new Error(`Source content is not hydrated for ${source.sourceId || source.path}; pass the source-readiness gate upstream`);
    }
    if (typeof source.content !== "string") continue;
    if (!source.contentIntegrity?.complete || source.contentIntegrity.sha256 !== sha256Text(source.content)) {
      throw new Error(`Cached content integrity failed for ${source.sourceId || source.path}; upstream must rebuild the cache`);
    }
  }
}

function readRequest(options) {
  if (options.requestFile) {
    const resolved = path.resolve(options.requestFile);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`Request file does not exist: ${resolved}`);
    }
    return fs.readFileSync(resolved, "utf8").trim();
  }
  return (options.request || "").trim();
}

function detectNarrativeMode(request) {
  if (!request) return "no-explicit-direction";
  const directionCue = /叙事|主线|因果链|内容顺序|结构顺序|按照.+(?:展开|组织|呈现)|依次|围绕.+(?:展开|组织|呈现)|重点(?:是|为|放在|围绕|强调|呈现)|强调(?:对象|内容|结论)|核心结论|从.+切入|先.+(?:再|然后).+(?:最后|最终)/i;
  const sequenceTerms = request.match(/经营结果|主要差距|根因|改进动作|决策事项|现状|问题|原因|方案|证据|行动|结果|风险|建议/g) || [];
  return directionCue.test(request) || new Set(sequenceTerms).size >= 3
    ? "explicit-user-direction"
    : "no-explicit-direction";
}

function sourceText(source) {
  for (const key of ["content", "extractedText", "normalizedText", "text"]) {
    if (typeof source[key] === "string") return source[key];
  }
  return null;
}

function normalizeWholeLine(text) {
  return text.replace(/\s+/g, " ").trim();
}

function requestTerms(request) {
  const stop = new Set(["请", "一个", "一份", "进行", "生成", "制作", "按照", "以及", "需要", "内容", "叙事", "汇报"]);
  return [...new Set((request.match(/[\p{Script=Han}]{2,8}|[A-Za-z][A-Za-z0-9-]{2,}/gu) || [])
    .map((term) => term.toLowerCase())
    .filter((term) => !stop.has(term)))]
    .slice(0, 24);
}

function matchedFields(text) {
  return Object.entries(FIELD_RULES)
    .filter(([, rule]) => rule.pattern.test(text))
    .map(([field]) => field);
}

function collectCandidates(index, request, maxEntryCharacters) {
  const candidates = [];
  const oversized = [];
  const terms = requestTerms(request);
  for (const source of index.sources || []) {
    const text = sourceText(source);
    if (!text) continue;
    text.split(/\r?\n/).forEach((raw, offset) => {
      const normalized = normalizeWholeLine(raw);
      if (!normalized) return;
      const fields = matchedFields(normalized);
      const termHits = terms.filter((term) => normalized.toLowerCase().includes(term)).length;
      if (fields.length === 0 && termHits === 0) return;
      const location = {
        sourceId: source.sourceId || null,
        path: source.path || null,
        lineStart: offset + 1,
        lineEnd: offset + 1,
      };
      if (normalized.length > maxEntryCharacters) {
        oversized.push({ ...location, characterCount: normalized.length, reason: "whole source line exceeds entry bound" });
        return;
      }
      candidates.push({
        ...location,
        text: normalized,
        fields,
        score: fields.length * 3 + termHits * 2 + (/\d|%|％|≤|≥/.test(normalized) ? 2 : 0),
      });
    });
  }
  candidates.sort((left, right) => right.score - left.score
    || String(left.sourceId).localeCompare(String(right.sourceId))
    || left.lineStart - right.lineStart);
  return { candidates, oversized };
}

function selectBounded(candidates, maxEntries, maxCharacters) {
  const entries = [];
  const fieldRefs = Object.fromEntries(Object.keys(FIELD_RULES).map((field) => [field, []]));
  const counts = Object.fromEntries(Object.keys(FIELD_RULES).map((field) => [field, 0]));
  let characters = 0;

  for (const candidate of candidates) {
    if (entries.length >= maxEntries) break;
    const usableFields = candidate.fields.filter((field) => counts[field] < FIELD_RULES[field].limit);
    if (usableFields.length === 0) continue;
    if (characters + candidate.text.length > maxCharacters) continue;
    const entryId = `N${String(entries.length + 1).padStart(2, "0")}`;
    entries.push({
      entryId,
      sourceId: candidate.sourceId,
      path: candidate.path,
      lineStart: candidate.lineStart,
      lineEnd: candidate.lineEnd,
      text: candidate.text,
    });
    characters += candidate.text.length;
    for (const field of usableFields) {
      fieldRefs[field].push(entryId);
      counts[field] += 1;
    }
  }
  return { entries, fieldRefs, characters };
}

function parseLocations(value) {
  return value.split(",").map((token) => {
    const match = token.trim().match(/^(S\d+):(\d+)(?:-(\d+))?$/i);
    if (!match) throw new Error(`Invalid location: ${token}. Expected S01:10 or S01:10-12`);
    const start = Number(match[2]);
    const end = Number(match[3] || match[2]);
    if (end < start) throw new Error(`Invalid location range: ${token}`);
    return { sourceId: match[1].toUpperCase(), start, end };
  });
}

function buildExpansion(index, locations, maxCharacters) {
  const entries = [];
  let characters = 0;
  for (const location of parseLocations(locations)) {
    const source = (index.sources || []).find((item) => String(item.sourceId).toUpperCase() === location.sourceId);
    if (!source) throw new Error(`Unknown source ID: ${location.sourceId}`);
    const text = sourceText(source);
    if (!text) throw new Error(`Source has no indexed text: ${location.sourceId}`);
    const lines = text.split(/\r?\n/);
    if (location.start < 1 || location.end > lines.length) {
      throw new Error(`Location is outside source line range: ${location.sourceId}:${location.start}-${location.end}`);
    }
    const selected = lines.slice(location.start - 1, location.end).join("\n").trim();
    if (characters + selected.length > maxCharacters) {
      throw new Error(`Requested locations exceed expansion bound of ${maxCharacters} characters`);
    }
    entries.push({
      entryId: `X${String(entries.length + 1).padStart(2, "0")}`,
      sourceId: location.sourceId,
      path: source.path || null,
      lineStart: location.start,
      lineEnd: location.end,
      text: selected,
    });
    characters += selected.length;
  }
  return {
    schema: "visual-first-ppt-narrative-fragment/v1",
    script: "build-narrative-context.js",
    cacheReuse: {
      status: "hit",
      sourceIndexSchema: index.schema,
      sourceIndexVersion: index.indexVersion,
      sourceFileRead: false,
      nativeExtractionInvoked: false,
    },
    bounds: { maxCharacters, actualCharacters: characters, actualEntries: entries.length },
    entries,
  };
}

function buildContext(index, request, options) {
  const maxEntries = boundedPositiveInteger(
    options.maxEntries,
    DEFAULT_MAX_ENTRIES,
    DEFAULT_MAX_ENTRIES,
    "--max-entries",
  );
  const maxCharacters = boundedPositiveInteger(
    options.maxCharacters,
    DEFAULT_MAX_CHARACTERS,
    DEFAULT_MAX_CHARACTERS,
    "--max-characters",
  );
  if (request.length > maxCharacters) {
    throw new Error(`User request alone exceeds narrative-context bound of ${maxCharacters} characters`);
  }
  const collected = collectCandidates(index, request, DEFAULT_MAX_ENTRY_CHARACTERS);
  const selected = selectBounded(collected.candidates, maxEntries, maxCharacters - request.length);
  const context = {
    audience: selected.fieldRefs.audience,
    occasion: selected.fieldRefs.occasion,
    decisionIntent: selected.fieldRefs.decisionIntent,
    requestedDeliverable: selected.fieldRefs.requestedDeliverable,
    explicitUserAnchors: request ? [{ anchorId: "U01", text: request }] : [],
    keyConclusions: selected.fieldRefs.keyConclusions,
    keyTensionsOrProblems: selected.fieldRefs.keyTensionsOrProblems,
    keyEvidence: selected.fieldRefs.keyEvidence,
    majorLimitations: selected.fieldRefs.majorLimitations,
    requestedActionOrCallToAction: selected.fieldRefs.requestedActionOrCallToAction,
    narrativeRelevantSourceLocations: selected.entries.map((entry) => ({
      entryId: entry.entryId,
      sourceId: entry.sourceId,
      path: entry.path,
      lineStart: entry.lineStart,
      lineEnd: entry.lineEnd,
    })),
  };
  const requiredForReliability = ["keyConclusions", "keyTensionsOrProblems", "keyEvidence"];
  const missingCoreFields = requiredForReliability.filter((field) => context[field].length === 0);
  return {
    schema: "visual-first-ppt-narrative-context/v1",
    script: "build-narrative-context.js",
    mode: detectNarrativeMode(request),
    cacheReuse: {
      status: "hit",
      sourceIndexSchema: index.schema,
      sourceIndexVersion: index.indexVersion,
      sourceFileRead: false,
      nativeExtractionInvoked: false,
    },
    bounds: {
      maxEntries,
      maxCharacters,
      maxEntryCharacters: DEFAULT_MAX_ENTRY_CHARACTERS,
      actualEntries: selected.entries.length,
      actualCharacters: request.length + selected.characters,
    },
    context,
    entries: selected.entries,
    onDemandExpansion: {
      allowedOnlyForNamedSourceLocations: true,
      required: missingCoreFields.length > 0,
      missingCoreFields,
      oversizedCandidates: collected.oversized.slice(0, 20),
    },
  };
}

function writeArtifact(outputPath, artifact) {
  const resolved = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
  return resolved;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const loaded = readJson(options.indexPath, "Source index");
  validateMachineCache(loaded.value);
  let artifact;
  if (options.locations) {
    const maxCharacters = boundedPositiveInteger(
      options.maxCharacters,
      DEFAULT_EXPANSION_CHARACTERS,
      DEFAULT_EXPANSION_CHARACTERS,
      "--max-characters",
    );
    artifact = buildExpansion(loaded.value, options.locations, maxCharacters);
  } else {
    artifact = buildContext(loaded.value, readRequest(options), options);
  }
  const output = writeArtifact(options.outputPath, artifact);
  loaded.value.derivedContexts ||= {};
  loaded.value.derivedContexts[path.resolve(options.outputPath)] = {
    kind: options.locations ? "narrative-fragment" : "narrative-context",
    version: DERIVED_CONTEXT_VERSION,
    createdAt: new Date().toISOString(),
    path: output,
    sha256: sha256Text(`${JSON.stringify(artifact, null, 2)}\n`),
    sourceIndexVersion: loaded.value.indexVersion,
  };
  fs.writeFileSync(loaded.resolved, `${JSON.stringify(loaded.value, null, 2)}\n`, "utf8");
  const fieldCounts = artifact.context
    ? Object.fromEntries(Object.entries(artifact.context)
      .filter(([, value]) => Array.isArray(value))
      .map(([key, value]) => [key, value.length]))
    : null;
  process.stdout.write(`${JSON.stringify({
    output,
    schema: artifact.schema,
    mode: artifact.mode || "targeted-expansion",
    entryCount: artifact.bounds.actualEntries,
    characterCount: artifact.bounds.actualCharacters,
    fieldCounts,
    requiresTargetedExpansion: artifact.onDemandExpansion?.required || false,
    cacheStatus: "hit",
    sourceFileRead: false,
    nativeExtractionInvoked: false,
    message: "本阶段复用首次生成的正文索引，仅抽取叙事所需的有限证据范围，未重新解析 DOCX。",
  })}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
