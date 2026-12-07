---
name: phase5-advance
description: >-
  Track and resume v0.5 (Phase 5) development in Tree of Exile across sessions
  and quota resets. Activate whenever starting a session to continue Phase 5 work
  or whenever finishing any Phase 5 feature slice to record status, commits,
  verified test outputs, and the next concrete task in Phase 5 Advance.md.
---

# Phase 5 Advance Tracker

Maintains [Phase 5 Advance.md](../../../Phase%205%20Advance.md) at the repository
root as the single source of truth for `v0.5` progress across sessions, quota
limits, and long breaks. (Completed `v0.4` history lives in [Phase 4 Advance.md](../../../Phase%204%20Advance.md).)

## Rules

1. **Finish one feature completely before starting the next.** Do not start a
   new feature slice if remaining quota/context cannot take it cleanly through
   tests, documentation update, and commit/push.
2. **Power Report is deferred indefinitely.** Do not plan, modify, or expand
   Power Report features unless the user explicitly asks for them. If another
   feature unexpectedly depends on Power Report, stop and inform the user first.

## Workflow 1 — Resuming After a Break or Quota Limit

1. Read `Phase 5 Advance.md` in full before scanning the codebase.
2. Check the **Next Concrete Step** section and the **Master Checklist** to see
   what is done (`[x]`), in progress (`[~]`), or pending (`[ ]`).
3. Verify the git working tree (`git status -s`) matches the last recorded
   commit SHA in `Phase 5 Advance.md` and run `npm test` if returning after a
   long gap.
4. Pick up strictly from **Next Concrete Step**.

## Workflow 2 — Recording a Finished Feature

After a feature's implementation passes `npm run typecheck`, `npm run lint`, and
`npm test` (plus `npx vitest run scripts/check-golden.test.ts` or `npm run bench`
when applicable):

1. Update the **Status Banner** in `Phase 5 Advance.md` (latest version/commit,
   current baseline metrics).
2. Mark the feature `[x]` in the **Master Checklist**.
3. Append an entry under **Completed Features Log** with:
   - `### <Feature ID> — <Title> (YYYY-MM-DD)`
   - **Summary:** 2–4 concise bullets on what was built/fixed.
   - **Key Files:** clickable paths of touched/added files.
   - **Verification:** exact commands run and observed pass counts/metrics.
4. Update **Next Concrete Step** to point cleanly to the next `[ ]` feature slice
   (and list its immediate entry-point files so the next turn starts cold with
   zero wasted exploration).
5. Stage and commit the feature changes together with `Phase 5 Advance.md` and
   push to `origin/main`.
