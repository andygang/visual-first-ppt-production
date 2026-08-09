#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--markdown") out.markdown = argv[++i];
    else if (argv[i] === "--json") out.json = argv[++i];
    else throw new Error(`Unknown option: ${argv[i]}`);
  }
  if (!out.markdown || !out.json) throw new Error("--markdown and --json are required");
  return out;
}

const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);

function main() {
  const args = parseArgs(process.argv.slice(2));
  const markdownPath = path.resolve(args.markdown);
  const jsonPath = path.resolve(args.json);
  const errors = [];
  if (!fs.existsSync(markdownPath)) errors.push(`Markdown file missing: ${markdownPath}`);
  if (!fs.existsSync(jsonPath)) errors.push(`JSON file missing: ${jsonPath}`);
  if (errors.length) throw new Error(errors.join("\n"));
  const markdown = fs.readFileSync(markdownPath, "utf8");
  const visual = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  if (visual.schemaVersion !== "visual-first-ppt-visual-system/v1") errors.push("Unsupported schemaVersion");
  for (const key of ["themeName", "direction"]) if (typeof visual[key] !== "string" || !visual[key].trim()) errors.push(`${key} must be a non-empty string`);
  for (const key of ["colors", "fonts", "spacing", "chrome", "pageSystems", "chartLanguage", "diagramLanguage", "imageLanguage", "smartArtLanguage"]) if (!isObject(visual[key])) errors.push(`${key} must be an object`);
  for (const key of ["accent1", "accent2", "bg1", "bg2", "tx1", "tx2"]) if (!/^#[0-9A-F]{6}$/.test(visual.colors?.[key] || "")) errors.push(`colors.${key} must be uppercase #RRGGBB`);
  for (const key of ["title", "body"]) if (typeof visual.fonts?.[key] !== "string" || !visual.fonts[key].trim()) errors.push(`fonts.${key} is required`);
  for (const key of ["marginX", "marginY", "gutter"]) if (!(Number.isFinite(visual.spacing?.[key]) && visual.spacing[key] >= 0)) errors.push(`spacing.${key} must be a non-negative number`);
  for (const key of ["title", "pageNumber", "footer", "logo", "safeMargin", "backgroundId", "chromeId"]) if (!(key in (visual.chrome || {}))) errors.push(`chrome.${key} is required`);
  for (const key of ["bookend", "standard", "chapter"]) if (!isObject(visual.pageSystems?.[key])) errors.push(`pageSystems.${key} is required`);
  for (const heading of ["全局规则", "文档级色彩系统", "固定共性元素", "首尾页体系", "标准页面体系", "章节页体系"]) if (!markdown.includes(heading)) errors.push(`Markdown missing section: ${heading}`);
  const result = { passed: errors.length === 0, markdownPath, jsonPath, schemaVersion: visual.schemaVersion, errors };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (errors.length) process.exitCode = 1;
}

try { main(); } catch (error) { process.stderr.write(`${error.stack || error.message}\n`); process.exitCode = 1; }
