// Reads the durations of this run's jobs and writes FIVE whole numbers (minutes per runner type, and the job count) to the file named by argv[2]
// (docs/development/PR-COST-CHECK.md "CI build minutes"). Usage: node minutes.mjs <out.json>
// Needs a GITHUB_TOKEN that may read the run (`actions: read`); the token stays in this process and finops never gets it, only the numbers. Never fails the job: any problem
// is a notice, no file is written, and the check goes on without minutes. The grouping and rounding are src/lib/cost-check/minutes.ts minutesFromJobs; a test keeps the two equal.
import { writeFileSync } from "node:fs";

const MAX_BYTES = 2 * 1024 * 1024; // a page of 100 jobs is far smaller; more is not GitHub's answer
const MAX_JOB_MINUTES = 7_200;
const env = process.env;
const say = (text) => console.log(`::notice::${text.replace(/[\r\n%]/g, " ")}`);
const stop = (text) => (say(`Build minutes skipped: ${text}`), process.exit(0));

const api = URL.parse(env.GITHUB_API_URL || "https://api.github.com");
const local = ["localhost", "127.0.0.1", "[::1]"].includes(api?.hostname ?? "");
// The token is sent only to https (http on this machine, and only in tests), with no login in the address.
if (!api || api.username || api.password || !(api.protocol === "https:" || (api.protocol === "http:" && local && env.NODE_ENV === "test"))) stop("GITHUB_API_URL is not an https address.");
const repo = /^[\w.-]+\/[\w.-]+$/.exec(env.GITHUB_REPOSITORY ?? "")?.[0];
const run = /^\d{1,20}$/.exec(env.GITHUB_RUN_ID ?? "")?.[0];
if (!env.GITHUB_TOKEN || !repo || !run) stop("no token or run to read.");

const MAX_PAGES = 5; // 500 jobs; src/lib/cost-check/minutes.ts MAX_JOBS_READ says "at least" at that count
const jobs = [];
try {
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await fetch(`${api.origin}${api.pathname.replace(/\/+$/, "")}/repos/${repo}/actions/runs/${run}/jobs?per_page=100&filter=latest&page=${page}`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (!res.ok) stop(`GitHub answered ${res.status} (the job needs \`actions: read\`).`);
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_BYTES) stop("GitHub's answer was too large.");
      chunks.push(chunk);
    }
    const answer = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!answer || !Array.isArray(answer.jobs)) stop("GitHub's answer was not a job list.");
    jobs.push(...answer.jobs.slice(0, 100));
    if (answer.jobs.length < 100) break;
  }
} catch {
  stop("GitHub could not be read.");
}

const out = { linux: 0, windows: 0, macos: 0, other: 0, jobs: 0 };
const group = (labels) => {
  const l = Array.isArray(labels) ? labels.filter((x) => typeof x === "string").map((x) => x.toLowerCase()) : [];
  if (!l.length || l.includes("self-hosted") || l.some((x) => /large|\d+-cores?|gpu|arm/.test(x))) return "other";
  if (l.some((x) => x.startsWith("ubuntu") || x === "linux")) return "linux";
  if (l.some((x) => x.startsWith("windows"))) return "windows";
  if (l.some((x) => x.startsWith("macos"))) return "macos";
  return "other";
};
for (const j of jobs) {
  if (!j || typeof j !== "object" || typeof j.started_at !== "string") continue;
  const start = Date.parse(j.started_at);
  const end = typeof j.completed_at === "string" ? Date.parse(j.completed_at) : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
  out[group(j.labels)] += Math.min(MAX_JOB_MINUTES, Math.ceil((end - start) / 60_000));
  out.jobs++;
}
writeFileSync(process.argv[2], JSON.stringify(out));
