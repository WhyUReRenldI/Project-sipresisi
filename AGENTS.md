# Rules for agents

## Branching strategy

Changes move in one direction:

```
staging/vX.Y.Z  →  release/vX.Y.Z  →  main
```

| Branch | Purpose | What goes in |
|---|---|---|
| `staging/vX.Y.Z` | Work in progress, tested on the staging site | All new changes: features, fixes, docs |
| `release/vX.Y.Z` | The version that is ready to go live | Only changes from the staging branch with the same version |
| `main` | The live site. Every push to it deploys | Only the release branch |

### Starting work

1. Run `git fetch origin` and find the current staging branch: the highest
   version in `git branch -a --list '*staging/*'`.
2. Work on that branch. If your session has its own worktree or branch, start it
   from the current staging branch and bring the work back there.
3. Do not start work from `main` or a release branch, and do not commit to them
   directly.

### Moving to release

Move staging to release only when the user says so. Before that:

- The build passes (`npm run build`) and so do the checks for the changed parts.
- The user has tried the change on the staging site.

Then merge the staging branch into the release branch with the same version. If
a problem turns up in release, fix it on staging and merge again.

### Going live

Only the user decides when a release goes to `main`. Open a pull request from
the release branch if they ask for one; do not merge it or turn on auto-merge.
Check `README-DEPLOY.md` first: some releases need database steps before the
merge.

### Ask the user first

- Pushing any branch. A push to `main` or staging can start a deploy.
- Creating a new version. Create `staging/vX.Y.Z` and `release/vX.Y.Z` together,
  from `main`, with the version number the user gives.
- Urgent fixes to the live site that cannot go through staging.
- Force-pushing, rewriting pushed commits, or deleting a branch.

### Kept apart on purpose

The app signs in with `app_login` (password hash in `public.users`). Moving to
Supabase Auth was tried and taken back out at the user's request. That work is
kept on `claude/frosty-sanderson-3f18bf` and `claude/auth-lockdown`. Do not
merge either branch into staging, release or `main` unless the user asks for
Supabase Auth again.
