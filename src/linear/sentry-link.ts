import type { RawLinearAttachment } from "./port.ts";

export type SentryRef = {
  readonly sentryLink: string;
  readonly sentryIssueId: string;
};

const isSentryHost = (host: string): boolean =>
  host === "sentry.io" || host.endsWith(".sentry.io");

const issueIdFromPath = (pathname: string): string | undefined => {
  const segments = pathname.split("/").filter((s) => s.length > 0);
  const issuesIdx = segments.lastIndexOf("issues");
  if (issuesIdx === -1) return undefined;
  const candidate = segments[issuesIdx + 1];
  return candidate && /^\d+$/.test(candidate) ? candidate : undefined;
};

export const parseSentryLink = (url: string | undefined): SentryRef | undefined => {
  if (!url) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (!isSentryHost(parsed.hostname)) return undefined;
  const sentryIssueId = issueIdFromPath(parsed.pathname);
  if (!sentryIssueId) return undefined;
  return { sentryLink: url, sentryIssueId };
};

export const findSentryRef = (
  attachments: readonly RawLinearAttachment[],
): SentryRef | undefined => {
  for (const attachment of attachments) {
    const ref = parseSentryLink(attachment.url);
    if (ref) return ref;
  }
  return undefined;
};
