---
name: "speckit-specify"
description: "Explore context, cache external references, and create or update the feature specification."
---

# Specify Feature

Explore repository context, cache external references, and produce `specs/<NNN>-<name>/spec.md` and `research.md`.

## Steps

1. Resolve `FEATURE_DIR=specs/<segment>/` and `SPEC_FILE=FEATURE_DIR/spec.md` from the segment after the last `/` of `git branch --show-current`. Stop and instruct the user to run `/speckit-worktree-create` when the segment fails to match `^[0-9]{3,}-`.

2. **Explore and cache**:
   - Inspect relevant source files, root `docs/`, each affected package's `packages/<pkg>/AGENTS.md` and `packages/<pkg>/docs/`, downstream `workspace:*` dependents (e.g., `packages/lark-bridge` when `packages/meta-tools` changes), and `.specify/constitution.md`.
   - Initialize `FEATURE_DIR/research.md` from `.specify/templates/research-template.md` and record findings, constraints, and facts under `Repository Findings`.
   - Fetch user-provided external docs or UI sources such as Figma URLs, web docs, and screenshots into `FEATURE_DIR/references/` and index them under `External References` in `FEATURE_DIR/research.md`.
   - Follow `.specify/constitution.md` Principle V (Public References): commit only public URLs and repository-relative paths; for private or restricted sources, record sanitized summaries and omit private URLs.

3. **Write `SPEC_FILE`**:
   - Read `.specify/templates/spec-template.md` and preserve its section order and headings.
   - Fill `Affected Packages` with every involved package directory (e.g., `packages/<pkg>`) and `root` when repository-level files change.
   - Remove inapplicable optional sections.
   - Focus on WHAT and WHY at the user and business level.
   - Write testable functional requirements and measurable, technology-agnostic success criteria.
   - Record reasonable defaults in Assumptions.

4. **Clarify requirements**:
   - Follow `speckit-clarify` rules whenever material ambiguities arise in scope, behavior, or acceptance boundaries.
   - Update `SPEC_FILE` and `research.md` with each confirmed decision.

5. **Self-check**:
   - Verify that `SPEC_FILE` contains testable requirements, measurable success criteria, clear scope, and defined edge cases.
   - Fix any gaps or unresolved placeholders in place.

6. **Report and pause for confirmation**:
   - Provide `SPEC_FILE` and `FEATURE_DIR/research.md`.
   - Combine key content from both files into a concise, bulleted summary split into independent items. For each item, cover:
     - The problem or requirement; when the input reports a defect, include investigation findings (such as root cause or confirmed behavior) from `FEATURE_DIR/research.md`.
     - What to change (scope or target area) and why.
     - Expected behavior or approach outline (optional supplement when helpful; omit when redundant).
   - List notable assumptions or scope boundaries when applicable; omit otherwise.
   - Pause for user confirmation before proceeding to `/speckit-plan`.
