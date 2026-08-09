#!/usr/bin/env node

"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([size, typeBytes, data, checksum]);
}

function makePng(width = 160, height = 90) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y += 1) rows.push(Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 245)]));
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

function run(script, args, options = {}) {
  const result = spawnSync(process.execPath, [path.join(__dirname, script), ...args], {
    encoding: "utf8",
    env: process.env,
    ...options,
  });
  if (result.status !== 0) throw new Error(`${script} failed:\n${result.stderr || result.stdout}`);
  return result.stdout.trim() ? JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1)) : {};
}

function runRejected(script,args,pattern){
  const result=spawnSync(process.execPath,[path.join(__dirname,script),...args],{encoding:"utf8",env:process.env});
  assert.notStrictEqual(result.status,0);
  if(pattern)assert.match(result.stderr||result.stdout,pattern);
}

function classesFor(count) {
  if (count === 5) return ["cover", "directory", "chapter", "content", "closing"];
  if (count === 10) return ["cover", "directory", "chapter", "content", "content", "chapter", "content", "content", "content", "closing"];
  const classes = ["cover", "directory"];
  for (let index = 3; index < count; index += 1) {
    if ([3, 9, 15, 22].includes(index)) classes.push("chapter");
    else classes.push("content");
  }
  classes.push("closing");
  return classes.slice(0, count);
}

function storyboard(count) {
  const labels = { cover: "封面", directory: "目录", chapter: "章节", content: "内容", closing: "结束" };
  const classes = classesFor(count);
  const chapterBySlide = new Map();
  const chapters = [];
  let activeChapter = null;
  for (const [index, pageClass] of classes.entries()) {
    if (pageClass === "chapter") {
      activeChapter = { number: chapters.length + 1, name: `主题阶段${chapters.length + 1}` };
      chapters.push(activeChapter);
      chapterBySlide.set(index + 1, activeChapter);
    } else if (pageClass === "content") {
      chapterBySlide.set(index + 1, activeChapter);
    }
  }
  const directoryChapters = chapters.map((chapter) => `${String(chapter.number).padStart(2, "0")}｜${chapter.name}`).join("；");
  return [
    `总页数：${count}`,
    "",
    ...classes.flatMap((pageClass, index) => {
      const slide = index + 1;
      const high = count >= 20 && [6, 12].includes(slide);
      const copy = high ? "关键限定条件与证据链。".repeat(45) : `第${slide}页清晰结论`;
      const chapter = chapterBySlide.get(slide);
      const topologyFields = pageClass === "directory"
        ? [`- 目录章节：${directoryChapters}`]
        : pageClass === "chapter"
          ? [`- 章节编号：${String(chapter.number).padStart(2, "0")}`, `- 章节名称：${chapter.name}`]
          : pageClass === "content"
            ? [`- 所属章节：${String(chapter.number).padStart(2, "0")}｜${chapter.name}`]
            : [];
      return [
        `# Slide ${slide}｜${labels[pageClass]}`,
        "",
        "## 页面定义",
        `- 页面类别：${labels[pageClass]}`,
        ...topologyFields,
        "- 目的：传达本页唯一信息任务",
        "- 核心结论：观众应记住本页结论",
        "- 布局：标题＋主内容＋来源",
        "- 阅读顺序：标题到核心内容再到来源",
        `- 内容类型：${high ? "复杂流程矩阵" : "结论卡片"}`,
        `- 主呈现：${high ? "复杂流程图" : "信息卡片"}`,
        "- 所需数据：仅使用批准材料",
        "- 本页约束：不发明事实",
        "",
        "## 布局线框",
        "- 顶部标题；中部主视觉；底部来源",
        "",
        "## 页面最终文案",
        `- 标题：${labels[pageClass]} ${slide}`,
        `- 正文：${copy}`,
        "",
      ];
    }),
  ].join("\n");
}

const VISUAL_SPEC = [
  "## 全局规则",
  "16:9；中文清晰；统一绿色品牌；安全边界 6%；主背景 #F7F8F3。",
  "## 文档级色彩系统",
  "- 主色：#176B3A",
  "- 辅助色：#5A8F68",
  "- 强调色：#F2B827",
  "- 主背景色：#F7F8F3",
  "- 标题颜色：#173527",
  "- 正文颜色：#24342A",
  "- 页码颜色：#5A8F68",
  "- 页脚颜色：#5A8F68",
  "- 图表序列色：#176B3A、#5A8F68、#F2B827",
  "- 图表角色顺序：主色、辅助色、强调色",
  "## 固定共性元素",
  "- 标题区域：x=0.06, y=0.05, w=0.88, h=0.10；颜色 #173527",
  "- 页码：右下固定；颜色 #5A8F68",
  "- 页脚：底部固定分隔线；颜色 #5A8F68",
  "- Logo：左上固定；安全边距 0.06",
  "```json",
  "{\"title\":{\"x\":0.06,\"y\":0.05,\"width\":0.88,\"height\":0.10,\"alignment\":\"left\",\"fontSize\":30,\"fontWeight\":700,\"color\":\"#173527\"},\"pageNumber\":{\"x\":0.91,\"y\":0.93,\"format\":\"numeric\",\"fontSize\":10,\"color\":\"#5A8F68\"},\"footer\":{\"x\":0.06,\"y\":0.93,\"height\":0.02,\"structure\":\"source-divider\",\"fontSize\":9,\"color\":\"#5A8F68\"},\"logo\":{\"x\":0.06,\"y\":0.03,\"width\":0.08,\"height\":0.04,\"assetId\":\"brand-logo\"},\"safeMargin\":0.06,\"backgroundId\":\"standard-master-v1\",\"chromeId\":\"standard-chrome-v1\"}",
  "```",
  "## 首尾页体系",
  "统一品牌材质、主色 #176B3A 与强调色 #F2B827；封面和结束页仅改变功能文案。",
  "## 标准页面体系",
  "目录和内容共享 #F7F8F3 背景、#176B3A 网格、标题位置、页码、边距、分隔线和背景 master。",
  "## 章节页体系",
  "章节号与标题位置固定，统一 #176B3A 背景和 #F7F8F3 标题。",
].join("\n\n");

function makeObservations(packets) {
  return {
    pages: packets.packets.map((packet) => ({
      slideNumber: packet.slideNumber,
      visuallyReviewed: true,
      usedColors: packet.pageSystem === "chapter"
        ? ["#176B3A", "#F7F8F3"]
        : ["#F7F8F3", "#176B3A", "#173527", "#5A8F68"],
      chartColorRoles: packet.pageClass === "content" ? ["主色", "辅助色", "强调色"] : [],
      title: { x: 0.06, y: 0.05, width: 0.88, height: 0.10, alignment: "left", fontSize: 30, fontWeight: 700, color: "#173527" },
      pageNumber: { x: 0.91, y: 0.93, format: "numeric", fontSize: 10, color: "#5A8F68" },
      footer: { x: 0.06, y: 0.93, height: 0.02, structure: "source-divider", fontSize: 9, color: "#5A8F68" },
      logo: { x: 0.06, y: 0.03, width: 0.08, height: 0.04, assetId: "brand-logo" },
      safeMargin: 0.06,
      backgroundId: "standard-master-v1",
      chromeId: "standard-chrome-v1",
    })),
  };
}

function initializeApprovedState(dir, count, packets, executionProfile = "standard") {
  const state = path.join(dir, "state.json");
  run("workflow-state.js", ["init", "--state", state, "--scope", "pdf-only", "--project", `fixture-${count}`]);
  for (const stage of ["type_approved", "narrative_approved", "storyboard_approved", "visual_direction_approved"]) {
    run("workflow-state.js", ["approve", "--state", state, "--stage", stage, "--evidence", `用户明确批准当前${stage}`]);
  }
  const pagesDir = path.join(dir, "pages");
  run("workflow-state.js", ["start-pdf", "--state", state, "--expected-pages", String(count), "--packets", packets, "--output-dir", pagesDir, "--execution-profile", executionProfile, "--evidence", "已批准视觉方向，开始完整PDF生产"]);
  return { state, pagesDir };
}

function testTerraStablePersistence(root) {
  const dir = path.join(root, "terra-stable");
  fs.mkdirSync(dir, { recursive: true });
  const packetsPath = path.join(dir, "packets.json");
  const packets = {
    generationPlan: {
      anchorBatches: [[1]],
      remainingQueue: [2, 3].map((slideNumber) => ({ slideNumber })),
    },
    packets: [1, 2, 3].map((slideNumber) => ({
      slideNumber,
      pageSystem: "standard",
      complexity: { level: "low" },
    })),
  };
  fs.writeFileSync(packetsPath, JSON.stringify(packets), "utf8");
  const { state } = initializeApprovedState(dir, 3, packetsPath, "terra-stable");
  const persisted = JSON.parse(fs.readFileSync(state, "utf8"));
  assert.strictEqual(persisted.artifacts.pdfProduction.executionProfile, "terra-stable");
  const resumed = run("validate-workflow-gate.js", ["--state", state, "--gate", "pdf-resume"]);
  assert.strictEqual(resumed.pdfProduction.completedPages, 0);
  const schedule = run("production-scheduler.js", ["--state", state, "--packets", packetsPath]);
  assert.strictEqual(schedule.policy.executionProfile, "terra-stable");
  assert.strictEqual(schedule.policy.imageGenInFlightLimit, 1);
  assert.strictEqual(schedule.policy.checkerBatchLimit, 1);
  assert.deepStrictEqual(schedule.policy.generationLines, ["imagegen_a"]);
  assert.strictEqual(schedule.assignments.some((item) => item.agent === "imagegen_b"), false);
  return {
    executionProfile: schedule.policy.executionProfile,
    imageGenInFlightLimit: schedule.policy.imageGenInFlightLimit,
    checkerBatchLimit: schedule.policy.checkerBatchLimit,
  };
}

function benchmark(count, root) {
  const started = Date.now();
  const dir = path.join(root, String(count));
  fs.mkdirSync(dir, { recursive: true });
  const storyboardPath = path.join(dir, "storyboard.md");
  const visualPath = path.join(dir, "visual.md");
  const packetsPath = path.join(dir, "packets.json");
  fs.writeFileSync(storyboardPath, storyboard(count), "utf8");
  fs.writeFileSync(visualPath, VISUAL_SPEC, "utf8");
  const packetBuildStarted = Date.now();
  const packetResult = run("build-imagegen-packets.js", ["--storyboard", storyboardPath, "--visual-spec", visualPath, "--output", packetsPath]);
  const packetBuildMs = Date.now() - packetBuildStarted;
  const packets = JSON.parse(fs.readFileSync(packetsPath, "utf8"));
  assert.strictEqual(packetResult.packetCount, count);
  assert.deepStrictEqual(Object.keys(packets.pageSystems).sort(), ["bookend", "chapter", "standard"]);
  assert.ok(packets.generationPlan.policy.maximumConcurrency <= 2);
  assert.strictEqual(packets.generationPlan.policy.childAgentLimit, 3);
  assert.strictEqual(packets.generationPlan.policy.imageGenAgentLimit, 2);
  assert.ok(packets.generationPlan.remainingQueue.every((item) => item.pageSystem));
  if (count >= 20) assert.ok(packets.packets.filter((packet) => packet.complexity.level === "high").length >= 2);

  const { state, pagesDir } = initializeApprovedState(dir, count, packetsPath);
  run("workflow-state.js", ["record-event", "--state", state, "--event", "visual-system-lock", "--duration-ms", "5", "--status", "complete"]);
  run("workflow-state.js", ["record-event", "--state", state, "--event", "packet-build", "--duration-ms", String(packetBuildMs), "--status", "complete"]);
  const source = path.join(dir, "generated.png");
  const geometryRecord = path.join(dir, "generated-geometry.json");
  fs.writeFileSync(source, makePng(1920, 1080));
  run("validate-generated-page.js", ["--image", source, "--min-width", "1600", "--min-height", "900", "--delivery-width", "1920", "--delivery-height", "1080", "--ratio", "16:9", "--ratio-tolerance", "0.005", "--record", geometryRecord]);
  for (const packet of packets.packets) {
    const concurrency = packet.complexity.level === "high" ? 1 : 2;
    run("workflow-state.js", [
      "record-page", "--state", state, "--slide", String(packet.slideNumber), "--image", source, "--geometry-record", geometryRecord,
      "--page-class", packet.pageClass, "--page-system", packet.pageSystem, "--started-at", new Date(Date.now() - 10).toISOString(),
      "--retries", "0", "--concurrency", String(concurrency), "--batch", `batch-${packet.slideNumber}`,
      "--agent", packet.slideNumber % 2 ? "imagegen_a" : "imagegen_b", "--attempt", "initial",
      "--evidence", "模拟ImageGen页面成功，仅用于脚本基准",
    ]);
    if (count === 5 && packet.slideNumber === 1) {
      runRejected("workflow-state.js", [
        "inspect-page", "--state", state, "--slide", "1", "--page-sha256", "stale-hash",
        "--status", "pass", "--agent", "checker", "--details", "旧版本检查",
        "--evidence", "应拒绝旧哈希",
      ], /stale/i);
    }
    run("workflow-state.js", [
      "inspect-page", "--state", state, "--slide", String(packet.slideNumber),
      "--page-sha256", sha256(source),
      "--status", "pass", "--agent", "checker", "--details", "当前页文案、边界与页面体系检查通过",
      "--evidence", "模拟逐页即时检查",
    ]);
  }
  const progressJson = path.join(dir, "progress.json");
  const progressMd = path.join(dir, "progress.md");
  const progress = run("pdf-production-status.js", ["--state", state, "--packets", packetsPath, "--json", progressJson, "--markdown", progressMd]);
  assert.strictEqual(progress.completed, count);
  assert.strictEqual(progress.percent, 100);
  assert.ok(fs.existsSync(path.join(pagesDir, "slide-001-v001.png")));
  assert.ok(!fs.existsSync(path.join(pagesDir, "slide-001.png")));
  const recordedProduction = JSON.parse(fs.readFileSync(state, "utf8")).artifacts.pdfProduction;
  const images = recordedProduction.pages
    .sort((left, right) => left.slideNumber - right.slideNumber)
    .map((page) => page.imagePath);
  assert.strictEqual(new Set(images).size, count);
  assert.strictEqual(fs.readdirSync(pagesDir).filter((name) => /\.(?:png|jpe?g)$/i.test(name)).length, count);
  const pdf = path.join(dir, `fixture-${count}.pdf`);
  const record = path.join(dir, "assembly.json");
  const assemblyStarted = Date.now();
  run("assemble-image-pdf.js", ["--output", pdf, "--record", record, "--width", "1920", "--height", "1080", "--ratio", "16:9", ...images]);
  run("workflow-state.js", ["record-event", "--state", state, "--event", "pdf-assembly", "--duration-ms", String(Date.now() - assemblyStarted), "--status", "complete"]);
  let reverseConsistencyFailures = null;
  if (count === 10) {
    const undeclaredVisualPath = path.join(dir, "visual-undeclared.md");
    fs.writeFileSync(undeclaredVisualPath, VISUAL_SPEC.replace("目录和内容共享 #F7F8F3", "目录和内容共享 #663399"), "utf8");
    const undeclaredPacketsPath = path.join(dir, "packets-undeclared.json");
    const rejected = spawnSync(process.execPath, [path.join(__dirname, "build-imagegen-packets.js"), "--storyboard", storyboardPath, "--visual-spec", undeclaredVisualPath, "--output", undeclaredPacketsPath], { encoding: "utf8", env: process.env });
    assert.notStrictEqual(rejected.status, 0);
    assert.match(rejected.stderr, /undeclared document colors/i);
  }
  run("workflow-state.js", ["record-pdf", "--state", state, "--pdf", pdf, "--assembly-record", record, "--evidence", "模拟完整PDF已组装"]);
  run("validate-workflow-gate.js", ["--state", state, "--gate", "pdf-completion"]);
  const performancePath = path.join(dir, "performance.json");
  const reportResult = run("pdf-performance-report.js", ["--state", state, "--output", performancePath]);
  const performance = JSON.parse(fs.readFileSync(performancePath, "utf8"));
  const assembly = JSON.parse(fs.readFileSync(record, "utf8"));
  assert.strictEqual(assembly.pageCount, count);
  let selectiveRevisionPreserved = null;
  if (count === 5) {
    const handoffState=path.join(dir,"handoff-state.json");
    fs.copyFileSync(state,handoffState);
    runRejected("workflow-state.js",["start-handoff","--state",handoffState,"--evidence","premature"],/pdf_approved/);
    run("workflow-state.js", ["mark-pdf-presented", "--state", handoffState, "--evidence", "测试中已呈现完整PDF"]);
    run("workflow-state.js", ["approve-pdf", "--state", handoffState, "--evidence", "批准这份PDF并打开工作台"]);
    run("validate-workflow-gate.js",["--state",handoffState,"--gate","selective-handoff"]);
    run("workflow-state.js",["start-handoff","--state",handoffState,"--evidence","开始工作台交接"]);
    const approved=JSON.parse(fs.readFileSync(handoffState,"utf8"));
    run("workflow-state.js",["record-workbench-opened","--state",handoffState,"--url","http://127.0.0.1:4317","--evidence","健康检查成功"]);
    run("workflow-state.js",["start-selective-import","--state",handoffState,"--quality","balanced","--evidence","提交获批PDF"]);
    const pluginResultPath=path.join(dir,"plugin-result.json");
    fs.writeFileSync(pluginResultPath,JSON.stringify({
      ok:true,url:"http://127.0.0.1:4317",
      pdf:{path:approved.artifacts.pdf.pdfPath,sha256:approved.artifacts.pdf.sha256},
      import:{status:"imported",quality:"balanced",pageCount:5,importedPages:5,failedPages:[],warnings:[],projectPath:path.join(dir,"project.json")}
    }),"utf8");
    run("workflow-state.js",["record-selective-import","--state",handoffState,"--result",pluginResultPath,"--evidence","五页按原顺序导入"]);
    run("workflow-state.js",["complete-handoff","--state",handoffState,"--evidence","交接完成"]);
    run("validate-workflow-gate.js",["--state",handoffState,"--gate","handoff-completion"]);
    assert.strictEqual(JSON.parse(fs.readFileSync(handoffState,"utf8")).currentStage,"handoff_complete");

    const failedState=path.join(dir,"failed-handoff-state.json");
    fs.copyFileSync(state,failedState);
    run("workflow-state.js", ["mark-pdf-presented", "--state", failedState, "--evidence", "测试中已呈现完整PDF"]);
    run("workflow-state.js", ["approve-pdf", "--state", failedState, "--evidence", "批准这份PDF并打开工作台"]);
    run("workflow-state.js",["start-handoff","--state",failedState,"--evidence","开始工作台交接"]);
    run("workflow-state.js",["record-handoff-failure","--state",failedState,"--step","health-check","--error","simulated failure","--retryable","true","--evidence","模拟工作台启动失败"]);
    run("validate-workflow-gate.js",["--state",failedState,"--gate","selective-handoff"]);
    run("workflow-state.js",["start-handoff","--state",failedState,"--evidence","重试同一哈希PDF"]);
    assert.strictEqual(JSON.parse(fs.readFileSync(failedState,"utf8")).currentStage,"selective_workbench_starting");

    const hashState=path.join(dir,"hash-change-state.json");
    fs.copyFileSync(state,hashState);
    run("workflow-state.js", ["mark-pdf-presented", "--state", hashState, "--evidence", "测试中已呈现完整PDF"]);
    run("workflow-state.js", ["approve-pdf", "--state", hashState, "--evidence", "批准这份PDF并打开工作台"]);
    const originalPdf=fs.readFileSync(pdf);
    fs.appendFileSync(pdf,Buffer.from("changed-after-approval"));
    runRejected("workflow-state.js",["start-handoff","--state",hashState,"--evidence","不应允许变化后的文件"],/hash no longer matches/i);
    fs.writeFileSync(pdf,originalPdf);

    run("workflow-state.js", ["mark-pdf-presented", "--state", state, "--evidence", "测试中已呈现完整PDF"]);
    run("workflow-state.js", ["reopen-pdf", "--state", state, "--slides", "4", "--evidence", "用户明确要求仅修改第4页"]);
    run("workflow-state.js", ["start-pdf", "--state", state, "--expected-pages", "5", "--packets", packetsPath, "--output-dir", pagesDir, "--evidence", "开始选择性修订"]);
    const resumed = run("validate-workflow-gate.js", ["--state", state, "--gate", "pdf-resume"]);
    selectiveRevisionPreserved = resumed.pdfProduction.completedPages;
    assert.strictEqual(selectiveRevisionPreserved, 4);
  }
  return {
    slides: count,
    overheadMs: Date.now() - started,
    assemblyPages: assembly.pageCount,
    targetMinutes: packets.performanceTarget.targetMinutes,
    averageRecordedPageMs: Math.round(performance.pageGenerationTotalMs / count),
    retryRate: performance.retries / count,
    scriptTargetMet: reportResult.targetMet,
    selectiveRevisionPreserved,
    reverseConsistencyFailures,
    imageGenCallsSimulated: true,
  };
}

function testAdaptiveAndFifty(root) {
  const dir = path.join(root, "adaptive");
  fs.mkdirSync(dir, { recursive: true });
  const packetsPath = path.join(dir, "packets.json");
  const packets = {
    packets: Array.from({ length: 50 }, (_, index) => ({
      slideNumber: index + 1,
      pageSystem: "standard",
      complexity: { level: "low" },
    })),
  };
  fs.writeFileSync(packetsPath, JSON.stringify(packets), "utf8");
  const { state } = initializeApprovedState(dir, 50, packetsPath);
  const source = path.join(dir, "generated.png");
  fs.writeFileSync(source, makePng());
  for (let slide = 1; slide <= 15; slide += 1) {
    run("workflow-state.js", ["record-page", "--state", state, "--slide", String(slide), "--image", source, "--page-class", "content", "--page-system", "standard", "--started-at", new Date(Date.now() - 60000).toISOString(), "--retries", slide === 8 ? "1" : "0", "--concurrency", "2", "--batch", `b-${slide}`, "--agent", slide % 2 ? "imagegen_a" : "imagegen_b", "--attempt", slide === 8 ? "retry" : "initial", "--evidence", "模拟完成页"]);
    run("workflow-state.js", ["inspect-page", "--state", state, "--slide", String(slide), "--page-sha256", sha256(source), "--status", "pass", "--agent", "checker", "--details", "模拟检查通过", "--evidence", "模拟逐页即时检查"]);
  }
  run("workflow-state.js", ["record-event", "--state", state, "--event", "batch-start", "--batch", "b-current", "--slides", "16,17", "--concurrency", "2", "--status", "active"]);
  const progress = run("pdf-production-status.js", ["--state", state, "--packets", packetsPath]);
  assert.strictEqual(progress.completed, 15);
  assert.strictEqual(progress.remaining, 35);
  assert.strictEqual(progress.percent, 30);
  assert.deepStrictEqual(progress.currentSlides, [16, 17]);
  run("validate-workflow-gate.js", ["--state", state, "--gate", "pdf-resume"]);
  run("workflow-state.js", ["record-event", "--state", state, "--event", "timeout", "--agent", "imagegen_b", "--slide", "16", "--duration-ms", "660001", "--has-progress", "false", "--status", "retry", "--details", "simulated"]);
  const degraded = run("pdf-production-status.js", ["--state", state, "--packets", packetsPath]);
  assert.strictEqual(degraded.scheduler.assignments.filter((item) => item.role === "imagegen").length, 1);
  assert.strictEqual(degraded.scheduler.assignments.find((item) => item.role === "imagegen").assignmentKind, "isolated-retry");
  run("workflow-state.js", ["record-page", "--state", state, "--slide", "16", "--image", source, "--page-class", "content", "--page-system", "standard", "--started-at", new Date(Date.now() - 60000).toISOString(), "--agent", "imagegen_b", "--attempt", "retry", "--evidence", "异常页面重试成功"]);
  const stableOne = run("pdf-production-status.js", ["--state", state, "--packets", packetsPath]);
  assert.strictEqual(stableOne.scheduler.policy.stableCompletions, 1);
  run("workflow-state.js", ["record-page", "--state", state, "--slide", "17", "--image", source, "--page-class", "content", "--page-system", "standard", "--started-at", new Date(Date.now() - 60000).toISOString(), "--agent", "imagegen_a", "--attempt", "initial", "--evidence", "后续页面正常完成"]);
  const recovered = run("pdf-production-status.js", ["--state", state, "--packets", packetsPath]);
  assert.strictEqual(recovered.scheduler.policy.schedulerMode, "dual-generation");
  assert.strictEqual(recovered.scheduler.assignments.filter((item) => item.role === "imagegen").length, 2);
  assert.strictEqual(recovered.scheduler.assignments.find((item) => item.assignmentKind === "recovery-probe").agent, "imagegen_b");
  return { progress: "15/50", percent: 30, degradedTo: 1, recoveredAfterTwoStable: 2, recoveryProbeLine: "imagegen_b", maximumImageGen: 2, resumePreserved: 15 };
}

function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "visual-first-pdf-test-"));
  try {
    const benchmarks = [5, 10, 20, 30].map((count) => benchmark(count, root));
    const adaptive = testAdaptiveAndFifty(root);
    const terraStable = testTerraStablePersistence(root);
    process.stdout.write(`${JSON.stringify({
      script: path.basename(__filename),
      fixtureRoot: root,
      benchmarks,
      adaptive,
      terraStable,
      note: "ImageGen service calls are simulated; timings measure local packet/state/progress/PDF overhead only and do not prove real ImageGen wall-clock targets.",
    }, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.stack || error}\n`);
    process.exitCode = 1;
  }
}

main();
