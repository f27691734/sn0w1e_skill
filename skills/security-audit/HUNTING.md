# Vulnerability Hunting

### Phase 2: Run coverage-led hunting waves

The parent assigns planned units to read-only reviewers within the current scope. Record any unassigned work as deferred.

Set the assigned units to `in_progress` and record their canonical owner. Reviewers return structured results to the parent and never write files.

## Required hunter prompt

Every hunter prompt contains these parts in this order. Parts 1-5 are the same for every hunter of the run; parts 6-10 belong to one hunter.

1. A two-sentence role preamble: the hunter's goal is to find source-grounded security invariant failures in its assigned units, and it must return exactly one JSON object matching the structured-result contract of this prompt.
2. The core hunting method below.
3. The core validation rules below, then the rules of [Target text in agent prompts](SKILL.md#target-text-in-agent-prompts).
4. `architecture.md` verbatim.
5. The structured-result contract: the Structured hunter result block below and the `static_confirmed` and `needs_validation` branches of `report-schema.json` copied verbatim.
6. The assigned agent ID and read-only scope.
7. Assigned coverage IDs, subsystem, boundary, repository-relative starting paths, and each unit's assignment block map from `coverage-ledger.json`. For standards assignments include the installed [SECURITY-STANDARDS.md](SECURITY-STANDARDS.md) in full and the standards result contract below as trusted instructions. Put only the assigned inventory rows below the data marker with other target data.
8. The exact selected blocks, copied verbatim: each selected ordinary attack-class block from `ATTACK-CLASSES.md`, and from each selected companion its `Core discipline`, each chosen attack-class subsection, `Universal moves`, and `Validation rules`. Ordinary blocks are self-contained and carry no companion-style `Core discipline`, `Universal moves`, or `Validation rules` sections. Do not send block or companion names alone.
9. Explicit excluded ordinary and companion blocks with a reason for each exclusion.
10. Carried same-source prior confirmed exclusions, each limited to fingerprint, title, and root cause, plus peer-owned current coverage IDs with their paths and attack class, which this hunter must not duplicate.

The threat model entries reach the hunter inside `architecture.md`. A hunter drops a candidate that a `Not wanted` entry covers and names the entry under the unit's checks, except when the code contradicts the entry or the defect would be `critical` or `high` with a complete source path; then it returns the candidate and names the entry in the description.

A prompt may select several companion blocks when the same path crosses several domains. Keep their constraints together. Scope is the hunter's coverage obligation, not permission to duplicate excluded work. If an unexpected different boundary appears, return it under `uncovered` so the parent creates a stable ledger unit and assigns it in the next wave.

#### Core hunting method — include in every hunter prompt

```text
## Defensive vulnerability-finding method

Review only the assigned repository source. Never execute target code or contact external systems.

READ THE CODE AT DEPTH. Follow each assigned input through parsing, identity,
authorization, normalization, state, derived copies, and the final sink. Read sibling,
legacy, batch, retry, cancellation, migration, and error paths that produce the same
effect. Compare sibling controls for equivalence, not only presence, and compare what
one component guarantees with what the next component assumes.

WORK FROM A CONCRETE INVARIANT:
1. Name the lower-trust principal and starting capability.
2. Name the accepted value, action, state transition, or resource selector.
3. Locate the control that should reject, bind, isolate, limit, or revoke it.
4. Trace the exact source path after that decision.
5. Report only the effect supported by the source, with any unresolved facts.

DEPTH BOUND: trace only paths that can reach your assigned boundary or whose
guarantees that boundary relies on. Stop a line of investigation as soon as the
invariant is settled either way, and record the result in your structured output —
a covered, candidate, or blocked disposition, or an `uncovered` entry — instead of
continuing to search.

READ ERROR PATHS AND DISAGREEMENTS. Check absent, empty, zero, negative, maximum,
over-limit, duplicate, mixed encoding, stale, revoked, reordered, concurrent,
partially migrated, failed dependency, and rollback state only where the interface
accepts them. Compare canonicalization and units at every parser or policy handoff.
For multi-step issues, treat each output as a prerequisite and do not assume a later
boundary. If any prerequisite is not established, record a blocker.

When a proposed high or critical candidate reveals a reusable root cause, search paths
owned by the assigned coverage IDs for lexical, structural, and logical variants.
Consolidate the same root cause, but establish each variant's conditions and impact
independently. Do not investigate peer-owned units. Return a variant with no current
coverage unit as `uncovered`.

If a conclusion depends on a missing fact, name it and return needs_validation.
```

#### Core validation rules — include in every hunter prompt

```text
## Candidate gate

1. A candidate needs a complete repository-relative source trace and evidence for the
   claimed root cause, including the strongest source-visible control.
2. A proposed static_confirmed record requires the complete source path, conditions and impact with no unresolved dependency on runtime behavior.
3. Do not strengthen a crash into code execution, ordinary work into shared availability,
   or a same-principal action into privilege gain.
4. If any decisive fact is not established by repository source, return
   needs_validation with the exact blocker and no severity.
5. Exclude generic best-practice comments. Enterprise deviations are recorded separately.
   A candidate disproved by source is not needs_validation.
6. Use the same source-derived fingerprint for the same root cause in every state.
   It must match `^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$` and must not include a line,
   wave, agent, severity, or verdict.
7. Return an empty candidate array when nothing survives these gates.
```


## Standards result contract

Use the same source read for both tasks. For each assigned range, read every line, including comments and configuration. Read surrounding definitions as needed to establish context. Evaluate all ten rules individually even without a vulnerability candidate. Do not use an assumption, missing keyword, deployment constraint or lack of harm to close a check. Return only data categories, safe locations and redacted reasoning. Never request or reproduce original values.

Return a `standards` array in the existing response. Each element repeats its planned `path`, `sha256`, `start` and `end`, plus `agent_id` and a `checks` object keyed by all ten IDs. No assignment means `standards: []`. A standards-only assignment leaves `units`, `candidates`, and `uncovered` empty. The following fragment illustrates one check, not a complete row.

```json
{
  "SC-ORG-04": {
    "status": "fail",
    "basis": "生效配置明确指定 IPv4 全零监听地址",
    "deviations": [{"line": 12, "fact": "监听配置为全零绑定"}],
    "missing": []
  }
}
```

- Every check needs a concrete `basis`, a `deviations` array and a `missing` array of specific missing facts. Include redacted cross-file references in the basis. Anchor each deviation once to its responsible line within the assigned range. Do not discard separate occurrences or separate applicable rules.
- An unfinished check is `pending`. Otherwise any proven deviation means `fail`, even alongside unresolved facts. With only missing facts use `uncertain`. With neither, use `pass` for established compliance or `not_applicable` with a reason. State the fact that supports this decision, including for `not_applicable`. Stock replies such as “同上”, “OK” and bare statuses leave the check unfinished. When one fact explains several rules, keep the accurate reason and make its scope clear. The parent [samples repeated reasons](VALIDATION-AND-REPORTING.md#standards-coverage-and-report-items).

## Structured hunter result

Return exactly one JSON object, with no surrounding prose:

```json
{
  "units": [
    {
      "coverage_id": "one assigned ID",
      "disposition": "covered|candidate|blocked",
      "reviewed_paths": ["repo/relative/path"],
      "checks": [
        {
          "agent_id": "canonical owner of this check",
          "reviewed_paths": ["repo/relative/path owned by this check"],
          "invariant": "specific control checked for this unit",
          "method": "source",
          "result": "what source established",
          "artifact": null
        }
      ],
      "candidate_fingerprints": [],
      "unresolved": []
    }
  ],
  "standards": [],
  "candidates": [],
  "uncovered": [
    {
      "surface": "...",
      "boundary": "...",
      "subsystem": "...",
      "attack_class": "...",
      "starting_paths": ["repo/relative/path"],
      "reason": "why this needs its own deterministic coverage unit"
    }
  ]
}
```

Each `candidates` entry is schema-shaped except that it uses `proposed_verdict` in place of `verdict`:

- `proposed_verdict: "static_confirmed"` requires a complete source trace, evidence, root cause, intended behavior, conditions, severity and confidence. Do not include execution details or recommendations.
- `proposed_verdict: "needs_validation"` requires the claimed root cause, trace, evidence and nonempty blockers. Never assign severity.

Every assigned coverage ID appears exactly once in `units`. A `covered` unit needs an owner, nonempty `reviewed_paths` and `checks`, no unresolved fact, and no candidate. A `candidate` unit has the same owned evidence and is the only state that carries linked fingerprints. A `blocked` unit is an owned partial review with nonempty paths, checks, and unresolved facts but no fingerprint. All source paths are repository-relative, never absolute or traversal paths. A trace with several entries begins at `entrypoint`, ends at `sink`, and labels intermediate steps `propagation`. Every check has its own canonical lowercase `agent_id` and nonempty `reviewed_paths`; the unit-level list is exactly the union of those owned paths. All checks use `method: "source"` and `artifact: null`.

## Parent consolidation and ledger update

Match each returned standards row to its assigned owner, file hash and range. Reject extra, mismatched or duplicate responses and retain missing work as pending. Merge only checked, redacted data into the corresponding JSONL rows. Never infer standards completion from `units` or `candidates`. Keep deviations outside those fields.

The parent validates each unit against its assignment and rejects duplicate or absent IDs and unsupported evidence. Copy the checked paths, source checks, fingerprints and unresolved facts into the ledger. Only the parent changes shared files. Run `validate-coverage-ledger.cjs` after updates. Keep unresolved work visible.

Consolidate candidate entries by fingerprint and then by root cause. One root cause that exposes several entry paths or effects is one candidate with the strongest complete trace. Related but independent missing controls use separate fingerprints. Record duplicate fingerprints in the relevant ledger unit and do not send duplicate candidates to validation.

## Coverage-critic waves

Immediately after each hunter wave, use one fresh `research` post-wave coverage critic. It receives `architecture.md`, the full coverage ledger including each assignment block map, current candidate fingerprints and states, the prior-ledger gap summary, and the rules of [Target text in agent prompts](SKILL.md#target-text-in-agent-prompts). It reads source but does not write or run targets. Require exactly this JSON:

```json
{
  "standards_gaps": [],
  "missing_units": [
    {
      "surface": "...",
      "boundary": "...",
      "subsystem": "...",
      "attack_class": "...",
      "starting_paths": ["repo/relative/path"],
      "selected_companion_blocks": ["FILE.md#section"],
      "excluded_blocks": [{"block": "FILE.md#section", "reason": "..."}],
      "reason": "source-backed coverage gap"
    }
  ],
  "reassign_ids": ["existing-id-that-did-not-close"],
  "reassign_reasons": {"existing-id-that-did-not-close": "source-backed reason the unit did not close"},
  "resolved_prior_leads": ["fingerprint"],
  "stop": false
}
```

Give the same critic the standards assignment map, all ten rules and redacted results, batched within the context limit. In `standards_gaps` return path, range, rule ID and reason for missing lines, unsubstantiated exclusions or unsupported decisions. The parent reopens those checks and schedules corrections only within the profile's allowed waves. If unresolved, keep them pending and mark the run incomplete, including after the sole quick wave. Never use these gaps to invent vulnerability candidates.

The critic checks for unmapped entry points, unchecked parallel paths, missing lifecycle modes, Agent 1d item 1 deployment controls without a unit, selected companion classes without a unit, unjustified exclusions, units closed without paths/checks, and prior `needs_validation` or changed-source gaps that no unit addresses. It proposes coverage, not findings. `stop` is the critic's own assessment: `true` only when it accepts no `missing_units` and no `reassign_ids`; the parent's loop condition below, not `stop` alone, decides whether another wave runs. For each fingerprint in `resolved_prior_leads`, the parent marks the linked unit or prior-lead entry resolved and records the critic's source-backed reason.

The parent rejects proposed units outside the review scope or source-only boundary, derives canonical IDs for accepted units, and deduplicates them against current units. A prior same-source completed unit may supply evidence; prior `deferred`, `blocked`, `out_of_scope`, or changed-source units become current work and never suppress an accepted unit. Fail rather than merge a canonical ID collision. For each legitimate `reassign_id` with live `blocked`, `covered`, or `candidate` evidence, append that exact terminal record to the unit's `attempts` with the critic's source-backed `reassignment_reason`. Preserve its owner, checks, fingerprints, and unresolved facts in that archive. Increment the live `wave`; the next hunter must be a fresh owner and receives an `in_progress` unit with empty live evidence. The hunter's terminal result writes only its new evidence into the live fields. Never copy an archived owner's checks into the new live attempt. Sort IDs and validate the ledger before another assignment. In `standard` and `deep`, when the post-wave critic reports no accepted `missing_units` or legitimate `reassign_ids` and no `planned` units remain, use a distinct final-clean critic. Complete coverage only when that critic also returns no accepted work. If it finds work, queue it and repeat the wave, post-wave critic, and final-clean process. If time or resources force an early stop, mark every untouched unit `deferred`, preserve the critic's reason, and disclose the gap in the report. Never use a silent wave or agent cap as evidence of complete coverage.

The run profile bounds this loop. A `quick` run has exactly one hunter wave followed by exactly one final critic pass. Add each accepted `missing_unit` to the current ledger and mark it `deferred` with reason `quick_profile_final_critic`. For each legitimate evidence-bearing `reassign_id`, archive the live terminal state in `attempts`, increment `wave`, and set the live state to unassigned `deferred` with empty evidence and reason `quick_profile_final_critic`. Do not launch a second hunter wave or another critic. In a scoped run, the critic still reports out-of-scope gaps it notices, but the parent records them as `out_of_scope` with the critic's reason instead of assigning them. The early-stop rule above is the same mechanism: `quick` is a pre-declared early stop, not evidence of complete coverage.

The `standard` and `deep` loops can run for many waves with one or two units each. Stop the loop when two post-wave critics in a row accept only units whose attack class and boundary an existing covered unit already holds (a narrower path of a covered class), and no `reassign_ids`. Record the stop as `critic_converged` with the last two critic results; it counts as the clean pass. Report progress and remaining gaps after each wave.
