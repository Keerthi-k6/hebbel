# Security findings: format and rules

Each audit command writes one file here: `ops/security/<YYYY-MM-DD>-<tool>.md`. Decision and schedule: [ADR-015](../../docs/architecture/adr/015-isolation-and-security-audit.md). Threats: [`04-threat-model.md`](../../docs/architecture/04-threat-model.md).

| Command (run in `app/`, inside the dev container) | Tool name in the file | Writes |
|---|---|---|
| `npm run audit:static` | `semgrep` | `<date>-semgrep.md` |
| `npm run audit:dast -- <url>` | `zap` | `<date>-zap.md` |
| `npm run audit:headers -- <url>` | `headers` | `<date>-headers.md` |
| `npm run audit:licences` | `licences` | `<date>-licences.md` |

## The high-blocks-main rule

An open finding of severity `high` or `critical` blocks a merge to `main`. The owner clears it one of three ways, by editing its status: `fixed` (with the fix in the notes), `accepted` (a reason and the owner's name), or `false-positive` (a reason). Medium and low findings are tracked, not blocking, and are reviewed before launch.

Each file starts with a line `blocks merge to main: yes` or `no`. Check it before you ask for a merge. The command exits 2 when a high finding is open, 1 when the tool itself failed, 0 otherwise.

## File layout

```
# Security audit: <tool>, <date>

- tool: name and version
- target: URL or the folders scanned
- findings: total and count per severity
- blocks merge to main: yes or no

## Findings
| Severity | Finding | Location | Fix | Status |

## Notes
```

## Columns

- **Severity**: `critical`, `high`, `medium`, `low` or `info`. Semgrep rules carry their own severity; ZAP risk levels map high, medium, low, informational.
- **Finding**: what is wrong, short.
- **Location**: `file:line`, a URL, or `package@version`.
- **Fix**: what to change.
- **Status**: `open` (default), `fixed`, `accepted` or `false-positive`.

## Triage

Edit the Status cell by hand. If the command runs again on the same day, it keeps the status of any finding with the same title and location. On a later day it writes a new file, so carry statuses over by hand or note the earlier file in Notes.

A failed run writes nothing: a missing tool or an unreachable URL stops with a message and leaves no file, so an empty findings table always means "scanned, found nothing".
