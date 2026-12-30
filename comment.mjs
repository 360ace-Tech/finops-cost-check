// Posts the cost check as ONE pull-request comment and keeps it up to date (docs/development/PR-COST-CHECK.md section 5). Usage: node comment.mjs <comment.md>
// Reads the job's GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL, GITHUB_EVENT_PATH and GITHUB_REF. Never fails the job: every problem ends in a notice or warning and exit 0,
// because the check is advice (the Job Summary already has the comment). Finds its own comment by the hidden marker AND the author github-actions[bot], so it never edits a person's.
import { readFileSync } from "node:fs";

const MARKER = "<!-- 360ace-finops-cost-check -->"; // src/lib/cost-check/comment.ts STICKY_MARKER; a test keeps the two equal
const MAX_BODY = 65_000; // GitHub refuses more than 65,536 characters
const BOT = "github-actions[bot]";
const env = process.env;
const say = (level, text) => console.log(`::${level}::${text.replace(/[\r\n%]/g, " ")}`);
const done = (level, text) => (say(level, text), process.exit(0));

const api = URL.parse(env.GITHUB_API_URL || "https://api.github.com");
// The token is sent only to https (http on this machine for tests), with no login in the address.
if (!api || api.username || api.password || !(api.protocol === "https:" || (api.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname)))) done("warning", "GITHUB_API_URL is not an https address; no comment was posted.");
if (env.GITHUB_EVENT_NAME === "pull_request_target") done("warning", "The cost check does not comment on pull_request_target events (they run with a write token). Use the pull_request event.");
if (!env.GITHUB_TOKEN) done("notice", "No GITHUB_TOKEN: the cost check is in the Job Summary only.");
const repo = /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY ?? "") ? env.GITHUB_REPOSITORY : done("warning", "GITHUB_REPOSITORY is not owner/name; no comment was posted.");

let event = {};
try {
  event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
} catch {
  // no event file: the ref below may still name the pull request
}
const pr = event.pull_request?.number ?? /^refs\/pull\/(\d{1,9})\/merge$/.exec(env.GITHUB_REF ?? "")?.[1];
if (!pr) done("notice", "This run is not for a pull request: the cost check is in the Job Summary only.");
// A fork's pull request gets a read-only token: don't even try (and never use a stronger token for it).
// A deleted fork has no head repository at all, which is also not this repository.
if (event.pull_request && event.pull_request.head?.repo?.full_name?.toLowerCase() !== repo.toLowerCase()) done("notice", "This pull request is from a fork, which GitHub gives a read-only token: the cost check is in the Job Summary only.");

let body = readFileSync(process.argv[2], "utf8").trim();
if (!body.includes(MARKER)) body += `\n${MARKER}`;
if (body.length > MAX_BODY) body = `${body.slice(0, MAX_BODY - 200)}\n\n…cut to fit GitHub's comment limit; the Job Summary has more.\n${MARKER}`;

/** One GitHub call; waits once (up to 20 s) when told to, and gives back null on any trouble so the caller can stop quietly. */
async function call(method, path, json) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await fetch(`${api.origin}${api.pathname.replace(/\/+$/, "")}${path}`, { method, headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(json && { "content-type": "application/json" }) }, body: json && JSON.stringify(json), redirect: "error", signal: AbortSignal.timeout(15_000) });
    } catch {
      return say("warning", "GitHub could not be reached; the cost check is in the Job Summary only."), null;
    }
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if ((res.status === 403 || res.status === 429) && (wait > 0 || res.headers.get("x-ratelimit-remaining") === "0")) {
      if (attempt === 0 && wait > 0 && wait <= 20) {
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      return say("warning", "GitHub's rate limit stopped the comment; the cost check is in the Job Summary only."), null;
    }
    if (res.status === 403 || res.status === 401) return say("warning", "This job's token may not write pull-request comments (add `pull-requests: write` to the job's permissions); the cost check is in the Job Summary only."), null;
    if (!res.ok) return say("warning", `GitHub answered ${res.status}; the cost check is in the Job Summary only.`), null;
    return res.status === 204 ? {} : await res.json();
  }
  return null;
}

const issue = `/repos/${repo}/issues/${pr}`;
let mine;
for (let page = 1; page <= 10 && !mine; page++) {
  const list = await call("GET", `${issue}/comments?per_page=100&page=${page}`);
  if (!list) process.exit(0);
  mine = list.find((c) => c.user?.type === "Bot" && c.user.login === BOT && typeof c.body === "string" && c.body.includes(MARKER));
  if (list.length < 100) break;
}
const saved = mine ? await call("PATCH", `/repos/${repo}/issues/comments/${mine.id}`, { body }) : await call("POST", `${issue}/comments`, { body });
if (saved) console.log(mine ? "Updated the cost check comment." : "Posted the cost check comment.");
