#!/usr/bin/env node

"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const SAMPLE_BYTES = 64 * 1024;
const SOURCE_INDEX_SCHEMA = "visual-first-ppt-source-index/v2";
const SOURCE_INDEX_VERSION = "2.0.0";
const MAX_TYPE_SIGNAL_LINES = 8;
const MAX_HEADING_LINES = 120;
const MAX_EVIDENCE_LINES = 240;
const TEXT_KINDS = new Set(["markdown", "text", "structured-text"]);

const EXTENSION_INFO = {
  ".md": ["markdown", "text/markdown"],
  ".txt": ["text", "text/plain"],
  ".csv": ["spreadsheet-text", "text/csv"],
  ".tsv": ["spreadsheet-text", "text/tab-separated-values"],
  ".json": ["structured-text", "application/json"],
  ".yaml": ["structured-text", "application/yaml"],
  ".yml": ["structured-text", "application/yaml"],
  ".xml": ["structured-text", "application/xml"],
  ".html": ["structured-text", "text/html"],
  ".htm": ["structured-text", "text/html"],
  ".pdf": ["pdf", "application/pdf"],
  ".png": ["image", "image/png"],
  ".jpg": ["image", "image/jpeg"],
  ".jpeg": ["image", "image/jpeg"],
  ".gif": ["image", "image/gif"],
  ".webp": ["image", "image/webp"],
  ".tif": ["image", "image/tiff"],
  ".tiff": ["image", "image/tiff"],
  ".bmp": ["image", "image/bmp"],
  ".svg": ["vector-image", "image/svg+xml"],
  ".docx": ["word-document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ".doc": ["word-document-legacy", "application/msword"],
  ".pptx": ["presentation", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  ".ppt": ["presentation-legacy", "application/vnd.ms-powerpoint"],
  ".xlsx": ["spreadsheet", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ".xls": ["spreadsheet-legacy", "application/vnd.ms-excel"],
};

function startsWith(buffer, bytes) {
  if (buffer.length < bytes.length) return false;
  return bytes.every((value, index) => buffer[index] === value);
}

function detectMagic(buffer) {
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") return ["pdf", "application/pdf"];
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return ["image", "image/png"];
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return ["image", "image/jpeg"];
  if (buffer.subarray(0, 6).toString("ascii") === "GIF87a" || buffer.subarray(0, 6).toString("ascii") === "GIF89a") {
    return ["image", "image/gif"];
  }
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return ["image", "image/webp"];
  }
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buffer, [0x50, 0x4b, 0x05, 0x06])) {
    return ["zip-container", "application/zip"];
  }
  if (startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return ["ole-container", "application/x-ole-storage"];
  }
  return null;
}

function decodeFatal(buffer, encoding) {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}

function plausibleText(text) {
  if (text === null || text.length === 0) return text === "";
  let bad = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    if ((code < 0x20 && ![0x09, 0x0a, 0x0d, 0x0c].includes(code)) || code === 0x7f) bad += 1;
  }
  return bad / text.length < 0.01;
}

function validateDecodedText(text) {
  const problems = [];
  if (!plausibleText(text)) problems.push("abnormal control-character ratio");
  if (text.includes("\ufffd")) problems.push("Unicode replacement character");
  const mojibakePatterns = [
    /锟斤拷/u,
    /ï»¿/u,
    /(?:鎺ㄨ崘|椤甸潰|甯冨眬|绫诲瀷|鈥[^\s]{0,4}|馃)/u,
  ];
  if (mojibakePatterns.some((pattern) => pattern.test(text))) problems.push("common mojibake sequence");
  return problems;
}

function detectEncoding(buffer) {
  if (startsWith(buffer, [0xef, 0xbb, 0xbf])) return { encoding: "utf-8", bom: true, confidence: "high" };
  if (startsWith(buffer, [0xff, 0xfe])) return { encoding: "utf-16le", bom: true, confidence: "high" };
  if (startsWith(buffer, [0xfe, 0xff])) return { encoding: "utf-16be", bom: true, confidence: "high" };

  const utf8 = decodeFatal(buffer, "utf-8");
  if (plausibleText(utf8)) return { encoding: "utf-8", bom: false, confidence: "high" };

  const evenNulls = [...buffer].filter((value, index) => index % 2 === 0 && value === 0).length;
  const oddNulls = [...buffer].filter((value, index) => index % 2 === 1 && value === 0).length;
  const pairs = Math.max(1, Math.floor(buffer.length / 2));
  if (oddNulls / pairs > 0.25) {
    const text = decodeFatal(buffer, "utf-16le");
    if (plausibleText(text)) return { encoding: "utf-16le", bom: false, confidence: "medium" };
  }
  if (evenNulls / pairs > 0.25) {
    const text = decodeFatal(buffer, "utf-16be");
    if (plausibleText(text)) return { encoding: "utf-16be", bom: false, confidence: "medium" };
  }

  const gb18030 = decodeFatal(buffer, "gb18030");
  if (plausibleText(gb18030)) return { encoding: "gb18030", bom: false, confidence: "medium" };
  return null;
}

function routeFor(kind, encoding) {
  if (kind === "spreadsheet-text") return `spreadsheets capability with explicit ${encoding || "detected"} decoding`;
  if (TEXT_KINDS.has(kind)) {
    return `bundled indexed reader (--inspect-and-index) with explicit ${encoding || "detected"} decoding`;
  }
  if (kind === "spreadsheet" || kind === "spreadsheet-legacy") return "spreadsheets capability";
  if (kind === "word-document" || kind === "word-document-legacy") return "documents capability";
  if (kind === "presentation" || kind === "presentation-legacy") return "presentations capability";
  if (kind === "pdf") return "pdf capability";
  if (kind === "image" || kind === "vector-image") return "image inspection capability";
  return "safe binary inspection or user clarification";
}

function inspectFile(inputPath, availableBuffer = null) {
  const resolved = path.resolve(inputPath);
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new Error("not a file");

  const extension = path.extname(resolved).toLowerCase();
  let sample;
  if (availableBuffer) {
    sample = availableBuffer.subarray(0, Math.min(SAMPLE_BYTES, availableBuffer.length));
  } else {
    const descriptor = fs.openSync(resolved, "r");
    sample = Buffer.alloc(Math.min(SAMPLE_BYTES, stat.size));
    try {
      fs.readSync(descriptor, sample, 0, sample.length, 0);
    } finally {
      fs.closeSync(descriptor);
    }
  }

  const extensionInfo = EXTENSION_INFO[extension] || ["unknown", "application/octet-stream"];
  const magicInfo = detectMagic(sample);
  let [kind, mime] = extensionInfo;
  let detectedBy = "extension";
  const warnings = [];

  if (magicInfo) {
    const [magicKind, magicMime] = magicInfo;
    const officeZip = ["word-document", "presentation", "spreadsheet"].includes(kind) && magicKind === "zip-container";
    const legacyOle = ["word-document-legacy", "presentation-legacy", "spreadsheet-legacy"].includes(kind) && magicKind === "ole-container";
    if (!officeZip && !legacyOle) {
      if (kind !== "unknown" && mime !== magicMime) warnings.push(`extension suggests ${mime}, signature suggests ${magicMime}`);
      kind = magicKind;
      mime = magicMime;
      detectedBy = "signature";
    } else {
      detectedBy = "extension+container-signature";
    }
  }

  let textInfo = null;
  const textCandidate = ["markdown", "text", "structured-text", "spreadsheet-text", "unknown"].includes(kind) && !magicInfo;
  if (textCandidate) {
    textInfo = detectEncoding(sample);
    if (textInfo && kind === "unknown") {
      kind = "text";
      mime = "text/plain";
      detectedBy = "text-encoding";
    } else if (!textInfo && kind !== "unknown") {
      warnings.push("extension is text-like but sample does not decode as supported text");
    }
  }

  return {
    path: resolved,
    sizeBytes: stat.size,
    modifiedTimeMs: stat.mtimeMs,
    modifiedTime: stat.mtime.toISOString(),
    extension: extension || null,
    kind,
    mime,
    detectedBy,
    encoding: textInfo?.encoding || null,
    bom: textInfo?.bom || false,
    encodingConfidence: textInfo?.confidence || null,
    recommendedReader: routeFor(kind, textInfo?.encoding),
    warnings,
  };
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function decodeXmlEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#([0-9]+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function extractDocxText(filePath) {
  const unzipCommand = process.env.VISUAL_FIRST_UNZIP_COMMAND || "unzip";
  let unzipPrefixArgs = [];
  if (process.env.VISUAL_FIRST_UNZIP_PREFIX_ARGS) {
    try {
      unzipPrefixArgs = JSON.parse(process.env.VISUAL_FIRST_UNZIP_PREFIX_ARGS);
    } catch {
      throw new Error("VISUAL_FIRST_UNZIP_PREFIX_ARGS must be a JSON array");
    }
    if (!Array.isArray(unzipPrefixArgs) || unzipPrefixArgs.some((item) => typeof item !== "string")) {
      throw new Error("VISUAL_FIRST_UNZIP_PREFIX_ARGS must be a JSON array of strings");
    }
  }
  const result = spawnSync(unzipCommand, [...unzipPrefixArgs, "-p", filePath, "word/document.xml"], {
    encoding: null,
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.error) throw new Error(`DOCX native extraction failed: ${result.error.message}`);
  if (result.status !== 0 || !result.stdout?.length) {
    throw new Error(`DOCX native extraction failed: ${String(result.stderr || "").trim() || "word/document.xml is missing"}`);
  }
  const xml = decodeFatal(result.stdout, "utf-8");
  if (xml === null || validateDecodedText(xml).length > 0) {
    throw new Error("DOCX word/document.xml failed strict UTF-8 decoding");
  }
  const paragraphs = xml
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:br\b[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:tc>/g, "\t")
    .replace(/<[^>]+>/g, "");
  const text = decodeXmlEntities(paragraphs)
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const problems = validateDecodedText(text);
  if (problems.length > 0) throw new Error(`DOCX extracted text failed validation: ${problems.join(", ")}`);
  return {
    content: text,
    decoder: {
      method: "OOXML word/document.xml via unzip -p",
      textEncoding: "utf-8-strict",
      implementation: "inspect-input-files.js",
    },
  };
}

function decodeTextBuffer(buffer, metadata) {
  if (!TEXT_KINDS.has(metadata.kind)) {
    throw new Error(`not a supported text input; detected ${metadata.kind} (${metadata.mime})`);
  }
  if (!metadata.encoding) {
    throw new Error("text encoding could not be determined");
  }

  let text = decodeFatal(buffer, metadata.encoding);
  if (text === null) {
    throw new Error(`full file failed strict ${metadata.encoding} decoding`);
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const problems = validateDecodedText(text);
  if (problems.length > 0) {
    throw new Error(`decoded text failed validation: ${problems.join(", ")}`);
  }
  return text;
}

function inspectAndRead(inputPath) {
  const resolved = path.resolve(inputPath);
  const extension = path.extname(resolved).toLowerCase();
  const extensionKind = (EXTENSION_INFO[extension] || ["unknown"])[0];
  let buffer = null;
  let metadata;

  if (TEXT_KINDS.has(extensionKind)) {
    buffer = fs.readFileSync(resolved);
    metadata = inspectFile(resolved, buffer);
  } else {
    metadata = inspectFile(resolved);
    if (TEXT_KINDS.has(metadata.kind)) buffer = fs.readFileSync(resolved);
  }

  const sourceBytesSha256 = sha256File(resolved);
  if (metadata.kind === "word-document") {
    const extracted = extractDocxText(resolved);
    return { ...metadata, sourceBytesSha256, ...extracted };
  }
  if (!TEXT_KINDS.has(metadata.kind)) {
    return {
      ...metadata,
      sourceBytesSha256,
      decoder: { method: metadata.recommendedReader, status: "metadata-only" },
    };
  }
  return {
    ...metadata,
    sourceBytesSha256,
    content: decodeTextBuffer(buffer, metadata),
    decoder: {
      method: `strict TextDecoder(${metadata.encoding})`,
      textEncoding: metadata.encoding,
      implementation: "inspect-input-files.js",
    },
  };
}

function compactLine(line) {
  return line.replace(/\s+/g, " ").trim().slice(0, 360);
}

function indexedText(content) {
  const lines = content.split(/\r?\n/);
  const nonempty = [];
  const headings = [];
  const evidenceCandidates = [];
  const typeCandidates = [];
  const typePattern = /受众|对象|客户|听众|场景|用途|汇报|演示|阅读|时长|分钟|页数|比例|16\s*[:：]\s*9|决策|目标|行动|下一步|audience|occasion|presentation|reading|duration|slide|aspect|decision|call.to.action/i;
  const evidencePattern = /\d|%|％|≤|≥|<|>|数据|指标|结果|提升|降低|增长|减少|优势|能力|问题|风险|结论|evidence|metric|result|increase|decrease|risk/i;

  lines.forEach((raw, index) => {
    const text = compactLine(raw);
    if (!text) return;
    const item = { line: index + 1, text };
    nonempty.push(item);
    if (/^(?:#{1,6}\s+|[一二三四五六七八九十]+[、.．]|\d+(?:\.\d+)*[、.．\s])/.test(text) && headings.length < MAX_HEADING_LINES) {
      headings.push(item);
    }
    if (evidencePattern.test(text) && evidenceCandidates.length < MAX_EVIDENCE_LINES) evidenceCandidates.push(item);
    if (typePattern.test(text)) {
      const score =
        (/受众|对象|听众|audience/i.test(text) ? 4 : 0)
        + (/场景|用途|occasion|presentation/i.test(text) ? 3 : 0)
        + (/时长|分钟|页数|比例|16\s*[:：]\s*9|duration|slide|aspect/i.test(text) ? 3 : 0)
        + (/决策|目标|行动|下一步|decision|call.to.action/i.test(text) ? 2 : 0)
        + (/^#{1,6}\s+/.test(text) ? 1 : 0);
      typeCandidates.push({ ...item, score });
    }
  });

  const selectedTypeCandidates = typeCandidates
    .sort((left, right) => right.score - left.score || left.line - right.line)
    .slice(0, MAX_TYPE_SIGNAL_LINES)
    .map(({ line, text }) => ({ line, text }));

  return {
    lineCount: lines.length,
    characterCount: content.length,
    headings,
    evidenceCandidates,
    presentationTypeCandidates: selectedTypeCandidates,
  };
}

function contentIntegrity(content) {
  return {
    complete: true,
    characterCount: content.length,
    lineCount: content.split(/\r?\n/).length,
    sha256: sha256Buffer(Buffer.from(content, "utf8")),
    validation: "strict-decoding-and-mojibake-check-passed",
  };
}

function cacheMatch(existing, inputPaths) {
  if (!existing || existing.schema !== SOURCE_INDEX_SCHEMA || !Array.isArray(existing.sources)) {
    return { hit: false, reason: "cache-missing-or-schema-mismatch" };
  }
  const resolvedInputs = inputPaths.map((item) => path.resolve(item));
  if (existing.sources.length !== resolvedInputs.length) return { hit: false, reason: "source-count-changed" };
  for (let index = 0; index < resolvedInputs.length; index += 1) {
    const filePath = resolvedInputs[index];
    const cached = existing.sources[index];
    if (!fs.existsSync(filePath)) return { hit: false, reason: `source-missing:${filePath}` };
    const stat = fs.statSync(filePath);
    if (cached.path !== filePath) return { hit: false, reason: `source-path-changed:${filePath}` };
    if (cached.sizeBytes !== stat.size) return { hit: false, reason: `source-size-changed:${filePath}` };
    if (cached.modifiedTimeMs !== stat.mtimeMs) return { hit: false, reason: `source-mtime-changed:${filePath}` };
    if (cached.sourceBytesSha256 !== sha256File(filePath)) return { hit: false, reason: `source-hash-changed:${filePath}` };
    if (typeof cached.content === "string") {
      const integrity = contentIntegrity(cached.content);
      if (!cached.contentIntegrity?.complete || cached.contentIntegrity.sha256 !== integrity.sha256) {
        return { hit: false, reason: `cached-content-integrity-failed:${filePath}` };
      }
    }
  }
  return { hit: true, reason: null };
}

function compactSummary(source) {
  return {
    sourceId: source.sourceId,
    path: source.path,
    kind: source.kind,
    sizeBytes: source.sizeBytes,
    modifiedTime: source.modifiedTime,
    sha256: source.sourceBytesSha256,
    decoder: source.decoder,
    contentMetrics: source.contentIntegrity
      ? {
          characterCount: source.contentIntegrity.characterCount,
          lineCount: source.contentIntegrity.lineCount,
          complete: source.contentIntegrity.complete,
        }
      : null,
    candidates: source.index?.presentationTypeCandidates || [],
    error: source.error || null,
  };
}

function buildSourceIndex(results, outputPath, invalidationReason = null) {
  const createdAt = new Date().toISOString();
  const sources = results.map((result, index) => {
    const source = {
      sourceId: `S${String(index + 1).padStart(2, "0")}`,
      ...result,
    };
    if (typeof result.content === "string") {
      source.index = indexedText(result.content);
      source.contentIntegrity = contentIntegrity(result.content);
      source.decodeStatus = "complete";
    } else {
      source.decodeStatus = result.error ? "failed" : "not-applicable";
    }
    return source;
  });
  const sourceIndex = {
    schema: SOURCE_INDEX_SCHEMA,
    indexVersion: SOURCE_INDEX_VERSION,
    createdAt,
    decodeCompleted: sources.every((source) => source.decodeStatus !== "failed"),
    cache: {
      status: invalidationReason ? "rebuilt" : "created",
      invalidationReason,
      verifiedAt: createdAt,
    },
    derivedContexts: {},
    sources,
  };
  const resolvedOutput = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolvedOutput), { recursive: true });
  fs.writeFileSync(resolvedOutput, `${JSON.stringify(sourceIndex, null, 2)}\n`, "utf8");
  return {
    output: resolvedOutput,
    cacheStatus: sourceIndex.cache.status,
    invalidationReason,
    message: invalidationReason
      ? "检测到源文件变化或缓存校验失败，已重建索引。"
      : "已完成一次性解码与索引。",
    sourceCount: sources.length,
    errorCount: sources.filter((source) => source.error).length,
    sources: sources.map(compactSummary),
  };
}

function reuseSourceIndex(existing, outputPath) {
  existing.cache = {
    ...(existing.cache || {}),
    status: "hit",
    invalidationReason: null,
    verifiedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.resolve(outputPath), `${JSON.stringify(existing, null, 2)}\n`, "utf8");
  return {
    output: path.resolve(outputPath),
    cacheStatus: "hit",
    invalidationReason: null,
    message: "已复用既有索引，本阶段未重新读取原文件。",
    sourceCount: existing.sources.length,
    errorCount: existing.sources.filter((source) => source.error).length,
    sources: existing.sources.map(compactSummary),
  };
}

function main() {
  const inputs = process.argv.slice(2);
  if (inputs.length === 0) {
    process.stderr.write("Usage:\n");
    process.stderr.write("  node inspect-input-files.js <file> [file ...]\n");
    process.stderr.write("  node inspect-input-files.js --inspect-and-read <file> [file ...]\n");
    process.stderr.write("  node inspect-input-files.js --inspect-and-index <output.json> <file> [file ...]\n");
    process.exit(2);
  }

  const inspectAndReadMode = inputs[0] === "--inspect-and-read";
  const inspectAndIndexMode = inputs[0] === "--inspect-and-index";
  const indexOutput = inspectAndIndexMode ? inputs[1] : null;
  const targetInputs = inspectAndReadMode ? inputs.slice(1) : inspectAndIndexMode ? inputs.slice(2) : inputs;
  if (targetInputs.length === 0) {
    process.stderr.write(`${inspectAndIndexMode ? "--inspect-and-index" : "--inspect-and-read"} requires at least one file path\n`);
    process.exit(2);
  }

  if (inspectAndIndexMode) {
    if (!indexOutput) {
      process.stderr.write("--inspect-and-index requires an output JSON path\n");
      process.exit(2);
    }
    let existing = null;
    if (fs.existsSync(path.resolve(indexOutput))) {
      try {
        existing = JSON.parse(fs.readFileSync(path.resolve(indexOutput), "utf8"));
      } catch {
        existing = null;
      }
    }
    const match = cacheMatch(existing, targetInputs);
    if (match.hit) {
      process.stdout.write(`${JSON.stringify(reuseSourceIndex(existing, indexOutput), null, 2)}\n`);
      return;
    }
    const indexedResults = targetInputs.map((inputPath) => {
      try {
        return inspectAndRead(inputPath);
      } catch (error) {
        return { path: path.resolve(inputPath), error: error.message };
      }
    });
    process.stdout.write(`${JSON.stringify(buildSourceIndex(
      indexedResults,
      indexOutput,
      existing ? match.reason : null,
    ), null, 2)}\n`);
  } else {
    const results = targetInputs.map((inputPath) => {
      try {
        return inspectAndReadMode ? inspectAndRead(inputPath) : inspectFile(inputPath);
      } catch (error) {
        return { path: path.resolve(inputPath), error: error.message };
      }
    });
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    if (results.some((item) => item.error)) process.exitCode = 1;
  }
}

main();
