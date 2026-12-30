# Pipeline cost check (GitHub Action)

Cost of each change, checked in your pipeline. Prices a Terraform or OpenTofu plan on the runner, keeps **one** comment on the pull request up to date, writes the same text to the Job Summary, and (when the repository is connected in 360ace FinOps) reports the numbers only to your organization's history.

```yaml
permissions:
  contents: read
  id-token: write        # identity token for 360ace FinOps; it can write nothing
  actions: read          # only for the optional build-minutes below: reads how long this run's jobs took
  pull-requests: write   # only to write the one comment; without it the Job Summary still has the result
steps:
  - run: terraform show -json plan.tfplan > plan.json
  - uses: <organization>/finops-cost-check@<full commit sha>
    with:
      platform: https://finops.example.com
      build-minutes: "true"   # optional, off by default: adds this run's build minutes
```

- **Fails open.** A download, checksum, server or GitHub problem is a warning; the job stays green.
- **`pull_request_target` is refused** (it runs with a write token): use `pull_request`.
- **Forks:** pull requests from forks get a read-only token and no identity token, so only the Job Summary has the result.
- **Only its own comment is edited:** the one written by `github-actions[bot]` that holds the hidden marker.
- **First run of a new repository:** store the code from Connectors as the repository secret `FINOPS_PAIR_CODE` and pass `pair-code: ${{ secrets.FINOPS_PAIR_CODE }}` once, then delete the secret and the line.
- **Build minutes (optional, off by default):** with `build-minutes: "true"` (and `actions: read` on the job), a script of this action (`minutes.mjs`) lists the run's jobs with the job token and keeps only whole-minute counts per runner type, five numbers. finops receives those numbers and no token, and they go to your history and the comment: never a job name. They are priced at list rates (Linux 1x, Windows 2x, macOS 10x) before the minutes your plan includes; self-hosted and larger runners show minutes with no price. The token that comments is the same job token, and it is likewise read only by this action's scripts.
- **The `finops` download is pinned and checked** against a SHA-256 before it can run.

This directory is the source for the public repository. Local testing: `scripts/github-local.sh`, `tests/platform/ci-action.test.ts`.
