"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");

const read = (file) => readFileSync(join(__dirname, file), "utf8");
const skill = read("SKILL.md");

test("the skill maps command arguments to a mode and an optional audit profile", () => {
  const hint = skill.match(/^argument-hint: "(.+)"$/m)?.[1];
  assert.equal(hint, "audit [quick|standard|deep] <directory> | threat <directory>");
  const commands = skill.split("## Command syntax")[1].split("\n## ")[0];
  assert.match(commands, /^\$ARGUMENTS$/m);
  const rows = [...commands.matchAll(/^\| `\/security-audit (.+?)` \| (.+?) \| (.+?) \|$/gm)];
  assert.deepEqual(rows.map(row => row.slice(1)).sort(), [
    ["audit <directory>", "Six-phase audit", "`standard`"],
    ["audit deep <directory>", "Six-phase audit", "`deep`"],
    ["audit standard <directory>", "Six-phase audit", "`standard`"],
    ["audit quick <directory>", "Six-phase audit", "`quick`"],
    ["threat <directory>", "Threat modeling", "None"],
  ].sort());
  const profiles = skill.split("### Run profiles and scope")[1].split("\n- ")[0];
  assert.match(profiles, /default is `standard`/);
});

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
