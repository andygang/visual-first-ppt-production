#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(process.cwd(), "work", "visual-system-contract-test");
fs.mkdirSync(root, { recursive: true });
const markdown = path.join(root, "sample-visual-system.md");
const json = path.join(root, "sample-visual-system.json");
fs.writeFileSync(markdown, ["# 视觉系统", "## 全局规则", "## 文档级色彩系统", "## 固定共性元素", "## 首尾页体系", "## 标准页面体系", "## 章节页体系"].join("\n"), "utf8");
fs.writeFileSync(json, JSON.stringify({
  schemaVersion: "visual-first-ppt-visual-system/v1", themeName: "Industrial", direction: "Clean industrial",
  colors: { accent1: "#E86A24", accent2: "#1F6F8B", bg1: "#F4F1EA", bg2: "#E7E2D8", tx1: "#17212B", tx2: "#53606D" },
  fonts: { title: "Microsoft YaHei", body: "Microsoft YaHei" }, spacing: { marginX: 72, marginY: 56, gutter: 24 },
  chrome: { title: {}, pageNumber: {}, footer: {}, logo: {}, safeMargin: {}, backgroundId: "standard-bg", chromeId: "standard-chrome" },
  pageSystems: { bookend: {}, standard: {}, chapter: {} }, chartLanguage: {}, diagramLanguage: {}, imageLanguage: {}, smartArtLanguage: {},
}, null, 2), "utf8");
const result = spawnSync(process.execPath, [path.join(process.cwd(), "scripts", "validate-visual-system.js"), "--markdown", markdown, "--json", json], { encoding: "utf8" });
assert.strictEqual(result.status, 0, result.stderr || result.stdout);
assert.strictEqual(JSON.parse(result.stdout).passed, true);
process.stdout.write(JSON.stringify({ passed: true, markdown, json }) + "\n");
