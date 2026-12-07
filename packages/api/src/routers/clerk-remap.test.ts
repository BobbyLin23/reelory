import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import { assert, integer, property, tuple, uuid } from "fast-check";

const migrations = new URL("../../../db/src/migrations/", import.meta.url);
const ownershipTables = ["library_entries", "watch_entries", "lists", "user_preferences"] as const;
const remapBlock = /### Existing user data[\s\S]*?```sql\n(?<sql>[\s\S]+?)\n```/u;

test("moves all Clerk-owned data and reverses the move without changing list items", async () => {
  const readme = await Bun.file(new URL("../../../../README.md", import.meta.url)).text();
  const remap = remapBlock.exec(readme)?.groups?.sql;
  if (!remap) {
    throw new Error("The Clerk runbook has no user-ID remap SQL");
  }
  const schema = await Promise.all([
    Bun.file(new URL("20261119121921_melodic_satana/migration.sql", migrations)).text(),
    Bun.file(new URL("20261120070619_regular_post/migration.sql", migrations)).text(),
  ]);
  assert(
    property(
      tuple(uuid(), uuid(), uuid()).map(
        ([dev, prod, other]) => [`dev_${dev}`, `prod_${prod}`, `other_${other}`] as const,
      ),
      integer({ max: 100, min: 1 }),
      ([dev, prod, other], titleId) => {
        const db = new Database(":memory:", { strict: true });
        try {
          db.exec("PRAGMA foreign_keys = ON");
          for (const migration of schema) {
            db.exec(migration.replaceAll("--> statement-breakpoint", "\n"));
          }
          for (const user of [dev, other]) {
            db.run(
              "INSERT INTO library_entries (id, user_id, tmdb_id, media_type, status, title, created_at, updated_at) VALUES (?, ?, ?, 'movie', 'watched', 'Film', 1, 2)",
              [user, user, titleId],
            );
            db.run(
              "INSERT INTO watch_entries (id, user_id, tmdb_id, media_type, rating, review, created_at) VALUES (?, ?, ?, 'movie', 8, 'Keep this', 3)",
              [user, user, titleId],
            );
            db.run(
              "INSERT INTO lists (id, user_id, name, created_at) VALUES (?, ?, 'Keepers', 4)",
              [user, user],
            );
            db.run(
              "INSERT INTO list_items (id, list_id, tmdb_id, media_type, position, added_at) VALUES (?, ?, ?, 'movie', 0, 5)",
              [user, user, titleId],
            );
            db.run(
              "INSERT INTO user_preferences (user_id, region, language, updated_at) VALUES (?, 'CN', 'zh-CN', 6)",
              [user],
            );
          }
          const ownedBy = (id: string) =>
            ownershipTables.map((table) =>
              db
                .query<{ user_id: string }, [string]>(`SELECT * FROM ${table} WHERE user_id = ?`)
                .all(id),
            );
          const runRemap = (oldId: string, newId: string) => {
            for (const statement of remap
              .split(";")
              .map((part) => part.trim())
              .filter(Boolean)) {
              db.query<unknown, { new: string; old: string }>(statement).run({
                new: newId,
                old: oldId,
              });
            }
          };
          const original = ownedBy(dev);
          const unrelated = ownedBy(other);
          const items = db.query("SELECT * FROM list_items ORDER BY id");
          const originalItems = items.all();

          runRemap(dev, prod);
          expect(ownedBy(dev)).toEqual([[], [], [], []]);
          expect(ownedBy(prod)).toEqual(
            original.map((rows) => rows.map((row) => ({ ...row, user_id: prod }))),
          );
          expect(ownedBy(other)).toEqual(unrelated);
          expect(items.all()).toEqual(originalItems);

          runRemap(prod, dev);
          expect(ownedBy(prod)).toEqual([[], [], [], []]);
          expect(ownedBy(dev)).toEqual(original);
          expect(ownedBy(other)).toEqual(unrelated);
          expect(items.all()).toEqual(originalItems);
        } finally {
          db.close();
        }
      },
    ),
    { numRuns: 25 },
  );
});
