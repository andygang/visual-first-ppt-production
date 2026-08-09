const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");

const root=path.resolve(__dirname,"..");
const skill=fs.readFileSync(path.join(root,"SKILL.md"),"utf8");
const version=fs.readFileSync(path.join(root,"VERSION"),"utf8").trim();

assert.equal(version,"4.5.0");
assert.match(skill,/Current version: `4\.5\.0`/);
assert.match(skill,/2 minutes for native PDF extraction/);
assert.match(skill,/valid strict UTF-8 with or without a BOM/);
assert.match(skill,/BOM absence alone is never an encoding defect/);
assert.match(skill,/one logical source registry and one hydrated content index/);
assert.match(skill,/Do not complete the full production index.*at this gate/);
assert.match(skill,/After narrative approval, reuse the same hydrated index/);
assert.match(skill,/Separate active processing from approval waiting/);
console.log("pre-production throughput contract passed");
