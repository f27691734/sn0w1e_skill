"use strict";

// Parent-only bookkeeping. Reuse the final validators and keep the reports read-only.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");
const ledger = require("./validate-coverage-ledger.cjs");
const findings = require("./validate-findings.cjs");
const standards = require("./standards-coverage.cjs");

const VERSION = "1.0";
const visible = s => typeof s === "string" && ledger.hasVisibleProse(s);
const read = file => ledger.readFileWithinLimit(file, false);

function readJson(file) {
  const text = read(file);
  ledger.preflightJsonText(text);
  return JSON.parse(text);
}

function save(file, data) {
  const temp = file + "." + randomUUID() + ".tmp";
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, JSON.stringify(data, null, 2) + "\n");
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
  } catch (err) {
    try { fs.unlinkSync(temp); } catch { /* keep original error */ }
    throw err;
  }
}

// Keep only identifiers from the report. Consume each identifier once.
function reportItems(report) {
  const keys = new Set();
  let duplicates = 0;
  for (const line of report.split(/\r\n?|\n/)) {
    const match = /^[-*][ \t]+\[(SC-ORG-\d{2}:\d+:[DM]\d+)\][ \t]+(.+)$/u.exec(line.trim());
    if (!match || !visible(match[2])) continue;
    if (keys.has(match[1])) duplicates++;
    else keys.add(match[1]);
  }
  const samples = [];
  let omitted = 0;
  return {
    onItem(row, rule, type, index) {
      const item = type + index;
      if (keys.delete(rule + ":" + row + ":" + item)) return;
      omitted++;
      if (samples.length < 100) samples.push({ kind: "omitted_item", row, rule, item });
    },
    reconcile(quality) {
      quality.omitted_items = omitted;
      quality.unmatched_items = keys.size + duplicates;
      quality.samples = quality.samples.concat(samples).slice(0, 100);
      return !omitted && !keys.size && !duplicates;
    },
  };
}

function finish(dir, meta, { repo, parent, scope }) {
  const errors = [];
  const file = name => path.join(dir, name);
  let partial = meta.profile === "quick" || scope.length > 0 || meta.scoped === true;
  let report = "";
  for (const name of ["architecture.md", "REPORT.md", "FINDINGS-DETAIL.md", "NEEDS-VALIDATION.md"]) {
    try {
      const text = read(file(name));
      if (!visible(text)) errors.push(name + " is empty");
      if (name === "REPORT.md") report = text;
    } catch {
      errors.push(name + " missing or unreadable");
    }
  }
  const opts = { repo, parent, scope, skill: __dirname, findings: file("findings.json"),
    standards: file("standards-results.jsonl") };
  if (findings.run(["--repo", repo, opts.findings])) errors.push("invalid findings.json");
  try {
    const units = readJson(file("coverage-ledger.json"));
    if (ledger.validateDocument(units, dir).length || ledger.crossChecks(units, opts).length) {
      errors.push("coverage ledger validation failed");
    } else {
      if (units.some(u => ["planned", "in_progress"].includes(u.status))) errors.push("unfinished ledger units");
      if (!units.length || units.some(u => u.unresolved.length)) partial = true;
    }
  } catch {
    errors.push("coverage ledger missing or unreadable");
  }

  try {
    const items = reportItems(report);
    const totals = standards.validate({ ...opts, onItem: items.onItem }, ledger);
    meta.standards_summary = totals;
    errors.push(...standards.completionErrors(totals));
    if (!items.reconcile(totals.quality)) errors.push("REPORT.md standards item mismatch");
  } catch {
    errors.push("standards-results.jsonl missing, invalid or stale");
  }

  if (errors.length) return errors.join(", ");
  meta.coverage_status = partial ? "partial" : "complete";
  return null;
}

function options(args, meta) {
  const opts = { scope: [] };
  for (let i = 0; i < args.length; i += 2) {
    const value = args[i + 1];
    if (!value) return null;
    if (args[i] === "--scope") opts.scope.push(value);
    else if (args[i] === "--repo" && !opts.repo) opts.repo = path.resolve(value);
    else if (args[i] === "--parent" && !opts.parent) opts.parent = value;
    else return null;
  }
  const paths = values => [...new Set(values)].sort();
  if (!opts.repo || !ledger.isSafeAgentId(opts.parent) ||
      path.resolve(meta.target) !== opts.repo ||
      !isDeepStrictEqual(paths(opts.scope), paths(meta.scope_paths))) return null;
  return opts;
}

function run([action, directory, ...args]) {
  if (!directory || !["start", "incomplete", "finish"].includes(action)) return 1;
  const dir = path.resolve(directory);
  const file = path.join(dir, "run-metadata.json");
  if (!fs.lstatSync(file).isFile()) return 1;
  const meta = readJson(file);
  if (!["standard", "quick", "deep"].includes(meta.profile) || meta.execution_policy !== "source-only" ||
      !visible(meta.repo) || !(visible(meta.run_id) || Number.isSafeInteger(meta.run_id)) ||
      !visible(meta.target) || !path.isAbsolute(meta.target) ||
      !(visible(meta.source_ref) || (meta.source_ref && typeof meta.source_ref === "object" &&
        !Array.isArray(meta.source_ref) && Object.keys(meta.source_ref).length)) ||
      (meta.scoped !== undefined && typeof meta.scoped !== "boolean") ||
      !Array.isArray(meta.scope_paths) || !meta.scope_paths.every(ledger.isSafeRelativePath) ||
      !["in_progress", "incomplete"].includes(meta.run_status)) return 1;

  if (action === "start") {
    if (args.length || meta.run_status !== "in_progress" || meta.started_at ||
        (meta.schema_version !== undefined && meta.schema_version !== VERSION)) return 1;
    meta.schema_version = VERSION;
    meta.started_at = new Date().toISOString();
  } else if (meta.schema_version !== VERSION || !visible(meta.started_at) ||
      !Number.isFinite(Date.parse(meta.started_at))) return 1;

  meta.coverage_status = "partial";
  meta.finished_at = null;
  meta.incomplete_reason = null;
  meta.standards_summary = null;
  if (action === "finish") {
    const opts = options(args, meta);
    if (!opts) return 1;
    meta.incomplete_reason = finish(dir, meta, opts);
  } else if (action === "incomplete") {
    if (args.length !== 1 || !visible(args[0]) || args[0].length > 1000 || /[\r\n]/.test(args[0])) return 1;
    meta.incomplete_reason = args[0].trim();
  }
  if (action !== "start") {
    meta.finished_at = new Date().toISOString();
    meta.run_status = meta.incomplete_reason ? "incomplete" : "completed";
  }
  save(file, meta);
  console.log(meta.run_status, meta.coverage_status);
  if (action === "finish" && meta.incomplete_reason) {
    console.error(meta.incomplete_reason);
    return 1;
  }
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = run(process.argv.slice(2));
  } catch {
    process.exitCode = 1;
  }
  if (process.exitCode) console.error("Check run-metadata.json, command arguments and delivery files.");
}
