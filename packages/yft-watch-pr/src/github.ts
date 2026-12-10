import type { PrCheckRun, PrComment, PrReview, PrReviewThread, PrSnapshot } from "./watcher.js";

export interface PrCoordinates {
  owner: string;
  repo: string;
  number: number;
  url: string;
}

export const PR_SNAPSHOT_GRAPHQL_QUERY = `
query WatchPrSnapshot($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      number
      url
      title
      state
      isDraft
      headRefOid
      headRefName
      baseRefName
      mergeable
      mergeStateStatus
      comments(last: 50) {
        nodes {
          id
          body
          createdAt
          url
          author {
            login
            __typename
          }
        }
      }
      reviews(last: 50) {
        nodes {
          id
          state
          body
          submittedAt
          url
          author {
            login
            __typename
          }
        }
      }
      reviewThreads(last: 50) {
        nodes {
          id
          isResolved
          isOutdated
          path
          line
          comments(last: 20) {
            nodes {
              id
              body
              createdAt
              url
              author {
                login
                __typename
              }
            }
          }
        }
      }
      commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              contexts(last: 100) {
                nodes {
                  __typename
                  ... on CheckRun {
                    name
                    status
                    conclusion
                    detailsUrl
                    checkSuite {
                      workflowRun {
                        workflow {
                          name
                        }
                      }
                    }
                  }
                  ... on StatusContext {
                    context
                    state
                    targetUrl
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
`.trim();

/**
 * Builds arguments for `gh pr view` to resolve PR coordinates.
 */
export function buildPrResolveArgs(prRef?: string): string[] {
  const base = ["pr", "view"];
  if (prRef) {
    base.push(prRef);
  }
  base.push("--json", "number,url");
  return base;
}

/**
 * Parses `gh pr view --json number,url` output into `PrCoordinates`.
 */
export function parsePrCoordinates(rawJson: string): PrCoordinates {
  const parsed = JSON.parse(rawJson) as { number?: unknown; url?: unknown };
  if (typeof parsed.number !== "number" || typeof parsed.url !== "string") {
    throw new Error("Unexpected response from `gh pr view`: missing number or url.");
  }

  const match = parsed.url.match(/\/([^/]+)\/([^/]+)\/pull\/\d+/);
  const owner = match?.[1];
  const repo = match?.[2];
  if (!owner || !repo) {
    throw new Error(`Could not extract owner/repo from PR URL: ${parsed.url}`);
  }

  return {
    owner,
    repo,
    number: parsed.number,
    url: parsed.url,
  };
}

/**
 * Builds arguments for `gh api graphql` to fetch a full PR snapshot.
 */
export function buildGraphqlSnapshotArgs(coords: PrCoordinates): string[] {
  return [
    "api",
    "graphql",
    "-f",
    `query=${PR_SNAPSHOT_GRAPHQL_QUERY}`,
    "-F",
    `owner=${coords.owner}`,
    "-F",
    `repo=${coords.repo}`,
    "-F",
    `number=${coords.number}`,
  ];
}

interface RawAuthor {
  login?: string;
  __typename?: string;
}

function parseAuthor(author: RawAuthor | null | undefined): { login: string; isBot: boolean } {
  const login = author?.login ?? "ghost";
  const isBot = author?.__typename === "Bot" || login.toLowerCase().endsWith("[bot]");
  return { login, isBot };
}

interface RawCommentNode {
  id: string;
  body: string;
  createdAt: string;
  url?: string | null;
  author?: RawAuthor | null;
}

function parseComment(node: RawCommentNode): PrComment {
  const { login, isBot } = parseAuthor(node.author);
  return {
    id: node.id,
    author: login,
    isBot,
    body: node.body,
    createdAt: node.createdAt,
    url: node.url ?? null,
  };
}

interface RawCheckNode {
  __typename?: string;
  name?: string;
  status?: string;
  conclusion?: string | null;
  detailsUrl?: string | null;
  checkSuite?: { workflowRun?: { workflow?: { name?: string } | null } | null } | null;
  context?: string;
  state?: string;
  targetUrl?: string | null;
}

function parseCheckNode(node: RawCheckNode): PrCheckRun | null {
  if (node.__typename === "CheckRun" && node.name) {
    return {
      name: node.name,
      status: node.status ?? "UNKNOWN",
      conclusion: node.conclusion ?? null,
      detailsUrl: node.detailsUrl ?? null,
      workflowName: node.checkSuite?.workflowRun?.workflow?.name ?? null,
    };
  }

  if (node.__typename === "StatusContext" && node.context) {
    const state = (node.state ?? "PENDING").toUpperCase();
    const status = state === "PENDING" ? "PENDING" : "COMPLETED";
    const conclusion = state === "PENDING" ? null : state;
    return {
      name: node.context,
      status,
      conclusion,
      detailsUrl: node.targetUrl ?? null,
      workflowName: null,
    };
  }

  return null;
}

/**
 * Parses the GraphQL JSON response from `gh api graphql` into a `PrSnapshot`.
 */
export function parseGraphqlPrResponse(rawJson: string): PrSnapshot {
  const parsed = JSON.parse(rawJson) as {
    data?: {
      repository?: {
        pullRequest?: {
          number: number;
          url: string;
          title: string;
          state: "OPEN" | "CLOSED" | "MERGED";
          isDraft: boolean;
          headRefOid: string;
          headRefName: string;
          baseRefName: string;
          mergeable: string;
          mergeStateStatus: string;
          comments?: { nodes?: RawCommentNode[] };
          reviews?: {
            nodes?: Array<{
              id: string;
              state: string;
              body: string;
              submittedAt: string;
              url?: string | null;
              author?: RawAuthor | null;
            }>;
          };
          reviewThreads?: {
            nodes?: Array<{
              id: string;
              isResolved: boolean;
              isOutdated: boolean;
              path?: string | null;
              line?: number | null;
              comments?: { nodes?: RawCommentNode[] };
            }>;
          };
          commits?: {
            nodes?: Array<{
              commit?: {
                statusCheckRollup?: {
                  contexts?: { nodes?: RawCheckNode[] };
                } | null;
              };
            }>;
          };
        } | null;
      } | null;
    };
  };

  const pr = parsed.data?.repository?.pullRequest;
  if (!pr) {
    throw new Error("Pull request not found in GitHub GraphQL response.");
  }

  const checkNodes = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes ?? [];
  const checks = checkNodes
    .map(parseCheckNode)
    .filter((check): check is PrCheckRun => check !== null);

  const reviewThreads: PrReviewThread[] = (pr.reviewThreads?.nodes ?? []).map((thread) => ({
    id: thread.id,
    isResolved: thread.isResolved,
    isOutdated: thread.isOutdated,
    path: thread.path ?? null,
    line: thread.line ?? null,
    comments: (thread.comments?.nodes ?? []).map(parseComment),
  }));

  const comments: PrComment[] = (pr.comments?.nodes ?? []).map(parseComment);

  const reviews: PrReview[] = (pr.reviews?.nodes ?? []).map((review) => {
    const { login, isBot } = parseAuthor(review.author);
    return {
      id: review.id,
      author: login,
      isBot,
      state: review.state,
      body: review.body,
      submittedAt: review.submittedAt,
      url: review.url ?? null,
    };
  });

  return {
    number: pr.number,
    url: pr.url,
    title: pr.title,
    state: pr.state,
    isDraft: pr.isDraft,
    headRefOid: pr.headRefOid,
    headRefName: pr.headRefName,
    baseRefName: pr.baseRefName,
    mergeable: pr.mergeable,
    mergeStateStatus: pr.mergeStateStatus,
    checks,
    reviewThreads,
    comments,
    reviews,
  };
}
