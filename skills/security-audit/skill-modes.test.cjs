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

test("audit retains twelve additional groups and five companion documents", () => {
  const classes = read("ATTACK-CLASSES.md");
  assert.equal(classes.match(/^\*\*More to check:/gm).length, 12);
  const companions = ["CLOUD-AND-DEPLOYMENT", "MEMORY-SAFETY-AND-BINARY", "PROTOCOLS-RPC-AND-MESSAGING",
    "RESOURCE-EXHAUSTION-AND-AVAILABILITY", "WEB-PROTOCOL-AND-AUTH"];
  assert.equal(classes.match(/^> \*\*/gm).length, companions.length);
  for (const name of companions) {
    assert.ok(classes.includes(name + ".md"));
    assert.doesNotMatch(read(name + ".md"), /\x60confirmed\x60|Cross-chain origin|Device identity lifecycle/);
  }
  const docs = [skill, classes, ...["RECONNAISSANCE", "HUNTING", "VALIDATION-AND-REPORTING"].map(name => read(name + ".md"))];
  for (const doc of docs) {
    assert.doesNotMatch(doc, /AI-AND-LLM|CLIENT-SIDE|SUPPLY-CHAIN-AND-RELEASE|DATA-ISOLATION-AND-LIFECYCLE|DESKTOP-MOBILE-AND-LOCAL-IPC|validation_plan|\x60confirmed\x60|method: "local"/);
    for (const block of doc.matchAll(/\x60{3}json\n([\s\S]*?)\n\x60{3}/g)) JSON.parse(block[1]);
  }
});
