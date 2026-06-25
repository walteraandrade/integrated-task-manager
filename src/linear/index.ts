import type { Config } from "../config.ts";
import type { LinearPort } from "./port.ts";
import { createFixtureLinearPort } from "./fixture-adapter.ts";
import { createClaudeLinearPort } from "./claude-adapter.ts";
import { useClaudeCli } from "../agent/claude-cli.ts";

export type {
  CreatedIssue,
  IssueDraft,
  LinearPort,
  RawLinearAttachment,
  RawLinearIssue,
} from "./port.ts";
export type {
  FixtureLinearPort,
  RecordedAssignee,
  RecordedComment,
  RecordedCreate,
  RecordedStatus,
} from "./fixture-adapter.ts";

// ADR 0007: claude-cli adapter by default when `claude` is available; else the
// recording fixture (offline / tests / ITM_AGENT=stub).
export const selectLinearPort = (config: Config): LinearPort =>
  useClaudeCli(config) ? createClaudeLinearPort() : createFixtureLinearPort();
