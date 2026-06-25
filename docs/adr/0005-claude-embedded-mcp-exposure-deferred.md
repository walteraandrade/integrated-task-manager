# Claude is embedded in the service; MCP-server exposure deferred

The product shape is a long-running local service with an embedded Claude (Agent SDK) agent, a persistent overlay store, a scheduler, and a local web UI for confirmations. The scheduled **Pass** forces a headless agent inside the service — there is no way around it — so the interactive deep-dive reuses that same embedded agent through a chat in the web UI. "The program is Claude-with-access" is satisfied by one agent living in the service.

We deliberately deferred exposing the overlay as an MCP server (so the user could drive it from their own Claude Code terminal with their existing skills). It is purely additive and easy to add later if terminal-driving is missed; keeping it out of v1 reduces surface.

Stack is intentionally **not** decided here — language, persistence engine, and web framework are left as implementation choices. This ADR records the *shape* (embedded agent + overlay + scheduler + web UI), not the technology.
