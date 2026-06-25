# Never auto-merge Signals on a weak match

Signal identity is layered. A strong match — the same Sentry issue id appearing in two Linear Issues' attachments — merges them into one Signal automatically. A weak match (title / culprit / stacktrace heuristic) is only *surfaced as a suggestion*; the human confirms before the merge happens. Items that match nothing become their own Signal and are shown as triage debt rather than hidden.

The obvious path would be to auto-dedup aggressively. We deliberately don't: a missed merge leaves two separate Signals (recoverable later), but a wrong merge fuses two different problems and hides a real bug behind one that was already dismissed. Recovering a wrong merge requires noticing it first, which defeats the point. So we bias every uncertain case toward keeping things separate.
