---
name: "speckit-plan"
description: "Execute technical research and design to produce plan.md and supporting design artifacts."
---

# Plan Implementation

Produce `plan.md` and design artifacts under `specs/<NNN>-<name>/` from the confirmed feature specification.

## Steps

1. Resolve `FEATURE_DIR=specs/<segment>/`, `FEATURE_SPEC=FEATURE_DIR/spec.md`, and `IMPL_PLAN=FEATURE_DIR/plan.md` from the segment after the last `/` of `git branch --show-current`:
   - Stop and instruct the user to run `/speckit-worktree-create` when the segment fails to match `^[0-9]{3,}-`.
   - Stop and point to `/speckit-specify` when `FEATURE_SPEC` is missing.

2. **Initialize `IMPL_PLAN`**:
   - Read `FEATURE_SPEC`, `.specify/constitution.md`, each affected package's `packages/<pkg>/AGENTS.md` and `packages/<pkg>/docs/` (including downstream `workspace:*` dependents), `.specify/templates/plan-template.md`, `.specify/templates/research-template.md`, and existing `FEATURE_DIR/research.md` and `FEATURE_DIR/references/`.
   - Fill `Technical Context`, `Function Boundaries & Testability`, `Dependency Ownership`, and `Real-Device Verification Plan` (`--pkg <pkg>` when host/client/config/dependency behavior changes), marking unknowns as `NEEDS CLARIFICATION`.
   - Fill `Constitution Check` against `.specify/constitution.md` and every affected package's `AGENTS.md`. Stop when unjustified constitution violations exist.

3. **Phase 0: Research and technical clarification**:
   - Cache newly provided external docs or UI sources under `FEATURE_DIR/references/` and index them under `External References` in `FEATURE_DIR/research.md`. Follow `.specify/constitution.md` Principle V (Public References): commit only public URLs and repository-relative paths; for private or restricted sources, record sanitized summaries and omit private URLs.
   - Resolve technical unknowns, dependencies, and integration questions under `Technical Decisions` in `FEATURE_DIR/research.md` following `.specify/templates/research-template.md`.
   - Follow `speckit-clarify` rules for high-impact technical tradeoffs in architecture, interfaces, dependencies, or compatibility.
   - Write confirmed decisions back to `IMPL_PLAN` and `research.md`.

4. **Phase 1: Design**:
   - Create `data-model.md` with entities, fields, relationships, validation rules, and state transitions when data is involved.
   - Create interface specs under `contracts/` when the feature exposes external interfaces.
   - Create `quickstart.md` with runnable end-to-end validation steps, prerequisites, and expected outcomes.
   - Re-check `Constitution Check` after design completes.

5. Report `IMPL_PLAN` and generated design artifacts.
