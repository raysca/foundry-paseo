// Installs and plugin updates never corrupt or wipe an existing Foundry database: every past schema
// upgrades with its data intact and a backup beside it; newer or foreign databases are refused untouched;
// a failing migration rolls back to the last good version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BACKUPS_KEPT, MIGRATIONS, SCHEMA_VERSION, Store, backupsNewestFirst } from "../server/core/store";

const dir = () => mkdtempSync(join(tmpdir(), "foundry-upgrade-"));

/** A database as an older plugin left it: the first `k` migrations, schema_version k, and some data. */
function atVersion(path: string, k: number) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode=WAL;");
  db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  for (let i = 0; i < k; i++) db.exec(MIGRATIONS[i]!);
  db.prepare("INSERT INTO meta(key,value) VALUES('schema_version',?)").run(String(k));
  db.exec(`INSERT INTO projects(id,key,name,repo,base_ref) VALUES(1,'SHT','Shout','/tmp/shout','main');
           INSERT INTO features(id,project_id,slug,title,idea,branch,stage) VALUES(1,1,'shout-mode','Shout mode','Shout','foundry/feature/shout-mode','done');
           INSERT INTO issues(key,project_id,feature_id,origin,title,status) VALUES('SHT-1',1,1,'feature','Add shout()','Done');
           INSERT INTO events(actor,kind,project_id) VALUES('you','project_created',1);`);
  // Chat from before, once the schema has it: it counts as read after the upgrade (schema 19).
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='chat'").get()) db.exec("INSERT INTO chat(project_id,thread,role,text) VALUES(1,'main','pm','Hello')");
  // From schema 19 on, the install had read it (chat_reads records that).
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='chat_reads'").get()) db.exec("INSERT INTO chat_reads(project_id,thread,read_id) SELECT project_id, thread, MAX(id) FROM chat GROUP BY project_id, thread");
  // A shipped feature's head, once the schema records one.
  if ((db.prepare("SELECT COUNT(*) n FROM pragma_table_info('features') WHERE name='head_sha'").get() as { n: number }).n) db.exec("UPDATE features SET head_sha='abc123'");
  db.close();
}

const backups = (d: string) => readdirSync(d).filter((f) => f.startsWith("foundry.db.backup-"));

for (let k = 1; k < SCHEMA_VERSION; k++) {
  test(`an install at schema ${k} upgrades to ${SCHEMA_VERSION} with its data and a backup`, () => {
    const d = dir();
    const path = join(d, "foundry.db");
    atVersion(path, k);
    const s = new Store(path);
    assert.equal(s.get<{ value: string }>("SELECT value FROM meta WHERE key='schema_version'")!.value, String(SCHEMA_VERSION));
    assert.equal(s.projects()[0]!.key, "SHT");
    assert.equal(s.feature(1)!.title, "Shout mode");
    assert.equal(s.issue("SHT-1")!.status, "Done");
    // Projects from before schema 11 keep merging locally; one made at 11 or later has ship_mode already.
    assert.equal(s.projects()[0]!.ship_mode, k < 11 ? "local_merge" : "pr", "a project from before keeps merging locally");
    assert.equal(s.feature(1)!.round, 1, "a feature from before is on its first delivery");
    // A feature that had tasks before schema 13 becomes a one-slice feature, its tasks in that slice.
    const sl = s.slices(1);
    if (k < 13) {
      assert.deepEqual(sl.map((x) => [x.n, x.title, x.branch]), [[1, "Shout mode", "foundry/feature/shout-mode"]]);
      assert.equal(s.issue("SHT-1")!.slice_id, sl[0]!.id);
    }
    // Schema 14: no task has automatic retries yet. Schema 15: no follow-ups queued, not discovered work.
    assert.deepEqual([s.issue("SHT-1")!.retries, s.issue("SHT-1")!.retry_at], [0, null]);
    assert.equal(s.issue("SHT-1")!.found_in, null);
    assert.equal(s.get<{ n: number }>("SELECT COUNT(*) n FROM followups")!.n, 0);
    // Schema 16: no loop versions recorded yet; tasks are unpinned until Foundry next reads their loops.
    assert.equal(s.get<{ n: number }>("SELECT COUNT(*) n FROM loop_versions")!.n, 0);
    assert.equal(s.issue("SHT-1")!.loop_version_id, null);
    // Schema 17: no drafts in the loop designer.
    assert.equal(s.get<{ n: number }>("SELECT COUNT(*) n FROM loop_drafts")!.n, 0);
    // Schema 18: a slice marked shipped by schema 13 has the feature's head as its shipped_sha.
    if (k < 13) assert.equal(s.slices(1)[0]!.status, "shipped");
    if (k < 13 && k >= 3) {
      assert.equal(s.slices(1)[0]!.shipped_sha, "abc123");
    }
    // Schema 19: chat you had before the upgrade is read; nothing shows as unread on the sidebar.
    assert.deepEqual(s.unreadChat(), []);
    // Schema 20: no milestones yet; a feature from before is in none.
    assert.equal(s.get<{ n: number }>("SELECT COUNT(*) n FROM milestones")!.n, 0);
    assert.equal(s.feature(1)!.milestone_id, null);
    s.close();
    const b = backups(d);
    assert.equal(b.length, 1);
    assert.match(b[0]!, new RegExp(`^foundry\\.db\\.backup-v${k}-`));
    const copy = new DatabaseSync(join(d, b[0]!));
    assert.equal((copy.prepare("SELECT value FROM meta WHERE key='schema_version'").get() as any).value, String(k), "the backup is the database as it was");
    assert.equal((copy.prepare("SELECT COUNT(*) n FROM issues").get() as any).n, 1);
    copy.close();
  });
}

test("reopening a current database changes nothing and makes no backup", () => {
  const d = dir();
  const path = join(d, "foundry.db");
  new Store(path).close();
  new Store(path).close();
  assert.equal(backups(d).length, 0);
});

test("a database from a newer plugin is refused byte for byte untouched", () => {
  const d = dir();
  const path = join(d, "foundry.db");
  const s = new Store(path);
  s.run("UPDATE meta SET value=? WHERE key='schema_version'", String(SCHEMA_VERSION + 1));
  s.close();
  const before = readFileSync(path);
  assert.throws(() => new Store(path), (e: any) => e.code === "STORE_TOO_NEW");
  assert.deepEqual(readFileSync(path), before);
  assert.equal(backups(d).length, 0);
});

test("a failing migration rolls back: the version and data stay as they were, and the backup is there", () => {
  const d = dir();
  const path = join(d, "foundry.db");
  const last = 16;
  atVersion(path, last);
  // Something in the way of the loop designer migration's second step: its first (the loop_drafts table) must not stay.
  const db = new DatabaseSync(path);
  db.exec("ALTER TABLE loop_versions ADD COLUMN note TEXT");
  db.close();
  assert.throws(() => new Store(path), (e: any) => e.code === "MIGRATION_FAILED" && new RegExp(`unchanged at schema ${last}`).test(e.message));
  const after = new DatabaseSync(path);
  assert.equal((after.prepare("SELECT value FROM meta WHERE key='schema_version'").get() as any).value, String(last));
  assert.equal((after.prepare("SELECT COUNT(*) n FROM issues").get() as any).n, 1);
  assert.ok(!after.prepare("SELECT 1 FROM sqlite_master WHERE name='loop_drafts'").get(), "no part of the failed migration stayed");
  after.close();
  assert.equal(backups(d).length, 1);
  // Every later start fails the same way, and still makes no second copy of the same database (BUGS I4).
  assert.throws(() => new Store(path), (e: any) => e.code === "MIGRATION_FAILED");
  assert.equal(backups(d).length, 1);
});

test("an upgrade that fails part way says the database moved on, and names the copy to restore (BUGS IN3)", () => {
  const d = dir();
  const path = join(d, "foundry.db");
  atVersion(path, 17);
  // Something in the way of the step to schema 19 (its chat_reads table): the step to 18 applies first.
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE chat_reads (x INTEGER)");
  db.close();
  let err: any;
  assert.throws(() => new Store(path), (e: any) => ((err = e), e.code === "MIGRATION_FAILED"));
  assert.equal(err.detail.partial, true);
  assert.equal(err.detail.from_schema, 17);
  assert.equal(err.detail.at_schema, 18);
  assert.match(String(err.detail.backup), /foundry\.db\.backup-v17-/);
  assert.ok(existsSync(err.detail.backup));
  assert.match(err.message, /schema 17 got to schema 18/);
  assert.doesNotMatch(err.message, /unchanged/);
});

test("a file that is not a database is refused with its own code, untouched (BUGS I2)", () => {
  const d = dir();
  const path = join(d, "foundry.db");
  writeFileSync(path, "this is not sqlite, but it is long enough to have a header and then some more bytes".repeat(20));
  const before = readFileSync(path);
  assert.throws(() => new Store(path), (e: any) => e.code === "STORE_UNREADABLE");
  assert.deepEqual(readFileSync(path), before);
});

test(`only the newest ${BACKUPS_KEPT} backups are kept`, () => {
  const d = dir();
  const path = join(d, "foundry.db");
  for (let i = 0; i < BACKUPS_KEPT + 2; i++) {
    const f = join(d, `foundry.db.backup-v1-2026010${i}T000000`);
    writeFileSync(f, "old");
    utimesSync(f, new Date(2026, 0, 1 + i), new Date(2026, 0, 1 + i));
  }
  atVersion(path, 2);
  new Store(path).close();
  const b = backups(d);
  assert.equal(b.length, BACKUPS_KEPT);
  assert.ok(b.some((f) => f.startsWith("foundry.db.backup-v1-2026") && !f.includes("20260100")), "the oldest went first");
  assert.ok(!existsSync(join(d, "foundry.db.backup-v1-20260100T000000")));
});

test("safe mode names the newest backup by when it was taken, not by name (BUGS IN4)", () => {
  const d = dir();
  const at = (name: string, day: number) => {
    writeFileSync(join(d, name), "");
    const t = new Date(Date.UTC(2026, 0, day));
    utimesSync(join(d, name), t, t);
  };
  at("foundry.db.backup-v9-20260101T000000", 1);
  at("foundry.db.backup-v18-20261001T000000", 2);
  at("foundry.db.backup-v19-20261101T000000", 3);
  assert.deepEqual(backupsNewestFirst(d).map((p) => p.slice(d.length + 1)), ["foundry.db.backup-v19-20261101T000000", "foundry.db.backup-v18-20261001T000000", "foundry.db.backup-v9-20260101T000000"]);
  assert.deepEqual(backupsNewestFirst(join(d, "missing")), []);
});
