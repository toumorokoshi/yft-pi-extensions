import { describe, expect, it } from "vitest";
import { parseGraphqlPrResponse, parsePrCoordinates } from "../src/github.js";

describe("parsePrCoordinates", () => {
  it("extracts owner, repo, number, and url from gh pr view output", () => {
    const coords = parsePrCoordinates(
      JSON.stringify({
        number: 77,
        url: "https://github.com/toumorokoshi/yft-pi-extensions/pull/77",
      }),
    );
    expect(coords).toEqual({
      owner: "toumorokoshi",
      repo: "yft-pi-extensions",
      number: 77,
      url: "https://github.com/toumorokoshi/yft-pi-extensions/pull/77",
    });
  });
});

describe("parseGraphqlPrResponse", () => {
  it("parses CheckRun, StatusContext, reviewThreads, comments, and reviews", () => {
    const raw = JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            number: 77,
            url: "https://github.com/toumorokoshi/yft-pi-extensions/pull/77",
            title: "Test PR",
            state: "OPEN",
            isDraft: false,
            headRefOid: "deadbeef",
            headRefName: "feat/test",
            baseRefName: "main",
            mergeable: "MERGEABLE",
            mergeStateStatus: "CLEAN",
            comments: {
              nodes: [
                {
                  id: "ic1",
                  body: "Looks good",
                  createdAt: "2026-12-10T00:00:00Z",
                  url: "https://github.com/...",
                  author: { login: "cursor", __typename: "Bot" },
                },
              ],
            },
            reviews: {
              nodes: [
                {
                  id: "r1",
                  state: "CHANGES_REQUESTED",
                  body: "Fix lint",
                  submittedAt: "2026-12-10T00:01:00Z",
                  url: null,
                  author: { login: "bob", __typename: "User" },
                },
              ],
            },
            reviewThreads: {
              nodes: [
                {
                  id: "rt1",
                  isResolved: false,
                  isOutdated: false,
                  path: "src/foo.ts",
                  line: 12,
                  comments: {
                    nodes: [
                      {
                        id: "rc1",
                        body: "Nit: rename this",
                        createdAt: "2026-12-10T00:02:00Z",
                        url: null,
                        author: { login: "bob", __typename: "User" },
                      },
                    ],
                  },
                },
              ],
            },
            commits: {
              nodes: [
                {
                  commit: {
                    statusCheckRollup: {
                      contexts: {
                        nodes: [
                          {
                            __typename: "CheckRun",
                            name: "unit-tests",
                            status: "COMPLETED",
                            conclusion: "FAILURE",
                            detailsUrl: "https://github.com/runs/1",
                            checkSuite: { workflowRun: { workflow: { name: "CI" } } },
                          },
                          {
                            __typename: "StatusContext",
                            context: "legacy/ci",
                            state: "PENDING",
                            targetUrl: "https://ci.example.com/1",
                          },
                        ],
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    });

    const snap = parseGraphqlPrResponse(raw);
    expect(snap.number).toBe(77);
    expect(snap.comments[0]?.isBot).toBe(true);
    expect(snap.reviews[0]?.state).toBe("CHANGES_REQUESTED");
    expect(snap.reviewThreads[0]?.path).toBe("src/foo.ts");
    expect(snap.checks).toEqual([
      {
        name: "unit-tests",
        status: "COMPLETED",
        conclusion: "FAILURE",
        detailsUrl: "https://github.com/runs/1",
        workflowName: "CI",
      },
      {
        name: "legacy/ci",
        status: "PENDING",
        conclusion: null,
        detailsUrl: "https://ci.example.com/1",
        workflowName: null,
      },
    ]);
  });
});
