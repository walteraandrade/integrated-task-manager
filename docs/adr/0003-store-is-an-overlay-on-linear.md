# Our store is an overlay on Linear, not a parallel task list

Linear is the system of record for both streams: error issues are born there (Sentry/PostHog push them in), and external requests are registered there too — the delivery is always reported inside Linear. Our store holds only what Linear's free plan cannot represent: Signal grouping, Verdicts, enrichment, and attention/change tracking. Nothing lives permanently outside Linear.

The obvious alternative — own a task database and sync it to Linear — was rejected. Two systems of record for the same work invites drift and a sync problem we'd never fully win, and it duplicates what Linear already does well. By staying an overlay we keep Linear authoritative and limit our store to the triage/attention state that is genuinely missing. Consequence: anything the user wants to persist must map onto a Linear Issue (plus overlay), not onto a store-only entity.
