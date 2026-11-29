# BUGS.md: independent scouting pass (2026-11-29)

Reviewed at `main` 0d3d3d4 (after PRs 38-50) by three independent reviewers who did not build the code: server and loop logic, install/reset paths, and UI including phone sizes. Nothing was fixed. Items already fixed in PRs 38-50 were left out; where a finding is a gap in one of those fixes, it says so.

IDs use new prefixes (SV, IN, UI) so they don't collide with the old S/I/U numbers that code comments cite.

- **Verified** means the code path was read end to end, or reproduced. Repro tests for SV1-SV7 are in `repro/zz_scout*.test.ts` beside this file: copy one into `plugin/test/` of a scratch checkout and run `node --import tsx --test test/<file>`.
- UI findings were judged from code; the app wasn't rendered because it needs a Paseo daemon.

## Summary (by severity)

| ID | Severity | Finding | Where |
|---|---|---|---|
| SV1 | High | Two starts of one task at the same time create two live attempts (two builders, two worktrees) | `plugin/server/core/taskloop.ts:219` |
| SV2 | High | A reviewer that commits leaves the task stuck at STALE_REVIEW (gap in PR #48, reviewer shell) | `plugin/server/core/taskloop.ts:772-780` |
| SV3 | High | Overlapping scheduler ticks open the next slice's workspace once per tick | `plugin/server/core/foundry.ts:116-133` |
| SV4 | High | The PM watchdog ends a turn whose agent is still being created, and the PM's reply is dropped (gap in PR #50) | `plugin/server/core/pm.ts:107` |
| IN1 | High | e2e scripts run `rm -rf "$WORK"` on an inherited `WORK`, and dev-reset does the same with `SANDBOX` | `e2e/lib.sh:7` |
| IN2 | High | "Delete Foundry's data" recursively deletes whatever folder FOUNDRY_HOME names, with no check that it is Foundry's own | `plugin/index.server.ts:222-239` |
| UI1 | High | Editing a spec or plan can silently overwrite the project manager's newer revision | `plugin/client/feature.tsx:207` |
| SV5 | Medium | An untracked turn during checks or review moves the SHA, and the pass is recorded against code nobody checked or reviewed | `plugin/server/core/taskloop.ts:337-345` |
| SV6 | Medium | A cancelled task leaves its dependents stuck for good, and the feature never reaches Verify | `plugin/server/core/taskloop.ts:173-179` |
| SV7 | Medium | Ship by local merge doesn't check that base still matches what Verify merged | `plugin/server/core/delivery.ts:429-470` |
| SV8 | Medium | Accepting a task during a spec-change planning turn trips INTEGRATION_MOVED and pauses the feature | `plugin/server/core/planning.ts:209` |
| IN3 | Medium | A failed multi-step upgrade leaves the database at a schema the previous version refuses, and safe mode tells you to reinstall the previous version | `plugin/server/core/store.ts:645-662` |
| IN4 | Medium | Safe mode names the wrong backup: backup names are sorted as text, so v9 sorts after v19 | `plugin/index.server.ts:522` |
| IN5 | Medium | install-local.sh: a failed `npm ci` empties node_modules under the live plugin, and the later "dependencies installed" checks still pass | `scripts/install-local.sh:49` |
| IN6 | Medium | uninstall-local.sh --purge with PASEO_HOME checks one daemon but deletes data through another | `scripts/uninstall-local.sh:117-123` |
| UI2 | Medium | "Stop all Foundry work" runs on one tap, and Foundry then stays halted with nothing on screen saying so | `plugin/client/uninstall.tsx:177-182` |
| UI3 | Medium | PM chat: threads and older messages disappear once 300 messages exist across all projects | `plugin/client/chat.tsx:45-46` |
| UI4 | Medium | PM chat opens at the top of the thread, with the composer and newest reply at the bottom | `plugin/client/chat.tsx:76-99` |
| UI5 | Medium | Tap targets are about 26-30px high, below the 44px minimum | `plugin/client/kit.tsx:298` |
| UI6 | Medium | Destructive actions with no confirmation: Discard draft, Drop it, Remove step, Ship with the gaps | `plugin/client/editor.tsx:129` |
| UI7 | Medium | Loop screens poll every 4 s even with the app in the background, including diffs that never change | `plugin/client/loops.tsx:24-35` |
| SV9 | Low | A quick task's PR is marked Done whatever head it merged at | `plugin/server/core/quick.ts:178-212` |
| SV10 | Low | Two local merges into base at once can collide on the temporary base worktree | `plugin/server/core/delivery.ts:429-458` |
| IN7 | Low | install-local.sh says "Done" when Foundry came up in safe mode | `scripts/install-local.sh:89-101` |
| UI8 | Low | Closing the loop editor can silently drop your last change or a failed save | `plugin/client/editor.tsx:74-87` |
| UI9 | Low | Screens other than home crash or spin forever when Foundry's data is deleted, in safe mode, or unreachable | `plugin/client/feature.tsx:28-30` |
| UI10 | Low | PR closed and PR merged notices disappear after 200 events of any kind | `plugin/index.server.ts:159` |
| UI11 | Low | Gaps in recent fixes U10 and U11: a hard-coded colour and loop history without loading or error states | `plugin/client/feature.tsx:57` |
| UI12 | Low | Suspected: on phones, the first tap on Send, Answer or Create only closes the keyboard | every screen's ScrollView |

## Server and loop logic

### SV1. Two starts of one task at the same time create two live attempts (two builders, two worktrees)
- Severity: High
- Area: server/loop
- Where: plugin/server/core/taskloop.ts:219 (check), :220-246 (awaits before the insert), :246-251 (tx); plugin/server/core/store.ts:1053; same pattern in continueInSession at taskloop.ts:1356-1388 (followUp :1304, rework :1250, answer, accept-conflict)
- What happens: `start()` checks "no active attempt" and then awaits `beforeStart()` and `versions.forStart()` before the transaction that creates the attempt. A second `start()` running in that window passes the same check. Inside the transaction `setIssueStatus(key, "In_Progress")` does nothing when the issue is already In_Progress with the same reason (store.ts:1053), so nothing throws and a second attempt is committed. `continueInSession` has the same gap: two follow-ups in a row create two attempts that share one builder session, and both run checks and a reviewer.
- Repro: zz_scout1.test.ts runs `Promise.allSettled([loop.start(k,"you"), loop.start(k,"you")])` on a Ready task. Both calls succeed, giving attempts n=1 and n=2, each with its own builder agent and worktree (ws-2 and ws-3). zz_scout2.test.ts runs two `followUp()` calls on an In_Review task, giving attempts 2 and 3 on the same builder, two reviews and two "ready for review" ends. Real triggers: a double tap on Start; Start on a Ready feature task while the 2 s tick auto-starts it; a PM retry card (pm.ts apply → tasks.start) racing the tick; two follow-ups sent quickly.
- Why: nothing serializes per issue. The check-then-act spans awaits, and the status guard is a silent no-op for the same status, so it doesn't catch the second writer. Fix: take `attempt:<key>` around start and continueInSession, or re-check `activeAttempts()` inside the tx and throw on In_Progress → In_Progress.
- Confidence: Verified

### SV2. A reviewer that commits leaves the task stuck at STALE_REVIEW (gap in PR #48, reviewer shell)
- Severity: High
- Area: server/loop
- Where: plugin/server/core/taskloop.ts:772-780 (afterReview reset), :1173-1188 (assertReviewable)
- What happens: reviewers now have a shell in the builder's worktree. If a reviewer commits (for example `cargo fmt && git commit -am fmt`), the worktree is clean, so `afterReview` finds nothing "dirty" and doesn't reset. HEAD is now the reviewer's commit while `attempt.head_sha` is the builder's. The task goes to In_Review "checks and review passed". Every Accept and Send back then fails with STALE_REVIEW, because `assertReviewable` requires `a.head_sha === headSha === worktree HEAD` and `a.head_sha` never moves. The only way out is a follow-up, and then the next builder turn commits on top of the reviewer's unreviewed commit.
- Repro: zz_scout6.test.ts. The reviewer behaviour writes a file, runs `git add -A && git commit`, then reports pass. Result: status In_Review, `a.head_sha=8628…` vs worktree HEAD `6729…`, no `reviewer_changes_reset` event, and `accept(review().head_sha, review().tree_sha)` returns `STALE_REVIEW: SHT-1 moved since you read it`.
- Why: the reset is gated on `changedPaths(...).length` (uncommitted changes only). It should compare `head(worktree)` with `a.head_sha` and `reset --hard` whenever either differs. Verify's reviewer does this correctly with `cleanTo` (delivery.ts:270).
- Confidence: Verified

### SV3. Overlapping scheduler ticks open the next slice's workspace once per tick
- Severity: High
- Area: server/loop
- Where: plugin/server/core/foundry.ts:116-133 and :320 (setInterval, no reentrancy guard); plugin/server/core/delivery.ts:103 (startNext on every checkBuildDone); plugin/server/core/slices.ts:152-163, :140-149 (status written only after createWorktreeWorkspace returns)
- What happens: `Foundry.tick` runs every 2 s whether or not the last tick finished, and only some of its parts guard themselves. `checkBuildDone` → `startNext` → `startNextSlice` sees the next slice still `planned` until `createWorktreeWorkspace` returns. Every tick that arrives while Paseo is creating the workspace (git worktree add plus the project's setup) creates another workspace and branch for the same slice. The slice row keeps the last one; the others are left running. A slice task started or accepted into an earlier workspace in that window is then cut off when the row is overwritten, because `head_sha` and `path` are replaced.
- Repro: zz_scout7.test.ts sets up a feature in Ship with slice 1 `ship` and slice 2 `planned`, with `createWorktreeWorkspace` taking 300 ms, and starts three overlapping `foundry.tick()` calls (as setInterval would). Result: 3 integration workspaces were created for slice 2 (branches shout-s2, shout-s2-2, shout-s2-3), and the slice row points at the last one.
- Why: the check-then-act in `startNextSlice` spans a long await, with no lock (for example `feature:<id>`) and no in-flight marker, and `Foundry.tick` has no "already ticking" guard.
- Confidence: Verified

### SV4. The PM watchdog ends a turn whose agent is still being created, and the PM's reply is dropped (gap in PR #50)
- Severity: High
- Area: server/loop
- Where: plugin/server/core/pm.ts:107 (busy=1), :139-142 (agent_id recorded, then `workspace()` and `startAgent` awaited), :251-262 (supervise checks status on its first look); plugin/server/core/foundry.ts:350
- What happens: `kick()` marks the thread busy and `turn()` records the new `agent_id` before awaiting the PM workspace creation (the first PM message in a project makes a worktree, and Paseo runs setup) and `startAgent`. `supervise()` checks a busy thread at once (`checked` starts at 0). Paseo doesn't know the agent yet, so it reports "gone", and supervision ends the turn: it clears `agent_id`, posts "The project manager stopped without replying (its session is gone)" with Retry, and sets busy=0. The agent then starts and answers, but `isPm(agentId)` is now false, so `Foundry.onTurnEnd` records a plain `turn_ended` and the reply never reaches the chat. The agent is also orphaned. With a reused session the same window can hit "idle" (the send hasn't landed yet): you get a spurious "ended its turn without replying" note, and busy=0 while the real turn runs.
- Repro: zz_scout4.test.ts. `agentStatus` returns "gone" for agents not yet created (as the adapter maps "not found"), and `createWorktreeWorkspace` takes 300 ms. It calls `pm.send()` and then `pm.supervise()` 50 ms later, like a tick. The chat ends with "stopped without replying (its session is gone)" and no PM reply; the events show `turn_ended {role:"pm"}` for the agent.
- Why: there is no grace period. Supervision should skip a thread until its turn has actually started (for example mark "starting" until `startAgent`/`send` resolves, or wait STUCK_CHECK_MS from `since` before the first status check).
- Confidence: Verified (repro). It assumes Paseo reports a not-yet-created agent as not found, which is what the adapter's `agentStatus` maps to "gone".

### SV5. An untracked turn during checks or review moves the SHA, and the pass is recorded against code nobody checked or reviewed
- Severity: Medium
- Area: server/loop
- Where: plugin/server/core/taskloop.ts:337-345 (recordUntracked moves `head_sha` mid-attempt), :784-807 (afterReview records the verdict at the current `a.head_sha`), :821-826 (finish), notify at :870
- What happens: if you message the builder in Paseo while its attempt is in check or review, `recordUntracked` commits the edit and sets `attempt.head_sha` to the new commit, but the step in flight keeps going. The checks ran at the old SHA and the reviewer was shown the old diff. When the reviewer passes, the review row is written with the new `head_sha` and the task arrives "Ready for your review: checks and review passed" at a commit that neither covered. This breaks the SHA binding of agent reviews. Your own Accept stays SHA-bound, but the "passed" claim is wrong.
- Repro: zz_scout3.test.ts. During review, the reviewer behaviour writes a file and calls `onTurnEnd(builder, completed, tracked=false)`, then reports pass. Result: the check run is at `ba3b163`, the review row and verdict are at `08a43ae` (the "Host user (untracked)" commit), the outcome is `passed`, and the notification key is `review:SHT-1:1:08a43ae…`.
- Why: the verdict event records `head`, but `afterReview`/`finish` never compare it with the SHA the step started at, and `recordUntracked` doesn't invalidate the running step (for example by sending the loop back to its first check step, or flagging UNTRACKED_EDIT).
- Confidence: Verified

### SV6. A cancelled task leaves its dependents stuck for good, and the feature never reaches Verify
- Severity: Medium
- Area: server/loop
- Where: plugin/server/core/taskloop.ts:173-179 (unmetDeps counts only Done), :168-171 (promoteBacklog), :1396-1409 (cancel); plugin/server/core/pm.ts:447 (cancel card warnings); plugin/server/core/delivery.ts:99
- What happens: cancelling a task (issue.cancel, a PM cancel card, or cancelAtReview) doesn't touch the tasks that depend on it. They stay in Backlog because a Cancelled dependency is never "Done". Start is refused with `DEPENDENCIES_NOT_DONE … waits for <cancelled key>`, nothing can remove a dependency, and `checkBuildDone` waits forever because those dependents are neither Done nor Cancelled. Neither the PM card nor the cancel response warns about dependents.
- Repro: zz_scout5.test.ts. A (Ready) and B (Backlog, depends on A). `cancel(A)` then `tick()` leaves B in Backlog, and `start(B)` returns `DEPENDENCIES_NOT_DONE SHT-2 waits for SHT-1`.
- Why: dependency resolution treats Cancelled like an unfinished task. Either treat Cancelled as satisfied, or cascade and warn on cancel. Today the only escape is cancelling each dependent by hand, and nothing tells you to.
- Confidence: Verified. Whether a Cancelled dependency should unblock is a spec question, but either way the stuck state is silent.

### SV7. Ship by local merge doesn't check that base still matches what Verify merged
- Severity: Medium
- Area: server/loop
- Where: plugin/server/core/delivery.ts:429-470 (acceptShip); compare the comment at :115
- What happens: Verify merges base into the feature branch and checks the result. `acceptShip` checks only the feature's head, tree and cleanliness against the prepared SHA, then does `merge --no-ff headSha` into base as it is now. If base moved after Verify, the commit that lands on base is an unverified merge of new base and the feature. If it merges without conflict, nothing tells you.
- Repro (by reading): Verify passes, Prepare (local_merge), someone commits to base, then Accept ship. `checkedOutAt`/`mergeInto` merges, and `shipFront` marks the feature shipped. Nowhere is base compared with what Verify used (for example `git merge-base --is-ancestor <base> <headSha>`).
- Why: there is no base check in acceptShip (and none in quick.accept's local merge). Refusing with a code like BASE_MOVED, or re-running Verify, would keep "what ships is what was verified".
- Confidence: Verified by reading the code path

### SV8. Accepting a task during a spec-change planning turn trips INTEGRATION_MOVED and pauses the feature
- Severity: Medium
- Area: server/loop
- Where: plugin/server/core/planning.ts:209 and :1080 (spec_change turn in the integration workspace, during Build); plugin/server/core/taskloop.ts:1197-1204 (accept → assertIntegrationUntouched, sets feature_hold); plugin/server/core/features.ts:92-111
- What happens: a spec edit during Build starts a `spec_change` planner turn in the feature's integration worktree. The turn holds no lock while it runs. Accepting any In_Review task of that feature while the planner has written spec.md runs `assertIntegrationUntouched`, which sees the planner's uncommitted files. It throws INTEGRATION_MOVED ("The feature branch changed outside Foundry … Auto-start is paused"), sets `feature_hold`, and logs `integration_moved_outside_foundry`. Nothing was moved outside Foundry; Foundry's own planner wrote the files. The hold lifts by itself only after the planner's turn commits, so the user is told something false and may "adopt" or reconcile for nothing.
- Repro (by reading): edit the spec of a feature in Build with a task in In_Review. While the "spec_change" turn runs (planner writes `.foundry/features/<slug>/spec.md`), call issue.accept. The result is INTEGRATION_MOVED plus `feature_hold:<id>`.
- Why: accept doesn't know a planner turn is live in the same worktree (`planning.isBusy(f.id)`). It should refuse with FEATURE_BUSY, or wait for the turn.
- Confidence: Verified by reading (not reproduced end to end)

### SV9. A quick task's PR is marked Done whatever head it merged at
- Severity: Low
- Area: server/loop
- Where: plugin/server/core/quick.ts:178-212 (refreshPrs); compare delivery.ts:533-542
- What happens: for feature PRs Foundry notices new commits (`pr.headRefOid !== ship.sha`) and sends the feature back to Verify. For quick tasks `refreshPrs` never compares `pr.headRefOid` with the accepted `ship.sha`. Commits pushed to the PR branch on GitHub after you accepted are merged, and the task is moved to Done with your "accept" review on record.
- Repro (by reading): accept a quick task by PR, push another commit to its branch on GitHub, merge. The next refresh logs `pr_merged` with the new head and moves the task In_Review → Done. While it is open there is no `pr_new_commits` path.
- Why: the SHA-binding check from the feature PR follower is missing here.
- Confidence: Verified by reading

### SV10. Two local merges into base at once can collide on the temporary base worktree
- Severity: Low
- Area: server/loop
- Where: plugin/server/core/delivery.ts:429-458 (acceptShip under `feature:<id>` only); plugin/server/core/quick.ts:84-85, :108-118 (quick accept under `base:<project>`)
- What happens: quick accepts take a `base:<project>` lock, but feature ships take only their own feature lock. Two ships of different features, or a ship and a quick accept, in the same project can run together. When base isn't checked out, both run `git worktree add <tmp> <base>`. The second fails with git's "already checked out" as a plain Error, not a FoundryError code. Or `checkedOutAt` finds the other operation's temporary worktree and returns BASE_CHECKED_OUT for a path the user never made.
- Repro (by reading): two feature ships accepted within the same second, with base not checked out anywhere.
- Why: there is no shared lock on base for all merges into it. Also, `base:` is not in the lock list documented in locks.ts.
- Confidence: Suspected (race window is small; not reproduced)

## Install, update, uninstall and reset

### IN1. e2e scripts run `rm -rf "$WORK"` on an inherited `WORK`, and dev-reset does the same with `SANDBOX`
- Severity: High
- Area: install/reset
- Where: e2e/lib.sh:7 (`export WORK="${WORK:-${TMPDIR:-/tmp}/foundry-e2e}"`), then `rm -rf "$WORK"` in e2e/reinstall.sh:6, e2e/uninstall.sh:8, e2e/exit.sh:14, and every other e2e/*.sh. scripts/dev-reset.sh:40-41 (`SANDBOX="${SANDBOX:-…}"; rm -rf "$SANDBOX"`)
- What happens: `WORK` and `SANDBOX` are common, generic variable names. Many developers export `WORK=~/work`, and HPC and CI environments set `$WORK` too. If one is already set in the environment, any e2e script the README tells you to run (`bash e2e/smoke.sh` etc.) recursively deletes that directory first. `scripts/dev-reset.sh --sandbox` does the same with `$SANDBOX`. The same pattern takes `PORT` from the environment, so a shell with `PORT=3000` points the test daemon and FOUNDRY_DAEMON_URL at the user's dev server.
- Repro: `WORK="$HOME/work" PORT=3000 bash -c 'source e2e/lib.sh; echo "$WORK $FOUNDRY_HOME $FOUNDRY_DAEMON_URL"'` prints `/root/work /root/work/foundry-home ws://127.0.0.1:3000/ws`. The next line of each e2e script is `rm -rf "$WORK"`. I did not run the rm.
- Why: the scripts reuse generic environment names as overrides and wipe the resolved path with no check that it is a Foundry scratch folder. Fix: namespaced names such as FOUNDRY_E2E_WORK and FOUNDRY_SANDBOX, or refuse to delete a folder that lacks a marker file the script wrote.
- Confidence: Verified (variable resolution reproduced; the deletion follows by reading)

### IN2. "Delete Foundry's data" recursively deletes whatever folder FOUNDRY_HOME names, with no check that it is Foundry's own
- Severity: High (needs FOUNDRY_HOME set to a folder that holds other things)
- Area: install/reset
- Where: plugin/index.server.ts:222-239 (`rmSync(home, { recursive: true, force: true })`); confirmation at :224; leftovers listing plugin/server/core/foundry.ts:390-396; UI plugin/client/uninstall.tsx:89-94; scripts/uninstall-local.sh:140-142
- What happens: the only safeguard is typing the folder's basename. `uninstall-local.sh --purge` reads that basename from the daemon and passes it automatically. If FOUNDRY_HOME points at a folder that also holds other things, everything in it is deleted, subfolders included. The README documents FOUNDRY_HOME, and the STORE_FOREIGN message tells users to "set FOUNDRY_HOME to another folder". The final copy keeps only foundry.db. The pre-upgrade `foundry.db.backup-*` files live inside the folder and are deleted with it. The UI's "N files, X KB" lists only top-level names and counts a subfolder as its directory-entry size, so it understates what goes.
- Repro: by reading. Set `FOUNDRY_HOME=~/Documents/foundry-shared` on a folder that holds other files, then use Settings → Before you uninstall, type `foundry-shared`, and press Delete. Or run `scripts/uninstall-local.sh --purge`. The whole folder is removed.
- Why: the handler deletes the folder instead of the files Foundry owns (foundry.db, -wal, -shm, its backups, dev-mode, config.json, its own subfolders). It never checks that the folder holds only Foundry's files.
- Confidence: Verified (by reading the code path end to end)

### IN3. A failed multi-step upgrade leaves the database at a schema the previous version refuses, and safe mode tells you to reinstall the previous version
- Severity: Medium
- Area: install/reset
- Where: plugin/server/core/store.ts:645-662 (each migration commits on its own; the error says "the database is unchanged at schema ${from}"); plugin/client/home.tsx:463-468 (advice "Reinstall the previous Foundry version to keep working")
- What happens: an update that spans more than one migration commits each step as it goes. If a later step fails, the database stays at an intermediate schema, newer than the version you had. The previous plugin then refuses it with STORE_TOO_NEW. The only real way back is restoring the backup by hand, and no screen, error or README section explains how. Restoring also means dealing with any foundry.db-wal and -shm left beside the database. The MIGRATION_FAILED text says "unchanged at schema 18" when the database had been at 17. test/upgrade.test.ts:100-118 only covers a failure when one migration is pending, so this case is untested.
- Repro (ran in a copy, with tsx): build a database at schema 17 from MIGRATIONS[0..16], pre-create table `chat_reads` so migration 19 fails, then `new Store(p)`. Result: `MIGRATION_FAILED … from schema 18 to 19 failed and was rolled back; the database is unchanged at schema 18`. schema_version is now 18. The only backup is `foundry.db.backup-v17-…`. A 0.6.x plugin with 17 migrations would now refuse this file with STORE_TOO_NEW.
- Why: per-migration transactions are correct, but the "go back to the previous version" advice assumes nothing committed. Fix: run all pending migrations in one transaction (every migration here is DDL plus DML that SQLite handles in a transaction). Or have safe mode say that this database needs the backup restored, and how to do it.
- Confidence: Verified (repro)

### IN4. Safe mode names the wrong backup: backup names are sorted as text, so v9 sorts after v19
- Severity: Medium
- Area: install/reset
- Where: plugin/index.server.ts:522 (`readdirSync(home).filter(…backup-).sort().reverse()`, then `backups[0]` shown as "The copy taken before the last upgrade" at plugin/client/home.tsx:463)
- What happens: backup names are `foundry.db.backup-v<N>-<stamp>`. A text sort puts `v9-…` after `v19-…`. With backups from v9 and v19 kept (for example an install that went from schema 9 straight to 19, then 19 to 20), a failed upgrade shows the v9 copy as the latest. A user who restores it loses everything since the schema 9 install.
- Repro: `node -e 'console.log(["foundry.db.backup-v9-20260101T000000","foundry.db.backup-v19-20261101T000000","foundry.db.backup-v18-20261001T000000"].sort().reverse())'` prints the v9 file first.
- Why: the list is sorted by name, not by mtime or by the parsed version and timestamp. Store.backup's own rotation sorts by mtime correctly, so the two disagree.
- Confidence: Verified

### IN5. install-local.sh: a failed `npm ci` empties node_modules under the live plugin, and the later "dependencies installed" checks still pass
- Severity: Medium
- Area: install/reset
- Where: scripts/install-local.sh:49 (`npm ci` in the checkout Paseo runs the plugin from); scripts/uninstall-local.sh:126 and scripts/dev-reset.sh:33 (`[ -d "$PLUGIN/node_modules" ]`)
- What happens: `npm ci` deletes the existing node_modules contents before it fetches. If it then fails (offline, registry or proxy error, Ctrl-C), node_modules keeps its directory skeleton with zero files. The script stops, so the running plugin keeps its in-memory code, but the next daemon restart or reload can't import `yaml` or `@getpaseo/client`. The plugin then fails to load outright, not in safe mode. `uninstall-local.sh` and `dev-reset.sh` see that node_modules exists and go on, then fail inside `node bin/foundry.mjs` with ERR_MODULE_NOT_FOUND. With `--pull` the new code is also already on disk.
- Repro (in /tmp/scout-plugin, a copy): `npm ci` (works, 323 packages), then `npm ci --registry=http://127.0.0.1:9/ --cache=<empty dir> --fetch-retries=0` fails. Afterwards `find node_modules -type f | wc -l` is 0, `node_modules/yaml` and `node_modules/@getpaseo/client` are empty folders, and `node --import tsx` fails with ERR_MODULE_NOT_FOUND.
- Why: dependencies are installed in place in the live plugin folder, not staged and swapped. The guards test that the folder exists, not that it is usable (for example `node -e 'require.resolve("@getpaseo/client/package.json")'`). Fix: skip `npm ci` when package-lock.json is unchanged since the last good install, or install into a temporary copy and swap it in. At least say on failure that Foundry won't load until the script succeeds.
- Confidence: Verified (repro)

### IN6. uninstall-local.sh --purge with PASEO_HOME checks one daemon but deletes data through another
- Severity: Medium
- Area: install/reset
- Where: scripts/uninstall-local.sh:117-123 (P uses `--home "$PASEO_HOME"`; `fact` uses plugin/bin/foundry.mjs:8, `FOUNDRY_DAEMON_URL ?? ws://127.0.0.1:6767/ws`); header line 112
- What happens: the install check (`P plugin ls | grep foundry`) and the final `plugin remove` go to the daemon PASEO_HOME names. uninstall.leftovers, stop_work, remove_profiles and delete_data go to whatever daemon listens on 127.0.0.1:6767, normally your main Paseo. Running `PASEO_HOME=~/.paseo-test scripts/uninstall-local.sh --purge` to clean up a second Paseo archives the main Paseo's Foundry workspaces, removes its profiles and deletes its data folder, then removes the plugin from the test daemon. The header says "PASEO_HOME / PASEO_BIN / FOUNDRY_DAEMON_URL as in install-local.sh", but install-local.sh never uses FOUNDRY_DAEMON_URL, and the README mentions only PASEO_HOME. e2e/uninstall.sh misses this because lib.sh exports both variables together.
- Repro: by reading. Run two daemons (the default home on 6767, and PASEO_HOME=X on another port), both with Foundry. Run `PASEO_HOME=X scripts/uninstall-local.sh --purge`. All `fact` calls connect to 6767.
- Why: two separate ways of choosing the daemon (the CLI's --home versus the RPC URL) are never reconciled. Fix: derive the URL from `$PASEO_HOME/config.json` daemon.listen, or refuse when PASEO_HOME is set without FOUNDRY_DAEMON_URL. The same applies to dev-reset.sh, though that script documents only FOUNDRY_DAEMON_URL.
- Confidence: Verified (by reading)

### IN7. install-local.sh says "Done" when Foundry came up in safe mode
- Severity: Low
- Area: install/reset
- Where: scripts/install-local.sh:89-101
- What happens: the wait loop only checks that Paseo lists the plugin as `running`. In safe mode (MIGRATION_FAILED, STORE_TOO_NEW after checking out an older commit, STORE_LOCKED, STORE_FOREIGN) `contribute()` returns normally (plugin/index.server.ts:33-39), so the plugin shows as running. The script prints "Done … it reloads Foundry without losing its data", and the user only finds out on opening Foundry. A downgrade (git checkout of an older commit, then install-local) gives no warning at all.
- Repro: by reading. Safe mode registers handlers and returns `() => {}`, so the plugin status is running. The script never calls `foundry.mjs state` to look for `safe_mode`.
- Why: no check after install of Foundry's own state. Fix: after the wait, run `node bin/foundry.mjs state '{"lean":true}'` and print `safe_mode.code` and its message if present.
- Confidence: Verified (by reading)

## UI, desktop and phone

### UI1. Editing a spec or plan can silently overwrite the project manager's newer revision
- Severity: High
- Area: UI (desktop) | UI (phone)
- Where: plugin/client/feature.tsx:207, :255-266, :332-339 (server: plugin/server/core/planning.ts:1027)
- What happens: Edit fills the text box with the doc as it was when you pressed it, but Save sends `base_sha: data?.sha`. `data` is the doc query's *current* result, and its key includes `d.head_sha`. If the project manager writes a new revision while you edit, the query re-keys, `data.sha` becomes the new head, and Save passes the server's STALE_EDIT check. Your text, based on the old revision, then replaces the project manager's revision with no warning.
- Repro:
  1. A feature in Spec or Plan has a doc in review. Press "Request a revision" and send a note, which starts a project manager turn.
  2. While the turn runs, press Edit on the same doc. The button stays enabled while `planning_busy` is true. Change a line.
  3. Wait for the turn to end. head_sha moves, and the "Revising…" banner goes away.
  4. Press "Save edit". It succeeds, and the project manager's revision is replaced by your edit of the older text.
- Why: The SHA the edit is based on is not captured when editing starts. It is read again from a live query when you save. Store `data.sha` in state when Edit is pressed, the same way `text` is, and send that. Also consider hiding Edit while `f.planning_busy` is true.
- Confidence: Verified (judged from code)

### UI2. "Stop all Foundry work" runs on one tap, and Foundry then stays halted with nothing on screen saying so
- Severity: Medium
- Area: UI (desktop) | UI (phone)
- Where: plugin/client/uninstall.tsx:177-182; plugin/server/core/foundry.ts:233-234 and :145-148
- What happens: One tap archives every Foundry workspace in every project, including running builders and feature integration worktrees. There is no confirmation, unlike delete-data, which needs the folder name typed. It also calls `foundry.stop()`, which clears the tick timer. From then on there is no auto-start, supervision, PR polling or PM supervision until the plugin is reloaded. No screen shows this, and the state has no flag for it. The label only says it archives workspaces. The button also isn't disabled while "Working…".
- Repro:
  1. Go to Settings → Foundry → Before you uninstall, while a task is running.
  2. Tap "Stop all Foundry work". A mis-tap on a phone is enough.
  3. Every task's worktree is archived. Foundry's home and board look normal, but nothing starts or gets supervised again until a reload.
- Why: This is a destructive, hard-to-undo action that has no confirm step. It also has a side effect (halting the loop) that the copy doesn't mention and the UI never shows. Add a confirm, say that Foundry stops until it is reloaded, and surface the halted state (or offer a resume).
- Confidence: Verified (judged from code)

### UI3. PM chat: threads and older messages disappear once 300 messages exist across all projects
- Severity: Medium
- Area: UI (desktop) | UI (phone)
- Where: plugin/client/chat.tsx:45-46; plugin/index.server.ts:149
- What happens: The state sends only the newest 300 chat rows across every project and thread. The chat screen builds both its thread picker and each thread's messages from that list. A thread you started whose messages have fallen out of the window disappears from the picker, and opening it from a notification shows "No messages in this thread yet." Older history in a busy thread is cut off with no "load more". The Updates thread gets a post for every failed or flagged task, so it fills the window fast.
- Repro:
  1. Start a thread "perf" and exchange a few messages.
  2. Let Foundry post in Updates and use Main until more than 300 chat rows exist, counting all projects.
  3. Open the project manager chat. The "perf" thread is no longer in the picker, and threads only show their latest messages.
- Why: The thread list should come from `pm_threads`, which the state already sends. Per-thread history needs its own query (or a per-thread limit), not a global cap.
- Confidence: Verified (judged from code)

### UI4. PM chat opens at the top of the thread, with the composer and newest reply at the bottom
- Severity: Medium
- Area: UI (phone)
- Where: plugin/client/chat.tsx:76-99 (ScrollView at :15)
- What happens: Messages are rendered oldest-first in a plain ScrollView with the composer after them. Nothing scrolls to the end: no ref, no `scrollToEnd`, no inverted list. In a long thread on a phone you scroll through up to 300 messages every time you open the chat (including from a push) to reach the newest reply, the Retry button and the input. New replies also arrive off-screen.
- Repro:
  1. Open a thread with a few dozen messages on a phone.
  2. The screen opens on the oldest message. The reply you were notified about and the Send box are far below.
- Why: There is no scroll management. The host's ScrollView accepts a ref and the plugin UI also exports FlatList, so either an inverted FlatList or `scrollToEnd` on open and on a new `lastId` would fix it.
- Confidence: Verified (judged from code; the effect itself was not rendered)

### UI5. Tap targets are about 26-30px high, below the 44px minimum
- Severity: Medium
- Area: UI (phone)
- Where: plugin/client/kit.tsx:298 (Btn), :338 (Choice), :223 (breadcrumbs)
- What happens: `Btn` is 13px text with `paddingVertical: 6`, roughly 28-30px tall. `Choice` toggles use `paddingVertical: 4`, roughly 26px. Breadcrumbs are bare `Text onPress` with no padding. Every action in Foundry uses these, and many sit in tightly wrapped rows: ↑/↓/Remove in the loop editor, Accept and Send back, "Yes, apply" and "No" on cards, from/to in revision history. Mis-taps on a phone are likely, which matters more given the destructive buttons without confirmation listed below. `Btn` also sets no `accessibilityState={{disabled}}`, so screen readers announce disabled buttons as active.
- Repro:
  1. Open a task's review or the loop editor on a 375-430px phone.
  2. The buttons are small and close together (for example ↑ ↓ Remove at gap 4 in StepItem, editor.tsx:182-187).
- Why: The shared building blocks were sized for desktop. Raise the minimum height to 44 (or add `hitSlop`) and pass the disabled state through for accessibility.
- Confidence: Verified (judged from code)

### UI6. Destructive actions with no confirmation: Discard draft, Drop it, Remove step, Ship with the gaps
- Severity: Medium
- Area: UI (desktop) | UI (phone)
- Where: plugin/client/editor.tsx:129 (Discard draft), :186 (Remove step); plugin/client/home.tsx:640 (Drop it); plugin/client/feature.tsx:669 and :727 (Ship with the gaps)
- What happens: "Discard draft" sits next to Publish and Close editor, and one tap deletes every unpublished change to a loop. For a new loop (a duplicate not yet published) that means the whole loop. "Drop it" cancels a discovered task in one tap. "Ship with the gaps" moves a feature whose Verify failed on to Ship in one tap, and it isn't disabled while another action runs. Cancel feature and delete loop do ask first, so these stand out.
- Repro:
  1. Duplicate a loop, edit several steps, then tap "Discard draft". The draft is gone and you land back in the library with nothing to undo.
- Why: There is no confirm step. Use the inline "Are you sure?" card that Cancel feature (feature.tsx:119-128) and Delete loop already use.
- Confidence: Verified (judged from code)

### UI7. Loop screens poll every 4 s even with the app in the background, including diffs that never change
- Severity: Medium
- Area: UI (phone)
- Where: plugin/client/loops.tsx:24-35 (useLoopQuery), used by the library, loop page, history diff and the publish dialog (editor.tsx:317)
- What happens: `refetchInterval: 4000` is unconditional. Every other poll checks `AppState.currentState === "active"` (kit.tsx:116, review.tsx:35, index.client.tsx:25), and the README says Foundry stops polling in the background. Each `loop.list` or `loop.get` poll runs `versions.sync`, which reads git on base, on the server. `loop.diff` between two fixed version ids is also polled every 4 s.
- Repro:
  1. Open a project's Loops library on the phone, then lock the phone or switch apps.
  2. Watch the daemon: `loop.list` keeps arriving every 4 s, assuming react-query's focus manager isn't wired to AppState in Paseo's app, which kit.tsx's explicit checks suggest it isn't.
- Why: The AppState gate is missing, and immutable queries aren't marked `staleTime: Infinity` with no interval.
- Confidence: Verified for the missing gate; the background traffic itself is Suspected (depends on Paseo's react-query focus wiring) (judged from code)

### UI8. Closing the loop editor can silently drop your last change or a failed save
- Severity: Low
- Area: UI (desktop) | UI (phone)
- Where: plugin/client/editor.tsx:74-87, :130, :66
- What happens: Changes are saved 600 ms after you stop typing. The unmount cleanup clears that timer without saving, and "Close editor" is enabled whatever the save state is. A change made in the last 600 ms before Close (or before navigating away) is lost. If a save was refused, the badge says "Unsaved changes" with no retry, and Close discards the change without asking. The failure path also re-sends the same save only to show its error as a toast (`act.run("loop.draft_save", args)`), which is a second write.
- Repro:
  1. In the editor, rename a step and tap "Close editor" right away.
  2. Open the loop again. The rename isn't in the draft.
- Why: The cleanup should flush `pending.current`, or Close should wait for the save or warn while `state !== "saved"`.
- Confidence: Verified (judged from code)

### UI9. Screens other than home crash or spin forever when Foundry's data is deleted, in safe mode, or unreachable
- Severity: Low
- Area: UI (desktop) | UI (phone)
- Where: plugin/client/feature.tsx:28-30, review.tsx:26-27, chat.tsx:35, loops.tsx:88; server shapes in plugin/index.server.ts:107-108 and :529
- What happens: After "Delete Foundry's data", the state RPC returns `{deleted, error}` with no `features`, `issues` or `projects`. Only home checks `s.deleted`. A feature, task, chat or loops screen that is still open (desktop tabs, or the phone's screen stack, or one opened from a push) throws a TypeError on `s.features.find` or `q.data.projects.find`. In safe mode the state has no `attempts`, so the task screen crashes on `q.data?.attempts.find`, and chat says "Add a project first." Feature, task and chat screens also show `<Loading />` forever when the state fetch fails, while home shows "Foundry isn't reachable".
- Repro:
  1. Open a task's review page in one tab.
  2. In Settings, delete Foundry's data.
  3. On the next poll the review page throws.
- Why: The deleted, safe-mode and error checks live only in home.tsx. Share one guard (for example in a wrapper around `useFoundry`) across every screen.
- Confidence: Verified (judged from code)

### UI10. PR closed and PR merged notices disappear after 200 events of any kind
- Severity: Low
- Area: UI (desktop) | UI (phone)
- Where: plugin/index.server.ts:159 and :166-168; plugin/client/feature.tsx:691, :762, :774
- What happens: The lean state takes the newest 200 events across all projects, then keeps only the PR events. A feature's `pr_closed` or `pr_merged` event soon falls out of that window on a busy daemon, because task loops log many events. The "⚠ The PR was closed without merging" hint then disappears, and "Shipped: the PR was merged on GitHub" turns into plain "Shipped.".
- Repro:
  1. Close a feature's PR on GitHub without merging. Foundry records `pr_closed`, and the hint shows.
  2. Let other tasks run until more than 200 events are newer.
  3. The hint is gone, with the feature still in Ship.
- Why: The filter runs after the limit, not before. Query PR events directly, or keep the latest PR event per feature.
- Confidence: Verified (judged from code)

### UI11. Gaps in recent fixes U10 and U11: a hard-coded colour and loop history without loading or error states
- Severity: Low
- Area: UI (desktop) | UI (phone)
- Where: plugin/client/feature.tsx:57; plugin/client/loops.tsx:367 and :437
- What happens: U11 ("warning and failure cards use the theme's colours") missed `HeldBranch`, which still uses `borderColor: "#d97706"` instead of `tone="warning"`. U10 ("one Failed component with Retry for loops…") missed the loop page's history and diff. If `loop.history` fails, the History section just doesn't appear. Tapping "Changes from vN" shows nothing while it loads or if `loop.diff` fails: no spinner, no Failed, no Retry, so the button looks dead.
- Repro:
  1. Open a loop's page and tap "Changes from v1" on a slow or failing daemon. Nothing appears under the card.
- Why: These spots weren't moved to `Card tone`, `Failed` and `Loading` with the rest.
- Confidence: Verified (judged from code)

### UI12. Suspected: on phones, the first tap on Send, Answer or Create only closes the keyboard
- Severity: Low
- Area: UI (phone)
- Where: every screen's ScrollView (home.tsx:16, feature.tsx:15, review.tsx:16, chat.tsx:15, loops.tsx:18)
- What happens: No ScrollView sets `keyboardShouldPersistTaps="handled"`. React Native's default is "never", so with the keyboard up after typing a chat message, an answer or feedback, the first tap on the button below only dismisses the keyboard and a second tap is needed.
- Repro:
  1. On the phone app, type in the PM chat box.
  2. Tap Send. The keyboard closes and nothing is sent. Tap again to send.
- Why: The prop is missing. This is Suspected because Paseo's host ScrollView wrapper may set it by default, and its code isn't in the package.
- Confidence: Suspected (judged from code)

