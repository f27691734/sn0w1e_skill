# security-audit

This fork of [Cloudflare's security-audit skill](https://github.com/cloudflare/security-audit-skill) offers two modes to coding agents.

| Mode | Claude Code command | Result |
| --- | --- | --- |
| Six-phase audit (六阶段审计) | `/security-audit audit <directory>` | A coverage ledger, verified records, and a report with any unresolved items. |
| Threat modeling (威胁建模) | `/security-audit threat <directory>` | One draft with assumptions marked, or suggested edits if a model already exists. |

## For humans

Start your agent outside the target repository to avoid loading its instructions and settings. After [installation](#install), enter one command in the agent chat. Replace `./repo` with the repository directory.

```text
/security-audit audit ./repo
/security-audit audit deep ./repo
/security-audit threat ./repo
```

`audit` defaults to `standard`. To choose a profile, put `quick`, `standard`, or `deep` before the directory. `threat` takes only the directory. Use `.` for the current directory, `./deep` for a directory named `deep`, and double quotes for paths with spaces, as in `/security-audit audit deep "./my project"`.

In Codex, use `$security-audit` in place of `/security-audit` with the same arguments. See [Command syntax](skills/security-audit/SKILL.md#command-syntax) for the full list.

**Run it in a container.** The skill reads code that you may not trust, with an agent that can run commands as you. It works in a normal harness session on your machine, but we expect you to run the agent in a disposable container or VM, for example Docker or Podman (Docker in WSL2 on Windows). This is trivial to port to [Cloudflare Containers](https://developers.cloudflare.com/containers/). Mount the repository read-only, give the agent one writable output directory, allow network access only to your model provider (the kit does not do this by default; see `Network` in [Running in a container](containers/README.md#network)), and do not mount your home directory. See [Running in a container](containers/README.md).

To install it, give your agent this README and ask it to install the skill (`For agents`, `Install`).

To contribute, read [CONTRIBUTING.md](CONTRIBUTING.md). To report a vulnerability in the skill, read [SECURITY.md](SECURITY.md).

## For agents

### Install

Clone the repository:

```bash
git clone https://github.com/f27691734/sn0w1e_skill.git ~/src/sn0w1e_skill
```

Copy the skill directory into the skills directory of your harness. Copy it, with links resolved, rather than linking to the clone: a skill that changes during an audit mixes two versions.

| Harness | Skills directory |
|---------|------------------|
| OpenCode | `~/.config/opencode/skills/` |
| Claude Code | `~/.claude/skills/` |
| Codex | `~/.codex/skills/` |
| Antigravity (`agy`) | `~/.gemini/config/skills/` |
| GitHub Copilot | `~/.copilot/skills/` (or `.github/skills/` per repository) |
| Pi / oh-my-pi (`omp`) | `~/.omp/agent/skills/` |

```bash
SKILLS=~/.config/opencode/skills   # the directory of your harness, from the table
mkdir -p "$SKILLS"
cp -rL ~/src/sn0w1e_skill/skills/security-audit "$SKILLS/"
ls "$SKILLS/security-audit/SKILL.md"   # check: the harness reads this file
```

In a container, copy the skill files into the image in the same way: `containers/Dockerfile` copies them.

If your harness version uses another directory, check its documentation; then start a new session and ask the agent which skills it has: `security-audit` must be in the list. To update, pull and copy again. The scripts need Node 18 or later and git; they have no other dependencies.

### Choose a mode

[SKILL.md](skills/security-audit/SKILL.md#operating-modes) defines the two modes. If the request is ambiguous, ask the user to choose before starting work. Loading the skill alone authorizes neither an audit nor a file write.

### Threat modeling

Follow [THREAT-MODEL.md](skills/security-audit/THREAT-MODEL.md#write-the-first-version). One agent reads the source without executing it. The only output file is the requested draft, by default `THREAT-MODEL.md` at the repository root. Mark assumptions for owner review. If a model exists, suggest revisions without overwriting it.

### Six-phase audit

An explicit security audit uses all six phases. The `quick`, `standard` (default), and `deep` profiles adjust coverage within this mode. The audit reads an existing threat model as input. The default output directory is `~/security-audit-skill/<repo-name>/run-<N>`.

This mode requires independent agents. Before launching them, explain the expected count, model, and time, then wait for approval. See [DELEGATION.md](skills/security-audit/DELEGATION.md). Running target code requires the [sandbox controls](skills/security-audit/SKILL.md#universal-execution-safety). Without them, do not execute target code or mark findings as confirmed.

1. **Reconnaissance** -- map architecture, trust boundaries, input surfaces, prior evidence, and deterministic coverage in `architecture.md` and `coverage-ledger.json`.
2. **Coverage-led hunting** -- assign isolated hunters from ledger units, record their checks, and use coverage critics to find gaps.
3. **Candidate validation** -- give every unique candidate to a fresh verifier that tries to disprove it.
4. **Structured output** -- write `confirmed`, `needs_validation`, and `rejected` records to `findings.json` and validate them against `report-schema.json`.
5. **Independent record verification** -- fresh agents verify final source claims. Material replacements receive another independent verifier.
6. **Target-neutral reporting** -- derive `REPORT.md`, `FINDINGS-DETAIL.md`, and `NEEDS-VALIDATION.md` from the verified records and coverage ledger.

The parent runs `validate-coverage-ledger.cjs` after creating the ledger and after each later ledger update. It runs `validate-findings.cjs` in Phase 4 and again after every Phase 5 replacement.

The verdicts are distinct: `confirmed` has a complete source trace and bounded observed result, `needs_validation` has an exact unresolved fact and no severity, and `rejected` records a disproved candidate.

Multiple runs against the same repo are additive. The skill uses prior ledgers and findings to target gaps, revalidate changed source, and carry forward current-source evidence without treating stale or unresolved work as covered.

### Enterprise standards in audit

All three audit profiles check [SC-ORG-01 through SC-ORG-10](skills/security-audit/SECURITY-STANDARDS.md) as part of the six phases. The commands and threat modeling workflow are unchanged. The same reviewers check assigned line ranges. The parent keeps redacted results in `standards-results.jsonl` and includes **企业安全规范检查** in `REPORT.md`, separate from vulnerability verdicts.

The [inventory](skills/security-audit/RECONNAISSANCE.md#standards-inventory) covers authorized files including comments, tests, configuration and scripts. Use a clean read-only target and an external output directory. The [final check](skills/security-audit/VALIDATION-AND-REPORTING.md#phase-4-write-and-validate-findingsjson) compares the inventory with the current snapshot, checks all ten decisions per range and reports gaps. A complete review can still contain deviations or unresolved questions.

### Files

| File | Purpose |
|------|---------|
| `SKILL.md` | Operating modes, core principles, platform terminology, six-phase setup and workflow, and audit anti-patterns |
| `RECONNAISSANCE.md` | Six-phase audit: Phase 1 reconnaissance prompts and synthesis instructions |
| `HUNTING.md` | Six-phase audit: Phase 2 orchestration, hunting methodology, and validation rules |
| `ATTACK-CLASSES.md` | Core, absent-control, wildcard, and obvious-things attack prompts |
| `MEMORY-SAFETY-AND-BINARY.md` | Memory-safety, binary, and kernel hunting classes for native targets |
| `AI-AND-LLM.md` | Prompt-injection, agent/tool, and output-handling hunting classes for LLM-backed targets |
| `WEB-PROTOCOL-AND-AUTH.md` | HTTP request-framing, cache, and authentication-protocol hunting classes for HTTP-protocol and auth targets |
| `CLIENT-SIDE.md` | DOM-injection, messaging-trust, UI-redress, and prototype-pollution hunting classes for client-side/browser targets |
| `SUPPLY-CHAIN-AND-RELEASE.md` | Dependency, CI, release, signing, update, plugin, and extension hunting classes |
| `CLOUD-AND-DEPLOYMENT.md` | IAM, infrastructure-as-code, container, serverless, ingress, and runtime-configuration hunting classes |
| `PROTOCOLS-RPC-AND-MESSAGING.md` | RPC, serialization, queue, broker, webhook, and streaming-protocol hunting classes |
| `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` | Shared resource, quota, queue, worker, and operator-spend hunting classes |
| `DATA-ISOLATION-AND-LIFECYCLE.md` | Tenant isolation, cache, search, export, backup, migration, deletion, and restore hunting classes |
| `DESKTOP-MOBILE-AND-LOCAL-IPC.md` | Native app, deep-link, webview, exported-component, helper, daemon, and local-IPC hunting classes |
| `VALIDATION-AND-REPORTING.md` | Phases 3–6 candidate validation, structured output, record verification, and reporting |
| `report-schema.json` | JSON schema for all three `findings.json` verdicts |
| `validate-findings.cjs` | Zero-dependency validator for `findings.json` in Phases 4 and 5 |
| `validate-findings.test.cjs` | Findings-validator tests and producer-compatible fixture checks |
| `validate-coverage-ledger.cjs` | Zero-dependency validator for `coverage-ledger.json` in Phases 1–5 |
| `validate-coverage-ledger.test.cjs` | Coverage-ledger validator tests |
| `safe-open.cjs` | Zero-dependency helper that both validators use to open an input file without following a link |
| `safe-open.test.cjs` | Safe-open helper tests, with simulated Windows and other platforms |
| `DELEGATION.md`, `delegate/run-agents.cjs` | Starting the agents when the harness cannot start subagents: what to tell the user, the limits of each agent, and a reference script for one harness. It asks the user first. |
| `THREAT-MODEL.md` | Format and rules of the threat model file in a reviewed repository, and how to write the first version |

## License

MIT -- see [LICENSE](LICENSE).
