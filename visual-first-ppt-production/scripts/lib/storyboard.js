"use strict";

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, "\n");
}

function normalizeKey(value) {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function normalizeTemplateName(value) {
  return value
    .trim()
    .replace(/[（(]\s*(?:如适用|optional)\s*[）)]\s*$/i, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function isAbstractTemplateCode(value) {
  const normalized = value.trim();
  return /^(?:T|P|L)\s*[-_]?\s*\d+(?:\s|[｜|:：—–-]|$)/i.test(normalized)
    || /^模板\s*[-_]?\s*\d+(?:\s*[｜|].*)?$/.test(normalized);
}

function parseFields(sectionText) {
  const fields = new Map();
  for (const line of normalizeNewlines(sectionText).split("\n")) {
    const match = /^\s*-\s*([^：:]+)[：:]\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = normalizeKey(match[1]);
    if (!fields.has(key)) fields.set(key, match[2].trim());
  }
  return fields;
}

function fieldValue(fields, aliases) {
  for (const alias of aliases) {
    const value = fields.get(normalizeKey(alias));
    if (value !== undefined) return value;
  }
  return "";
}

function splitH2Sections(text) {
  const lines = normalizeNewlines(text).split("\n");
  const sections = [];
  let current = null;
  for (const line of lines) {
    const match = /^##\s+(.+?)\s*$/.exec(line);
    if (match) {
      if (current) sections.push(current);
      current = { name: match[1].trim(), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push(current);
  return sections.map((section) => ({
    name: section.name,
    text: section.lines.join("\n").trim(),
  }));
}

function sectionByNames(sections, names) {
  const normalizedNames = new Set(names.map(normalizeKey));
  return sections.find((section) => normalizedNames.has(normalizeKey(section.name))) || null;
}

function parseTemplates(documentText) {
  const lines = normalizeNewlines(documentText).split("\n");
  const start = lines.findIndex((line) => /^##\s+(shared page templates|共用页面模板|共享页面模板)\s*$/i.test(line.trim()));
  if (start < 0) {
    const emptyTemplates = new Map();
    emptyTemplates.issues = [];
    return emptyTemplates;
  }
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s+/.test(lines[index])) {
      end = index;
      break;
    }
  }

  const templates = new Map();
  templates.issues = [];
  let current = null;
  for (const line of lines.slice(start + 1, end)) {
    const header = /^###\s+(.+?)\s*$/.exec(line);
    if (header) {
      if (current) {
        current.text = current.lines.join("\n").trim();
        current.fields = parseFields(current.text);
        const key = normalizeTemplateName(current.name);
        if (templates.has(key)) templates.issues.push(`Duplicate semantic template name: ${current.name}`);
        else templates.set(key, current);
      }
      current = { name: header[1].trim(), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) {
    current.text = current.lines.join("\n").trim();
    current.fields = parseFields(current.text);
    const key = normalizeTemplateName(current.name);
    if (templates.has(key)) templates.issues.push(`Duplicate semantic template name: ${current.name}`);
    else templates.set(key, current);
  }
  return templates;
}

function parseStoryboard(documentText) {
  const text = normalizeNewlines(documentText);
  const matches = [...text.matchAll(/^#\s+Slide\s+(\d+)\s*(?:[｜|—–-]\s*)?(.*?)\s*$/gim)];
  const slides = matches.map((match, index) => {
    const start = match.index + match[0].length;
    const end = index + 1 < matches.length ? matches[index + 1].index : text.length;
    const body = text.slice(start, end).trim();
    const sections = splitH2Sections(body);
    const definition = sectionByNames(sections, ["页面定义", "Page definition"]);
    const wireframe = sectionByNames(sections, ["布局线框", "Layout wireframe"]);
    const finalCopy = sectionByNames(sections, ["页面最终文案", "Final on-slide copy", "Final copy"]);
    return {
      number: Number(match[1]),
      numberText: match[1],
      identifier: match[2].trim(),
      body,
      sections,
      definition,
      wireframe,
      finalCopy,
      definitionFields: parseFields(definition?.text || ""),
      finalCopyFields: parseFields(finalCopy?.text || ""),
    };
  });

  const firstSlideIndex = matches.length > 0 ? matches[0].index : text.length;
  const preamble = text.slice(0, firstSlideIndex);
  const totalMatch =
    /(?:总页数|总页面数|幻灯片总数|PPT页数)\s*[：:]\s*(\d+)/i.exec(preamble) ||
    /total\s+(?:slide|page)\s+count\s*[：:]\s*(\d+)/i.exec(preamble);
  return {
    text,
    preamble,
    declaredTotal: totalMatch ? Number(totalMatch[1]) : null,
    slides,
    templates: parseTemplates(preamble),
  };
}

function visibleCharacterCount(finalCopyText) {
  return normalizeNewlines(finalCopyText)
    .replace(/```[\s\S]*?```/g, "")
    .replace(/^\s*[-#]+\s*/gm, "")
    .replace(/^[^：:\n]{1,20}[：:]\s*/gm, "")
    .replace(/\s/g, "").length;
}

function pageClassFromSlide(slide) {
  const explicit = fieldValue(slide.definitionFields, ["页面类别", "页面类型", "Page class"]);
  const combined = `${explicit} ${slide.identifier}`;
  if (/封面|cover/i.test(combined)) return "cover";
  if (/目录|directory|agenda/i.test(combined)) return "directory";
  if (/章节|chapter|section divider/i.test(combined)) return "chapter";
  if (/结束|封底|closing|end page/i.test(combined)) return "closing";
  if (/特殊|special/i.test(combined)) return "special";
  return "content";
}

function templateNameFromSlide(slide) {
  const value = fieldValue(slide.definitionFields, ["页面模板", "Page template"]);
  return value ? value.replace(/[（(]\s*(?:如适用|optional)\s*[）)]\s*$/i, "").trim() : null;
}

function parseChapterReference(value) {
  const match = /^\s*(\d+)\s*[｜|:：—–-]\s*(.+?)\s*$/.exec(value || "");
  if (!match) return null;
  return {
    number: Number(match[1]),
    name: match[2].trim(),
    normalizedName: match[2].replace(/\s+/g, "").toLowerCase(),
  };
}

function parseDirectoryChapters(value) {
  return (value || "")
    .split(/[；;\n]+/)
    .map((item) => parseChapterReference(item))
    .filter(Boolean);
}

function validateStoryboardTopology(storyboard) {
  const errors = [];
  const slides = storyboard.slides || [];
  const classified = slides.map((slide) => ({ slide, pageClass: pageClassFromSlide(slide) }));
  const byClass = (pageClass) => classified.filter((item) => item.pageClass === pageClass);
  const covers = byClass("cover");
  const directories = byClass("directory");
  const chapters = byClass("chapter");
  const closings = byClass("closing");
  const contentSlides = classified.filter((item) => ["content", "special"].includes(item.pageClass));

  if (slides.length < 5) errors.push("A structured presentation requires at least five slides: cover, directory, chapter, content, and closing.");
  if (covers.length !== 1) errors.push(`Storyboard must contain exactly one cover page; found ${covers.length}.`);
  if (directories.length !== 1) errors.push(`Storyboard must contain exactly one directory page; found ${directories.length}.`);
  if (closings.length !== 1) errors.push(`Storyboard must contain exactly one closing page; found ${closings.length}.`);
  if (chapters.length < 1) errors.push("Storyboard must contain at least one chapter divider.");
  if (contentSlides.length < 1) errors.push("Storyboard must contain at least one content page.");
  if (classified[0]?.pageClass !== "cover") errors.push("Slide 01 must be the cover page.");
  if (classified[1]?.pageClass !== "directory") errors.push("Slide 02 must be the directory page immediately after the cover.");
  if (classified.at(-1)?.pageClass !== "closing") errors.push("The final slide must be the closing page.");

  const chapterRecords = [];
  let activeChapter = null;
  for (const { slide, pageClass } of classified) {
    if (pageClass === "chapter") {
      if (activeChapter && activeChapter.contentSlides.length === 0) {
        errors.push(`Chapter ${activeChapter.number} ${activeChapter.name} has no content page.`);
      }
      const numberValue = fieldValue(slide.definitionFields, ["章节编号", "Chapter number"]);
      const name = fieldValue(slide.definitionFields, ["章节名称", "Chapter name"]);
      const number = Number(numberValue);
      if (!Number.isInteger(number) || number < 1) errors.push(`Slide ${slide.number}: chapter page requires a positive integer 章节编号.`);
      if (!name) errors.push(`Slide ${slide.number}: chapter page requires 章节名称.`);
      activeChapter = {
        number,
        name,
        normalizedName: name.replace(/\s+/g, "").toLowerCase(),
        slideNumber: slide.number,
        contentSlides: [],
      };
      chapterRecords.push(activeChapter);
    } else if (["content", "special"].includes(pageClass)) {
      if (!activeChapter) {
        errors.push(`Slide ${slide.number}: content appears before the first chapter divider.`);
        continue;
      }
      const ownershipText = fieldValue(slide.definitionFields, ["所属章节", "Chapter"]);
      const ownership = parseChapterReference(ownershipText);
      if (!ownership) {
        errors.push(`Slide ${slide.number}: content page requires 所属章节 in the form 01｜章节名称.`);
      } else if (ownership.number !== activeChapter.number || ownership.normalizedName !== activeChapter.normalizedName) {
        errors.push(`Slide ${slide.number}: 所属章节 does not match the immediately preceding chapter ${String(activeChapter.number).padStart(2, "0")}｜${activeChapter.name}.`);
      }
      activeChapter.contentSlides.push(slide.number);
    }
  }
  if (activeChapter && activeChapter.contentSlides.length === 0) {
    errors.push(`Chapter ${activeChapter.number} ${activeChapter.name} has no content page.`);
  }

  chapterRecords.forEach((chapter, index) => {
    if (chapter.number !== index + 1) {
      errors.push(`Chapter on slide ${chapter.slideNumber}: expected sequential 章节编号 ${index + 1}, found ${chapter.number || "missing"}.`);
    }
    const firstContent = chapter.contentSlides[0];
    if (firstContent && firstContent !== chapter.slideNumber + 1) {
      errors.push(`Chapter on slide ${chapter.slideNumber} must immediately precede its first content page.`);
    }
  });

  const directorySlide = directories[0]?.slide;
  if (directorySlide) {
    const directoryValue = fieldValue(directorySlide.definitionFields, ["目录章节", "章节列表", "Directory chapters"]);
    const directoryRecords = parseDirectoryChapters(directoryValue);
    if (!directoryValue) {
      errors.push(`Slide ${directorySlide.number}: directory page requires 目录章节.`);
    } else if (directoryRecords.length !== chapterRecords.length) {
      errors.push(`Directory lists ${directoryRecords.length} chapter(s), but storyboard contains ${chapterRecords.length} chapter divider(s).`);
    }
    const count = Math.min(directoryRecords.length, chapterRecords.length);
    for (let index = 0; index < count; index += 1) {
      const directory = directoryRecords[index];
      const chapter = chapterRecords[index];
      if (directory.number !== chapter.number || directory.normalizedName !== chapter.normalizedName) {
        errors.push(`Directory chapter ${index + 1} does not exactly match chapter divider ${String(chapter.number).padStart(2, "0")}｜${chapter.name}.`);
      }
    }
  }

  return {
    errors,
    chapterRecords,
    counts: {
      cover: covers.length,
      directory: directories.length,
      chapter: chapters.length,
      content: contentSlides.length,
      closing: closings.length,
    },
  };
}

module.exports = {
  fieldValue,
  isAbstractTemplateCode,
  normalizeKey,
  normalizeNewlines,
  normalizeTemplateName,
  pageClassFromSlide,
  parseFields,
  parseStoryboard,
  sectionByNames,
  splitH2Sections,
  templateNameFromSlide,
  validateStoryboardTopology,
  visibleCharacterCount,
};
