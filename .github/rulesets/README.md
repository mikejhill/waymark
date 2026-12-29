# Rulesets

The repository rulesets Waymark runs with, kept here so they can be reviewed and re-applied.

- [main.json](main.json): pull requests only, squash merge, linear history, no force pushes or deletion, resolved review threads, the required checks `CI passed`, `security / pass`, `PR title`, and both CodeQL analyses, and no new high-severity code scanning alerts.
- [tags.json](tags.json): release tags (`v*`) cannot be moved or deleted.

Create or update them with the GitHub CLI:

```powershell
gh api -X POST repos/mikejhill/waymark/rulesets --input .github/rulesets/main.json
gh api -X POST repos/mikejhill/waymark/rulesets --input .github/rulesets/tags.json
```
