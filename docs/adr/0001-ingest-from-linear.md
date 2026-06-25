# Ingest the error dump from Linear, not directly from Sentry/PostHog

Sentry and PostHog already push errors into Linear, which is the team's aggregation point and the system of record for issues we write decisions back to. We ingest the triage backlog from Linear and reach into Sentry/PostHog only on demand to enrich an item (following the Sentry deep-link in the Linear issue's attachments).

We rejected ingesting directly from Sentry/PostHog: it would duplicate Linear's aggregation role and force us to match origin signals back to Linear issues. Known limitation accepted: a PostHog-origin error has no PostHog id stored on the Linear issue (attachments link only to Sentry), so PostHog correlation is heuristic until the PostHog→Linear push is changed to carry the id/fingerprint.
