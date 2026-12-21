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

function summary(result) {
  const line = result.stdout.split("\n").find(s => s.startsWith("Standards coverage: "));
  assert.ok(line, result.stderr);
  return JSON.parse(line.slice("Standards coverage: ".length));
}

test("coverage counts a required independent review once per range and only credits effective lines after it", t => {
  const h = fixture(t, { "a.txt": "text\n".repeat(401), "b.txt": "last" });
  const rows = answer(h.plan());
  const block = rows[1];
  for (const rule of rules.slice(0, 2)) {
    block.checks[rule] = { status: "uncertain", basis: "缺少配置来源", deviations: [], missing: ["配置来源"] };
  }
  const unreviewed = h.validate(rows);
  assert.equal(unreviewed.status, 1);
  const partial = summary(unreviewed);
  assert.equal(partial.read_lines, 402);
  assert.equal(partial.completed_checks, 30);
  assert.equal(partial.required_reviews, 1);
  assert.equal(partial.completed_reviews, 0);
  assert.equal(partial.completed_lines, 2);
  assert.equal(partial.completed_files, 1);
  assert.equal(partial.missing_facts, 2);
  assert.deepEqual(partial.percent, { read: 100, decisions: 100, reviews: 0, effective: 0.49 });
  block.verified_by = "other";
  const final = summary(h.validate(rows));
  assert.equal(final.completed_files, 2);
  assert.equal(final.completed_reviews, 1);
  assert.equal(final.percent.effective, 100);
  delete rows[2].checks[rules[0]];
  const unfinished = summary(h.validate(rows));
  assert.equal(unfinished.completed_files, 1);
  assert.equal(unfinished.completed_lines, 401);
  assert.equal(unfinished.completed_checks, 29);
  assert.equal(unfinished.percent.decisions, 96.66);
});

test("zero denominators and unknown inventory never produce effective 100%", t => {
  const h = fixture(t, { "text": "line", "unknown": Buffer.from([0xff]) });
  const totals = summary(h.validate(answer(h.plan())));
  assert.equal(totals.percent.reviews, null);
  assert.equal(totals.percent.effective, null);
  assert.equal(totals.inventory_gaps, 1);
  const empty = fixture(t, { empty: "" });
  assert.deepEqual(summary(empty.validate(empty.plan())).percent,
    { read: null, decisions: null, reviews: null, effective: null });
});

test("placeholder bases cannot certify a range or hide its recorded deviations", t => {
  const h = fixture(t, { "a.txt": "one\ntwo" });
  const rows = answer(h.plan());
  const block = rows[1];
  block.verified_by = "other";
  block.checks[rules[0]].status = "fail";
  block.checks[rules[0]].deviations = [{ line: 2, fact: "PRIVATE-SENTINEL" }];
  for (const [i, basis] of ["同上。", "ＯＫ", " N/A ", "pass", "NOT_APPLICABLE",
    "通过", "无", "符合", "n.a.", "…"].entries()) block.checks[rules[i]].basis = basis;
  const result = h.validate(rows);
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE-SENTINEL/);
  const totals = summary(result);
  assert.equal(totals.quality.placeholder_checks, 10);
  assert.equal(totals.completed_checks, 0);
  assert.equal(totals.completed_files, 0);
  assert.equal(totals.completed_lines, 0);
  assert.equal(totals.deviations, 1);
  assert.equal(totals.fail, 1);
  assert.equal(totals.quality.samples[0].rule, "SC-ORG-01");
});

test("specific repeated reasons are sampled without creating violations or leaking text", t => {
  const h = fixture(t, { "doc.txt": "text" });
  const rows = answer(h.plan());
  const result = h.validate(rows);
  assert.equal(result.status, 0);
  const totals = summary(result);
  assert.equal(totals.quality.repeated_blocks, 1);
  assert.equal(totals.quality.placeholder_checks, 0);
  assert.equal(totals.deviations, 0);
  assert.equal(totals.percent.effective, 100);
  assert.doesNotMatch(result.stdout + result.stderr, /Only documentation/);
});

function statusFixture(t, profile = "standard", scope = []) {
  const h = fixture(t, { "doc.txt": "plain text" });
  const dir = path.dirname(h.ledger);
  const file = name => path.join(dir, name);
  const refs = { surface: "docs", boundary: "local", subsystem: "examples", attack_class: "ATTACK-CLASSES.md#Access control" };
  const { canonicalCoverageId } = require("./validate-coverage-ledger.cjs");
  const unit = {
    coverage_id: canonicalCoverageId(refs), canonical_refs: refs, surface: "Docs", boundary: "Local",
    subsystem: "Examples", attack_class: "Access control", starting_paths: ["doc.txt"],
    ordinary_attack_class_block: refs.attack_class, selected_companion_blocks: [], excluded_blocks: [],
    prior_status: "none", attempts: [], wave: 1, status: "covered", agent_id: "reader",
    reviewed_paths: ["doc.txt"], local_checks: [{ agent_id: "reader", reviewed_paths: ["doc.txt"],
      method: "source", invariant: "Document contains sample text", result: "Text only", artifact: null }],
    result_fingerprints: [], unresolved: [],
  };
  fs.writeFileSync(h.ledger, JSON.stringify([unit]));
  const flags = scope.flatMap(s => ["--scope", s]);
  const rows = answer(h.plan(...flags));
  function save() { fs.writeFileSync(file("standards-results.jsonl"), jsonl(rows)); }
  save();
  const metadata = file("run-metadata.json");
  fs.writeFileSync(metadata, JSON.stringify({ run_id: 1, repo: "demo", target: h.repo, profile, scope_paths: scope,
    execution_policy: "source-only", run_status: "in_progress", source_ref: "rev1" }));
  for (const name of ["REPORT.md", "FINDINGS-DETAIL.md", "NEEDS-VALIDATION.md", "architecture.md"]) {
    fs.writeFileSync(file(name), "# Demo\n");
  }
  const read = () => JSON.parse(fs.readFileSync(metadata, "utf8"));
  const run = (command, ...args) => spawnSync(process.execPath,
    [path.join(__dirname, "run-status.cjs"), command, dir, ...args], { encoding: "utf8", timeout: 10000 });
  const finish = () => run("finish", "--repo", h.repo, "--parent", "parent", ...flags);
  const start = run("start");
  assert.equal(start.status, 0, start.stderr);
  return { ...h, file, run, finish, rows, save, read, metadata, unit };
}

test("run status separates delivered work from quick, scoped and full coverage", t => {
  for (const [profile, scope, coverage] of [
    ["standard", [], "complete"], ["deep", [], "complete"], ["quick", [], "partial"],
    ["standard", ["doc.txt"], "partial"],
  ]) {
    const h = statusFixture(t, profile, scope);
    const initial = h.read();
    assert.equal(initial.run_status, "in_progress");
    assert.equal(initial.finished_at, null);
    const done = h.finish();
    assert.equal(done.status, 0, done.stderr);
    const data = h.read();
    assert.equal(data.run_status, "completed");
    assert.equal(data.coverage_status, coverage);
    assert.equal(data.source_ref, "rev1");
    assert.equal(data.started_at, initial.started_at);
    assert.ok(Date.parse(data.finished_at) >= Date.parse(initial.started_at));
    assert.equal(data.incomplete_reason, null);
    assert.equal(data.standards_summary.percent.effective, 100);
    assert.equal(data.standards_summary.quality.repeated_blocks, 1);
    assert.equal(h.run("incomplete", "interrupted").status, 1);
    assert.deepEqual(h.read(), data);
  }
});

test("interruption, missing artifacts, unfinished units and validation errors cannot claim completion", t => {
  const h = statusFixture(t);
  assert.equal(h.run("incomplete", "   ").status, 1);
  assert.equal(h.run("incomplete", "review interrupted").status, 0);
  assert.equal(h.read().incomplete_reason, "review interrupted");
  assert.ok(h.read().finished_at);
  for (const [change, reason] of [
    [a => fs.unlinkSync(a.file("architecture.md")), /architecture/],
    [a => fs.writeFileSync(a.file("REPORT.md"), "  "), /REPORT/],
    [a => fs.writeFileSync(a.findings, "{}"), /findings/],
    [a => fs.writeFileSync(a.ledger, "broken"), /ledger/],
    [a => fs.writeFileSync(a.ledger, JSON.stringify([{ ...a.unit, status: "planned", agent_id: null,
      local_checks: [], reviewed_paths: [] }])), /unfinished/],
    [a => { a.rows[1].checks[rules[0]].basis = "同上"; a.save(); }, /basis/],
  ]) {
    const a = statusFixture(t);
    change(a);
    assert.equal(a.finish().status, 1);
    assert.equal(a.read().run_status, "incomplete");
    assert.equal(a.read().coverage_status, "partial");
    assert.match(a.read().incomplete_reason, reason);
  }
});

test("mixed decisions retain separate report references for deviations and missing facts", t => {
  const h = statusFixture(t);
  h.rows[1].checks[rules[0]] = { status: "fail", basis: "Example documented",
    deviations: [{ line: 1, fact: "Example deviation" }], missing: ["Deployment context"] };
  h.save();
  const report = h.file("REPORT.md");
  fs.appendFileSync(report, "- [SC-ORG-01:2:D1] doc.txt line 1, example deviation\n");
  assert.equal(h.finish().status, 1);
  assert.equal(h.read().standards_summary.completed_lines, 0);
  assert.equal(h.read().standards_summary.quality.omitted_items, 1);
  h.rows[1].verified_by = "reviewer";
  h.save();
  assert.equal(h.finish().status, 1);
  assert.match(h.read().incomplete_reason, /REPORT/);
  assert.deepEqual(h.read().standards_summary.quality.samples.at(-1),
    { kind: "omitted_item", row: 2, rule: "SC-ORG-01", item: "M1" });
  fs.appendFileSync(report, "- [SC-ORG-01:2:M1] Deployment context missing\n");
  const done = h.finish();
  assert.equal(done.status, 0, done.stderr);
  assert.equal(h.read().run_status, "completed");
  assert.equal(h.read().incomplete_reason, null);
  assert.equal(h.read().standards_summary.quality.omitted_items, 0);
  assert.equal(h.read().standards_summary.deviations, 1);
  assert.equal(h.read().standards_summary.missing_facts, 1);
});

test("finish rejects duplicate and stale report references even after all omissions are fixed", t => {
  const h = statusFixture(t);
  h.rows[1].verified_by = "other";
  h.rows[1].checks[rules[0]] = { status: "uncertain", basis: "Missing context for this text",
    deviations: [], missing: ["Context"] };
  h.save();
  const entry = "- [SC-ORG-01:2:M1] Missing context\n";
  fs.appendFileSync(h.file("REPORT.md"), entry + entry + "- [SC-ORG-02:2:D1] Old entry\n");
  assert.equal(h.finish().status, 1);
  const { quality } = h.read().standards_summary;
  assert.equal(quality.omitted_items, 0);
  assert.equal(quality.unmatched_items, 2);
  fs.writeFileSync(h.file("REPORT.md"), entry);
  assert.equal(h.finish().status, 0);
});

test("finish cannot silently change the declared target or scope or reuse a stale summary", t => {
  const h = statusFixture(t, "standard", ["doc.txt"]);
  const initial = h.read();
  assert.equal(h.run("start").status, 1);
  assert.equal(h.run("finish", "--parent", "parent", "--repo", h.repo).status, 1);
  assert.equal(h.run("finish", "--parent", "parent", "--repo", path.dirname(h.repo),
    "--scope", "doc.txt").status, 1);
  assert.deepEqual(h.read(), initial);
  h.rows[1].checks[rules[0]].basis = "同上";
  h.save();
  assert.equal(h.finish().status, 1);
  assert.equal(h.read().standards_summary.quality.placeholder_checks, 1);
  h.write("doc.txt", "changed");
  assert.equal(h.finish().status, 1);
  assert.equal(h.read().standards_summary, null);
  assert.match(h.read().incomplete_reason, /stale/);
});

test("an empty ledger or documented unresolved work keeps delivered coverage partial", t => {
  for (const status of ["empty", "blocked", "deferred", "out_of_scope"]) {
    const h = statusFixture(t);
    const unit = { ...h.unit, status, unresolved: ["Document not available"] };
    if (status !== "blocked") Object.assign(unit, { agent_id: null, reviewed_paths: [], local_checks: [] });
    fs.writeFileSync(h.ledger, JSON.stringify(status === "empty" ? [] : [unit]));
    const done = h.finish();
    assert.equal(done.status, 0, done.stderr);
    assert.equal(h.read().run_status, "completed");
    assert.equal(h.read().coverage_status, "partial");
  }
});

test("reject metadata links and duplicate keys without changing the original file", t => {
  const h = statusFixture(t);
  const original = fs.readFileSync(h.metadata, "utf8");
  const malformed = '{"run_id":2,' + original.slice(1);
  fs.writeFileSync(h.metadata, malformed);
  assert.equal(h.run("incomplete", "interrupted").status, 1);
  assert.equal(fs.readFileSync(h.metadata, "utf8"), malformed);
  if (process.platform === "win32") return;
  fs.unlinkSync(h.metadata);
  const copy = h.file("copy.json");
  fs.writeFileSync(copy, original);
  fs.symlinkSync(copy, h.metadata);
  assert.equal(h.finish().status, 1);
  assert.equal(fs.readFileSync(copy, "utf8"), original);
  assert.ok(fs.lstatSync(h.metadata).isSymbolicLink());
});
