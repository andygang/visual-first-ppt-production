#!/usr/bin/env node

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SOURCE_SCHEMA = "visual-first-ppt-source-index/v2";
const CONTENT_REQUIRED_KINDS = new Set(["pdf", "word-document", "markdown", "text", "structured-text", "spreadsheet-text"]);

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--registry") options.registry = argv[++index];
    else if (value === "--content-index") options.contentIndex = argv[++index];
    else if (value === "--map") options.map = argv[++index];
    else if (value === "--output") options.output = argv[++index];
    else throw new Error(`Unknown option: ${value}`);
  }
  if (!options.registry || !options.contentIndex || !options.map || !options.output) {
    throw new Error("--registry, --content-index, --map, and --output are required");
  }
  return options;
}

function readJson(filePath, label) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw new Error(`${label} does not exist: ${resolved}`);
  return { path: resolved, value: JSON.parse(fs.readFileSync(resolved, "utf8")) };
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function validContent(source) {
  return source?.decodeStatus === "complete"
    && typeof source.content === "string"
    && source.content.length > 0
    && source.contentIntegrity?.complete === true
    && source.contentIntegrity?.characterCount > 0
    && typeof source.contentIntegrity?.sha256 === "string";
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const registryArtifact = readJson(options.registry, "registry index");
  const contentArtifact = readJson(options.contentIndex, "content index");
  const mapArtifact = readJson(options.map, "hydration map");
  const registry = registryArtifact.value;
  const contentIndex = contentArtifact.value;
  const hydrationMap = mapArtifact.value;
  if (registry.schema !== SOURCE_SCHEMA || !Array.isArray(registry.sources)) throw new Error("Registry must be source-index/v2");
  if (contentIndex.schema !== SOURCE_SCHEMA || !Array.isArray(contentIndex.sources)) throw new Error("Content index must be source-index/v2");
  if (!hydrationMap || Array.isArray(hydrationMap) || typeof hydrationMap !== "object") throw new Error("Hydration map must be a JSON object");

  const contentById = new Map(contentIndex.sources.map((source) => [source.sourceId, source]));
  const hydratedSources = registry.sources.map((registered) => {
    if (validContent(registered)) return registered;
    if (!CONTENT_REQUIRED_KINDS.has(registered.kind)) return registered;
    const contentSourceId = hydrationMap[registered.sourceId];
    if (!contentSourceId) throw new Error(`Missing hydration mapping for ${registered.sourceId}`);
    const contentSource = contentById.get(contentSourceId);
    if (!validContent(contentSource)) throw new Error(`Mapped content source is incomplete: ${contentSourceId}`);
    return {
      ...registered,
      content: contentSource.content,
      index: contentSource.index,
      contentIntegrity: contentSource.contentIntegrity,
      decodeStatus: "complete",
      decoder: {
        method: "authoritative native extraction hydrated from indexed text",
        implementation: "hydrate-source-index.js",
        contentSourceId,
      },
      contentProvenance: {
        originalSourcePath: registered.path,
        originalSourceSha256: registered.sourceBytesSha256,
        contentSourcePath: contentSource.path,
        contentSourceSha256: contentSource.sourceBytesSha256,
        contentIndexPath: contentArtifact.path,
        contentIndexSha256: sha256File(contentArtifact.path),
      },
    };
  });

  const missing = hydratedSources.filter((source) => CONTENT_REQUIRED_KINDS.has(source.kind) && !validContent(source));
  if (missing.length) throw new Error(`Hydration incomplete for: ${missing.map((source) => source.sourceId).join(", ")}`);
  const createdAt = new Date().toISOString();
  const output = {
    ...registry,
    createdAt,
    decodeCompleted: true,
    cache: {
      status: "hydrated",
      invalidationReason: null,
      verifiedAt: createdAt,
      registryIndexPath: registryArtifact.path,
      registryIndexSha256: sha256File(registryArtifact.path),
    },
    derivedContexts: {},
    sources: hydratedSources,
  };
  const outputPath = path.resolve(options.output);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify({
    output: outputPath,
    status: "content_ready",
    sourceCount: hydratedSources.length,
    hydratedSourceIds: hydratedSources.filter((source) => source.contentProvenance).map((source) => source.sourceId),
  })}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exitCode = 1;
}
