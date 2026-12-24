---
read-when: Finding which doc in the docs folder covers a topic.
---

# Docs

The README is the short version. Everything longer lives here.

## For people using the tool

- [INSTALL.md](INSTALL.md): what you need, installing the command and the agent
  skill, running from the clone without installing, the per-review token,
  Markdown review, and removing a review or the tool.
- [CLI.md](CLI.md): every `lahe` command and flag, what a person says to their
  agent, and the files a review writes.
- [CONTRACTS.md](CONTRACTS.md): the numbered contracts between the reviewer, the
  tool, and the agent. What the tool guarantees, and what an agent must do.

## For people working on the tool

- [BULLETIN.md](BULLETIN.md): the task board. Append-only, newest first.
- [ongoing/PERFORMANCE.md](ongoing/PERFORMANCE.md): responsiveness, the hard
  rule. The size to build for, the hot paths, the rules, the large-review test
  and what is still over budget.
- [ongoing/VERIFICATION_SKILL.md](ongoing/VERIFICATION_SKILL.md): the
  verification skill (`skills/verify-lahe`), which drives a throwaway review as
  reviewer and agent and keeps proof, its cloud run and the weekly map check.
- [tests/index.html](tests/index.html): every test in the suite, what it claims,
  and the three gates. Regenerate it with `npm run docs:tests`.
- [features/20260818.01_release_readiness/04_progress_release_readiness.md](features/20260818.01_release_readiness/04_progress_release_readiness.md):
  the release-readiness progress record, which is where the current push toward
  a public release is tracked.

## Build history

`features/` holds the record of how the tool was built, folder per feature: the
brief, the architecture, the plan, the review rounds, and the notes each builder
left behind. It is history, not current documentation. It says what we set out
to build and why we chose what we chose, and it is not rewritten as the tool
changes. When it disagrees with the tool, the tool is right. The scripts kept there
were written for the tree of their day, and most will not start any more.

The living truth for how the tool works today is this repo's `README.md`,
[the Lahe skill](../skills/lahe/SKILL.md) for agent instructions, and
[CONTRACTS.md](CONTRACTS.md) for the review data format. Each `review.json` is
authored by `src/shared/review_format.js` and contains review data only.
