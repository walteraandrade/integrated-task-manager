import type { Config } from "../config.ts";
import type { LinearPort } from "./port.ts";
import { createFixtureLinearPort } from "./fixture-adapter.ts";
import { createMcpLinearPort } from "./mcp-adapter.ts";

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

export const selectLinearPort = (config: Config): LinearPort => {
  if (config.linearMcpUrl) {
    return createMcpLinearPort({ url: config.linearMcpUrl });
  }
  return createFixtureLinearPort();
};

export const requireMcpLinearPort = (config: Config): LinearPort => {
  if (!config.linearMcpUrl) {
    throw new Error(
      "Linear MCP not configured: set LINEAR_MCP_URL to use the real adapter.",
    );
  }
  return createMcpLinearPort({ url: config.linearMcpUrl });
};
