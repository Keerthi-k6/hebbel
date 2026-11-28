# Review: <task id>

<!--
One file per task: ops/reviews/<task id>.md, which `npm run merge:dev <task id>` reads.
Each reviewer writes ONE section (reviewer or security-reviewer) to its own part file,
ops/reviews/<task id>.reviewer.md or ops/reviews/<task id>.security.md. The command
`node tools/ops/review.mjs combine <task id>` checks the parts and joins them into this
layout. Rules the merge script enforces:
- Reviewer names are exactly `reviewer` and `security-reviewer`, one section each.
- `commit` is the branch head (task/<task id>) that was reviewed. A later commit makes the review stale.
- Any finding tagged blocking refuses the merge, and so does a verdict other than pass.
- Write the blocking tag only on a real blocking finding, never in prose.
- Keep `commit:`, `verdict:` and the other field lines at the start of a line, once per section.
-->

## Review: reviewer

- task: <task id>
- reviewer: reviewer
- model: <model, for example opus>
- commit: <full 40-character sha of the branch head you reviewed>

### Findings

- [blocking|non-blocking] <file>:<line> <what is wrong, and the fix>
- none

- verdict: pass | block

## Review: security-reviewer

- task: <task id>
- reviewer: security-reviewer
- model: <model, for example opus>
- commit: <full 40-character sha of the branch head you reviewed>

### Findings

- [blocking|non-blocking] <file>:<line> <severity, what is wrong, and the fix>
- none

- verdict: pass | block
