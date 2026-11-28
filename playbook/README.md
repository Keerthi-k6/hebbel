# Hands-off development playbook

This playbook records an experiment: building a small web game mostly with AI coding agents, while humans keep control of the risky decisions. It is written as the work happens, so the failures are recorded alongside the successes.

## What this is

A description of a working method, not a product. It covers how the agents are organised, what each one may and may not do, how work is checked, and what went wrong along the way.

- [Setup](setup.md): each piece of the system and why it exists.
- [Autonomy levels and gates](autonomy.md): what agents may do alone and what needs a person.
- [Failure log](failure-log.md): what went wrong, how it was caught, and the fix.
- [Metrics](metrics.md): numbers generated from the audit trail.
- [Sanitisation checklist](sanitise-checklist.md): the checks to run before anything here is shared.

## Who it is for

- Developers who want to try agent-driven development without giving up review and control.
- Team leads who want to know where the human gates should sit.
- Anyone who wants evidence, including failures, rather than a polished success story.

## How to reproduce

1. Read [setup.md](setup.md) and create the same pieces in your own repository: agent definitions, guard hooks, a task format, a CI command and an audit trail.
2. Adopt the levels in [autonomy.md](autonomy.md), or change them and write down why.
3. Run small, low-risk tasks first. For each task, record the checks that ran and what a human had to fix.
4. Keep the [failure log](failure-log.md) from the first day. Do not tidy it afterwards.
5. Generate [metrics](metrics.md) from the audit entries instead of writing them by hand.

## Status

Work in progress. Sections marked as later are placeholders until there is data.
