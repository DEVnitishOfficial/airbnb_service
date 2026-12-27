# Rulesets

`main.json` is the source of truth for the `protect-main` ruleset on the default branch:

- Pull request required, squash merge only, every review thread resolved (0 approvals: solo maintainer,
  GitHub doesn't allow approving your own PR; automated checks and the AI reviewer act as reviewers)
- Required checks from GitHub Actions only (`integration_id` 15368): `ci-passed`, `pr-title`
- CodeQL results required: blocks on high or critical security alerts and on error-level alerts
- No force pushes, no branch deletion, no bypass actors

Apply a change after editing the file:

```sh
gh api -X PUT repos/DEVnitishOfficial/airbnb_service/rulesets/30574337 --input .github/rulesets/main.json
```
