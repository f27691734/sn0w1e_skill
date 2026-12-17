"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");

const read = (file) => readFileSync(join(__dirname, file), "utf8");
const skill = read("SKILL.md");

test("the installed skill advertises and offers only the two supported modes", () => {
  const description = skill.match(/^description: (.+)$/m)[1];
  const modes = skill.split("## Operating modes")[1].split("\n## ")[0];
  const labels = [...modes.matchAll(/^- \*\*([^*]+)\*\*/gm)].map(match => match[1]);
  assert.deepEqual(labels, ["Six-phase audit (六阶段审计)", "Threat modeling (威胁建模)"]);
  for (const label of labels) assert.ok(description.includes(label));
  assert.match(modes, /\(THREAT-MODEL\.md(?:#write-the-first-version)?\)/);
  assert.match(modes, /Six-phase audit workflow/);
});

test("agent entry points do not route to other reviews or the old planner", () => {
  const obsolete = /\b(?:guidance mode|full audit mode|(?:unit|diff)[ -]review|advise\.cjs|plan-units\.cjs)\b/i;
  for (const file of [
    "SKILL.md", "THREAT-MODEL.md", "DELEGATION.md", "RECONNAISSANCE.md",
    "HUNTING.md", "VALIDATION-AND-REPORTING.md",
  ]) {
    assert.equal(read(file).match(obsolete)?.[0], undefined, file);
  }
});
