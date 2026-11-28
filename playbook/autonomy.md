# Autonomy levels and gates

Each task carries an autonomy level and a risk label. Together they decide what an agent may do without a person.

## Levels

| Level | Meaning | Examples |
|---|---|---|
| L0 | Agent suggests, a person does the work | Choosing a hosting provider, spending decisions |
| L1 | Agent works on a branch and opens it for review. A person approves before it merges | Most feature and documentation tasks |
| L2 | Agent works, passes automated checks and independent review, and merges to the development branch without a person | Low-risk, well-tested changes |
| L3 | A person does it | Merges to the main branch, deploys, infrastructure, secrets, billing, data deletion |

## Risk labels

- Low: documentation, formatting, isolated code with tests.
- Medium: shared code, build or CI changes, dependency changes.
- High: security, data, money or anything hard to undo. High-risk work is never merged by an agent.

## Gates

A change moves forward only when every gate for its level has passed.

1. Scope gate: the diff touches only the files the task allows.
2. Check gate: the task's own checks pass, enforced by the stop hook.
3. CI gate: the full CI command passes on the branch head.
4. Review gate: an independent reviewer, with fresh context, finds no blocking issues. A separate security review runs for changes that need one.
5. Merge gate: the merge script confirms the previous gates and refuses the main branch outright.
6. Human gate: required for L3 work and for anything the reviewers escalate.

## Stop conditions for agents

An agent stops and asks for help when:

- Two check runs in a row fail.
- It has used about 70 percent of its turn budget.
- A contract or interface question is unclear.
- A needed change falls outside its allowed files.

## Overrides

A person can override any gate. Log every override, with the reason, in the audit entry and count it in the [metrics](metrics.md).

## Changing the levels

Raise a task type to a lower-oversight level only after the [failure log](failure-log.md) and metrics show a run of clean results. Lower it straight away after an escaped defect.
