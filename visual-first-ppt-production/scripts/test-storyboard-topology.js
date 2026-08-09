#!/usr/bin/env node

"use strict";

const assert = require("assert");
const { parseStoryboard, validateStoryboardTopology } = require("./lib/storyboard");

function slide(number, pageClass, topology = "") {
  return [
    `# Slide ${String(number).padStart(2, "0")}｜${pageClass}`,
    "",
    "## 页面定义",
    `- 页面类别：${pageClass}`,
    topology,
    "- 目的：完成本页沟通任务",
    "- 核心结论：形成清晰结论",
    "- 布局：标题＋主内容",
    "- 阅读顺序：1 → 2",
    "- 内容类型：因果",
    "- 主呈现：结构卡片",
    "- 所需数据：批准材料",
    "- 本页约束：不发明事实",
    "",
    "## 布局线框",
    "[标题区]\n[主内容区]",
    "",
    "## 页面最终文案",
    `- 标题：第${number}页`,
    "- 正文：完整批准文案",
    "",
  ].filter((line) => line !== "").join("\n");
}

function validStoryboard() {
  return [
    "总页数：8",
    "",
    slide(1, "封面"),
    slide(2, "目录", "- 目录章节：01｜现状与差距；02｜行动与决策"),
    slide(3, "章节", "- 章节编号：01\n- 章节名称：现状与差距"),
    slide(4, "内容", "- 所属章节：01｜现状与差距"),
    slide(5, "内容", "- 所属章节：01｜现状与差距"),
    slide(6, "章节", "- 章节编号：02\n- 章节名称：行动与决策"),
    slide(7, "内容", "- 所属章节：02｜行动与决策"),
    slide(8, "结束"),
  ].join("\n\n");
}

function errorsFor(text) {
  return validateStoryboardTopology(parseStoryboard(text)).errors;
}

const valid = validStoryboard();
assert.deepStrictEqual(errorsFor(valid), []);

const missingDirectory = valid
  .replace("# Slide 02｜目录", "# Slide 02｜内容")
  .replace("- 页面类别：目录", "- 页面类别：内容");
assert.ok(errorsFor(missingDirectory).some((error) => /exactly one directory|Slide 02 must be the directory/i.test(error)));

const missingDirectoryChapter = valid.replace("01｜现状与差距；02｜行动与决策", "01｜现状与差距");
assert.ok(errorsFor(missingDirectoryChapter).some((error) => /Directory lists 1 chapter/i.test(error)));

const wrongOwnership = valid.replace("- 所属章节：02｜行动与决策", "- 所属章节：01｜现状与差距");
assert.ok(errorsFor(wrongOwnership).some((error) => /does not match the immediately preceding chapter/i.test(error)));

const orphanChapter = valid.replace(slide(7, "内容", "- 所属章节：02｜行动与决策"), "");
assert.ok(errorsFor(orphanChapter).some((error) => /has no content page/i.test(error)));

const missingDivider = valid
  .replace("# Slide 06｜章节", "# Slide 06｜内容")
  .replace("- 页面类别：章节\n- 章节编号：02", "- 页面类别：内容\n- 章节编号：02");
assert.ok(errorsFor(missingDivider).some((error) => /does not exactly match|requires 所属章节|Directory lists/i.test(error)));

process.stdout.write(`${JSON.stringify({
  passed: true,
  validTopology: "cover-directory-chapter-owned-content-closing",
  rejectedCases: ["missing-directory", "missing-directory-chapter", "wrong-content-ownership", "orphan-chapter", "missing-divider"],
})}\n`);
