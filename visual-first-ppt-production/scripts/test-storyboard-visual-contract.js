#!/usr/bin/env node

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const validator = path.join(__dirname, "validate-storyboard.js");
const base = (slot, primary = "image") => `总页数：5
# Slide 01｜封面
## 页面定义
- 页面类别：封面
- 目的：定位
- 核心结论：结论
- 布局：标题页
- 阅读顺序：1→2
- 内容类型：因果
- 主呈现：主视觉
- 所需数据：批准材料
- 本页约束：不发明
- 视觉策略：image-led
- 主视觉对象：${primary}
- 原生对象：标题、标签
- 禁止回退：不得用文字卡填满图片区域
${slot}
## 布局线框
[图][标题]
## 页面最终文案
- 标题：封面
# Slide 02｜目录
## 页面定义
- 页面类别：目录
- 目录章节：01｜章节
- 目的：导航
- 核心结论：路线
- 布局：流程
- 阅读顺序：1→2
- 内容类型：流程
- 主呈现：导航
- 所需数据：章节
- 本页约束：一致
- 视觉策略：smartart-led
- 主视觉对象：smartart
- 原生对象：文本、连接线
- 禁止回退：不得栅格化标签
- SmartArt计划：FLOW-S02｜语义=sequential-process｜节点=章节｜首选布局=Basic Process/基本流程｜回退=native-shapes-and-connectors
## 布局线框
[导航]
## 页面最终文案
- 标题：目录
# Slide 03｜章节
## 页面定义
- 页面类别：章节
- 章节编号：01
- 章节名称：章节
- 目的：分章
- 核心结论：章节结论
- 布局：大标题
- 阅读顺序：1→2
- 内容类型：层级
- 主呈现：章号
- 所需数据：章节
- 本页约束：简洁
- 视觉策略：text-led
- 主视觉对象：none
- 原生对象：章号、标题
- 禁止回退：不得增加卡片
## 布局线框
[章号][标题]
## 页面最终文案
- 标题：章节
# Slide 04｜内容
## 页面定义
- 页面类别：内容
- 所属章节：01｜章节
- 目的：说明
- 核心结论：内容结论
- 布局：左右
- 阅读顺序：1→2
- 内容类型：因果
- 主呈现：图片
- 所需数据：事实
- 本页约束：准确
- 视觉策略：image-led
- 主视觉对象：${primary}
- 原生对象：标注、正文
- 禁止回退：不得用文字卡填满图片区域
${slot}
## 布局线框
[图][文]
## 页面最终文案
- 标题：内容
- 正文：这是用于满足内容页最小可见字符量的批准文案。它解释事实、边界、验证方式和必要限制，并保留来源、单位、条件和结论，使页面能够独立阅读。这里继续补充足够的可见内容，用于避免密度检查影响本测试关注的视觉契约结果。
# Slide 05｜结束
## 页面定义
- 页面类别：结束
- 目的：行动
- 核心结论：下一步
- 布局：清单
- 阅读顺序：1→2
- 内容类型：流程
- 主呈现：行动
- 所需数据：行动
- 本页约束：简洁
- 视觉策略：text-led
- 主视觉对象：none
- 原生对象：清单
- 禁止回退：不得增加无关图片
## 布局线框
[行动]
## 页面最终文案
- 标题：结束`;

function run(markdown) {
  const testRoot = path.join(process.cwd(), "work");
  fs.mkdirSync(testRoot, { recursive: true });
  const dir = fs.mkdtempSync(path.join(testRoot, "storyboard-visual-"));
  const file = path.join(dir, "storyboard.md");
  fs.writeFileSync(file, markdown, "utf8");
  const result = spawnSync(process.execPath, [validator, "--storyboard", file, "--expected-slides", "5", "--visual-contract"], { encoding: "utf8" });
  return { code: result.status, json: JSON.parse(result.stdout) };
}

const validSlot = "- 图片槽位：IMG-S04｜角色=解释型｜位置=左侧56%｜比例=4:3｜来源=user-photo>imagegen｜AI=允许但不得作为技术证据｜构图=主体中左｜缺失回退=named-placeholder";
assert.strictEqual(run(base(validSlot)).code, 0);
const missing = run(base(""));
assert.strictEqual(missing.code, 1);
assert.ok(missing.json.errors.some((item) => /missing 图片槽位/.test(item)));
const evidence = run(base(validSlot.replace("角色=解释型", "角色=证据型").replace("AI=允许但不得作为技术证据", "AI=允许")));
assert.strictEqual(evidence.code, 1);
assert.ok(evidence.json.errors.some((item) => /AI=禁止/.test(item)));

process.stdout.write(JSON.stringify({ passed: true, cases: ["valid-image-slot", "missing-image-slot", "evidence-ai-prohibited"] }) + "\n");
