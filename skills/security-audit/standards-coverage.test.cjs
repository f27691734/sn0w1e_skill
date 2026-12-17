"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const validator = path.join(__dirname, "validate-coverage-ledger.cjs");
const rules = Array.from({ length: 10 }, (_, i) => "SC-ORG-" + String(i + 1).padStart(2, "0"));
const jsonl = rows => rows.map(row => JSON.stringify(row)).join("\n") + "\n";

function fixture(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "standards-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, "test tree");
  fs.mkdirSync(repo);
  const write = (name, text) => {
    const file = path.join(repo, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  for (const [name, text] of Object.entries(files)) write(name, text);
  const ledger = path.join(dir, "coverage-ledger.json");
  const findings = path.join(dir, "findings.json");
  const results = path.join(dir, "standards-results.jsonl");
  for (const file of [ledger, findings]) fs.writeFileSync(file, "[]");
  const run = (...args) => spawnSync(process.execPath, [validator, "--repo", repo, ...args],
    { encoding: "utf8", timeout: 10000 });
  const plan = (...args) => {
    const r = run("--standards-plan", ...args);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split("\n").map(row => JSON.parse(row));
  };
  const validate = (rows, ...args) => {
    fs.writeFileSync(results, typeof rows === "string" ? rows : jsonl(rows));
    return run(ledger, "--parent", "parent", "--standards", results, ...args);
  };
  return { repo, ledger, findings, write, plan, validate, run };
}

function answer(rows) {
  for (const row of rows.filter(row => row.start)) {
    row.agent_id = "reader";
    row.checks = Object.fromEntries(rules.map(id => [id, {
      status: "not_applicable", basis: "Only documentation in this range", deviations: [], missing: [],
    }]));
  }
  return rows;
}

test("all lines, hidden files, comments, CRLF, bare CR, empty files, UTF-8 and a final unterminated line", t => {
  const h = fixture(t, { ".git/config": "ignored", ".ci/a.txt": "", "示例 a.py": "# comment\r\n".repeat(400) + "\rlast" });
  const rows = h.plan();
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0].rules, rules);
  assert.equal(rows[1].empty, true);
  assert.deepEqual(rows.slice(2).map(r => [r.start, r.end]), [[1, 400], [401, 402]]);
  assert.ok(!jsonl(rows).includes("comment"));
  const partial = h.validate(rows);
  assert.equal(partial.status, 1);
  assert.match(partial.stdout, /"pending":20/);
  const ok = h.validate(answer(rows));
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /"completed_lines":402/);
  assert.match(ok.stdout, /"completed_checks":20/);
  delete rows[3].checks[rules[2]];
  const gap = h.validate(rows);
  assert.equal(gap.status, 1);
  assert.match(gap.stderr, /Standards row 4: SC-ORG-03 missing/);
  assert.match(gap.stdout, /"completed_files":0/);
  assert.match(gap.stdout, /"completed_lines":400/);
  assert.match(gap.stdout, /"completed_checks":19/);
});

test("scope is supplied independently, and changes of content, file list or policy invalidate coverage", t => {
  const h = fixture(t, { "app/a": "first", "app-extra/b": "second" });
  const args = ["--scope", "app"];
  const rows = answer(h.plan(...args));
  assert.equal(rows.length, 2);
  assert.equal(h.validate(rows, ...args).status, 0);
  rows[1].checks[rules[0]] = { status: "pass", basis: "输出前已替换成不可还原的固定遮蔽标记", deviations: [], missing: [] };
  assert.match(h.validate(rows, ...args).stdout, /"pass":1/);
  assert.equal(h.validate(rows).status, 1);
  assert.equal(h.run("--standards-plan", "--scope", "../other").status, 1);
  assert.equal(h.run("--standards-plan", "--scope", "absent").status, 1);
  const stale = structuredClone(rows);
  stale[0].policy_sha256 = "old";
  assert.equal(h.validate(stale, ...args).status, 1);
  h.write("app/a", "changed");
  assert.equal(h.validate(rows, ...args).status, 1);
  const current = answer(h.plan(...args));
  h.write("app/new", "new");
  assert.equal(h.validate(current, ...args).status, 1);
});

test("missing or duplicate rows, invalid owners, unknown rules, missing basis and pending checks fail closed", t => {
  const h = fixture(t, { a: "x" });
  const rows = answer(h.plan());
  assert.equal(h.run(h.ledger, "--findings", h.findings, "--parent", "parent").status, 1);
  assert.equal(h.validate(rows).status, 0);
  assert.equal(h.run(h.ledger, "--findings", h.findings, "--parent", "parent").status, 0);
  for (const edit of [
    r => r.pop(),
    r => r.push(r[1]),
    r => r[1].end++,
    r => { r[1].agent_id = "parent"; },
    r => { r[1].checks.extra = {}; },
    r => { r[1].checks[rules[0]].basis = ""; },
    r => { r[1].checks[rules[0]].status = "pending"; },
    r => { r[1].checks[rules[0]].status = "uncertain"; },
    r => { r[1].checks[rules[0]].status = "fail"; },
  ]) {
    const copy = structuredClone(rows);
    edit(copy);
    assert.equal(h.validate(copy).status, 1, edit.toString());
  }
  const duplicate = jsonl(rows).replace('"basis":', '"basis":"PRIVATE-SENTINEL","basis":');
  const bad = h.validate(duplicate);
  assert.equal(bad.status, 1);
  assert.doesNotMatch(bad.stderr + bad.stdout, /PRIVATE-SENTINEL/);
});

test("deviations survive unresolved facts and zero findings, with independent review and line anchors", t => {
  const h = fixture(t, { config: "line 1\nline 2" });
  const rows = answer(h.plan());
  const block = rows[1];
  block.checks["SC-ORG-08"] = {
    status: "fail", basis: "TLS 1.2 CBC exception leaves 3DES prohibited",
    deviations: [{ line: 1, fact: "TLS allows 3DES" }],
    missing: ["Separate non-protocol 3DES key distinctness is unknown"],
  };
  block.checks["SC-ORG-09"] = {
    status: "uncertain", basis: "version directive not resolved", deviations: [], missing: ["effective version range"],
  };
  for (const id of [undefined, "reader", "parent", "verifier"]) {
    block.verified_by = id;
    const r = h.validate(rows);
    assert.equal(r.status, id === "verifier" ? 0 : 1, r.stderr);
  }
  const ok = h.validate(rows, "--findings", h.findings);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /"deviations":1/);
  assert.match(ok.stdout, /"uncertain":1/);
  const check = block.checks["SC-ORG-08"];
  check.status = "pass";
  assert.equal(h.validate(rows).status, 1);
  check.status = "fail";
  check.deviations[0].fix = "obsolete field";
  assert.equal(h.validate(rows).status, 1);
  delete check.deviations[0].fix;
  check.deviations[0].line = 3;
  assert.equal(h.validate(rows).status, 1);
});

test("non-text needs classification, links never supply coverage, no empty 100% claim", t => {
  const h = fixture(t, { binary: Buffer.from([0, 1]), invalid: Buffer.from([255]), empty: "" });
  assert.equal(h.validate(h.plan()).status, 1);
  h.write("src", "ok");
  const rows = answer(h.plan());
  assert.equal(h.validate(rows).status, 1);
  for (const row of rows) if (row.classification) row.non_text_reason = "confirmed binary fixture";
  assert.equal(h.validate(rows).status, 0);
  if (process.platform !== "win32") {
    fs.symlinkSync("src", path.join(h.repo, "link"));
    const link = answer(h.plan("--scope", "link", "--scope", "src"));
    assert.ok(link.some(r => r.path === "link" && r.gap));
    assert.equal(h.validate(link, "--scope", "src", "--scope", "link").status, 1);
  }
});

test("all ten policy sections have decision guidance and preserve narrow exceptions", () => {
  const doc = fs.readFileSync(path.join(__dirname, "SECURITY-STANDARDS.md"), "utf8");
  const sections = doc.split(/^## (?=SC-ORG-)/m).slice(1);
  assert.deepEqual(sections.map(s => s.split(" ")[0]), rules);
  for (const section of sections) {
    for (const field of ["要求", "核实", "边界与补证"]) assert.ok(section.includes("**" + field + "**"));
  }
  for (const [index, phrase] of [
    [0, "下游可能过滤不能免责"], [1, "另核交付范围"], [2, "内网、访问限制不能代替加密"],
    [3, "不能从端口号推断监听地址"], [4, "不能仅凭名称判定随机源"], [5, "仅有注释不能证明"],
    [6, "标准算法的业务封装与私有算法"], [8, "实际启用或允许协商"], [9, "同时按 SC-ORG-01 独立判断"],
  ]) assert.ok(sections[index].includes(phrase), phrase);
  const crypto = sections[7];
  for (const phrase of ["TLS/SSH 禁用 3DES", "K1、K2、K3 两两不同", "非安全用途", "无输入碰撞风险",
    "RSA 的 MGF", "TLS 1.2 的 CBC 套件仅免于 CBC", "等于阈值本身不违规", "L ≥ 2048 且 N* ≥ 224",
    "RSA 2048、ECIES 224、DLIES 2048", "RSA 2048、DSA 2048、ECDSA 224", "ECDH | 224"]) {
    assert.ok(crypto.includes(phrase), phrase);
  }
});
