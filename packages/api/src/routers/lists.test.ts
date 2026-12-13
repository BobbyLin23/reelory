import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { RPCHandler } from "@orpc/server/fetch";
import { createDb } from "@reelory/db";
import { listItems, lists } from "@reelory/db/schema";
import { eq } from "drizzle-orm";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import type { Context } from "../context";
import { createTmdbClient } from "../tmdb/client";
import { appRouter } from "./index";
import type { AppRouterClient } from "./index";

const migrations = new URL("../../../db/src/migrations/", import.meta.url);
const miniflare = new Miniflare(
  convertV4MiniflareOptions({
    d1Databases: ["DB"],
    modules: true,
    script: "export default {}",
  }),
);

const tmdb = createTmdbClient({
  apiKey: "unused",
  fetch: Object.assign(
    () => {
      throw new Error("Lists must not call TMDB");
    },
    { preconnect: fetch.preconnect },
  ),
});
const handler = new RPCHandler(appRouter);
let db: Context["db"];

beforeAll(async () => {
  const d1 = await miniflare.getD1Database("DB");
  const statements = readdirSync(migrations)
    .toSorted()
    .flatMap((directory) => {
      const sql = readFileSync(new URL(`${directory}/migration.sql`, migrations), "utf-8");
      return sql.split("--> statement-breakpoint").map((statement) => d1.prepare(statement.trim()));
    });
  await d1.batch(statements);
  db = createDb(d1);
});

afterAll(async () => {
  await miniflare.dispose();
});

const rpc = (userId: string | null): AppRouterClient =>
  createORPCClient(
    new RPCLink({
      fetch: async (request) => {
        const context = { auth: userId ? { userId } : null, db, getTmdb: () => tmdb };
        const result = await handler.handle(request, { context, prefix: "/rpc" });
        return result.matched ? result.response : new Response(null, { status: 404 });
      },
      url: "http://reelory.test/rpc",
    }),
  );

const tv = { mediaType: "tv", tmdbId: 42 } as const;
const movie = { mediaType: "movie", tmdbId: 42 } as const;
const snapshot = { genres: ["剧情"], posterPath: "/title.jpg", title: "剧集", year: 2025 };

test("rejects unauthenticated requests to every list procedure", async () => {
  const anonymous = rpc(null);
  const id = crypto.randomUUID();
  const requests = [
    anonymous.lists.overview(),
    anonymous.lists.get({ id }),
    anonymous.lists.create({ name: "Private" }),
    anonymous.lists.rename({ id, name: "Private" }),
    anonymous.lists.delete({ id }),
    anonymous.lists.addItem({ ...tv, listId: id }),
    anonymous.lists.removeItem({ ...tv, listId: id }),
    anonymous.lists.reorder({ id, itemIds: [crypto.randomUUID()] }),
    anonymous.lists.reorderLists({ ids: [id] }),
    anonymous.lists.forTitle(tv),
  ];
  for (const result of await Promise.allSettled(requests)) {
    expect(result).toMatchObject({ reason: { code: "UNAUTHORIZED" }, status: "rejected" });
  }
});

test("creates, renames, and deletes lists that only their owner can reach", async () => {
  const alice = rpc("lists-alice");
  const bob = rpc("lists-bob");
  const created = await alice.lists.create({ name: "  Film history  " });
  const bobList = await bob.lists.create({ name: "Bob's list" });

  expect(created).toMatchObject({ name: "Film history" });
  expect(await bob.lists.overview()).toEqual([expect.objectContaining({ id: bobList.id })]);

  const foreignCalls = [
    bob.lists.get({ id: created.id }),
    bob.lists.rename({ id: created.id, name: "Hijacked" }),
    bob.lists.delete({ id: created.id }),
    bob.lists.addItem({ ...tv, listId: created.id }),
    bob.lists.removeItem({ ...tv, listId: created.id }),
  ];
  for (const result of await Promise.allSettled(foreignCalls)) {
    expect(result).toMatchObject({ reason: { code: "NOT_FOUND" }, status: "rejected" });
  }

  expect(await bob.lists.get({ id: bobList.id })).toEqual({
    id: bobList.id,
    items: [],
    name: "Bob's list",
  });
  expect(await alice.lists.get({ id: created.id })).toEqual({
    id: created.id,
    items: [],
    name: "Film history",
  });

  const renamed = await alice.lists.rename({ id: created.id, name: "Cinema canon" });
  expect(renamed).toMatchObject({ id: created.id, name: "Cinema canon" });
  expect(await alice.lists.overview()).toEqual([
    { id: created.id, itemCount: 0, name: "Cinema canon", preview: [] },
  ]);

  await alice.lists.create({ name: "Second list" });
  expect(await alice.lists.overview()).toHaveLength(2);

  await alice.lists.delete({ id: created.id });
  expect(await alice.lists.overview()).toEqual([
    expect.objectContaining({ itemCount: 0, name: "Second list" }),
  ]);
  await expect(alice.lists.get({ id: created.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("rejects a list without a name", async () => {
  const alice = rpc("lists-names");
  await expect(alice.lists.create({ name: "   " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const list = await alice.lists.create({ name: "Named" });
  await expect(alice.lists.rename({ id: list.id, name: "" })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
});

test("keeps insertion order and never adds the same title twice", async () => {
  const alice = rpc("lists-order");
  const list = await alice.lists.create({ name: "Ordered" });
  const first = { mediaType: "movie", tmdbId: 1 } as const;
  const second = { mediaType: "tv", tmdbId: 2 } as const;
  const third = { mediaType: "movie", tmdbId: 3 } as const;

  expect(await alice.lists.addItem({ ...third, listId: list.id })).toEqual({ added: true });
  expect(await alice.lists.addItem({ ...first, listId: list.id })).toEqual({ added: true });
  expect(await alice.lists.addItem({ ...second, listId: list.id })).toEqual({ added: true });
  expect(await alice.lists.addItem({ ...first, listId: list.id })).toEqual({ added: false });

  const ordered = await alice.lists.get({ id: list.id });
  expect(ordered.items.map(({ mediaType, tmdbId }) => `${mediaType}:${tmdbId}`)).toEqual([
    "movie:3",
    "movie:1",
    "tv:2",
  ]);

  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 4 });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 5 });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 6 });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 7 });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 8 });
  const [summary] = await alice.lists.overview();
  expect(summary).toMatchObject({ itemCount: 8 });
  expect(summary?.preview.map(({ tmdbId }) => tmdbId)).toEqual([3, 1, 2, 4]);

  expect(await alice.lists.removeItem({ ...first, listId: list.id })).toEqual({ removed: true });
  expect(await alice.lists.removeItem({ ...first, listId: list.id })).toEqual({ removed: false });
  const remaining = await alice.lists.get({ id: list.id });
  expect(remaining.items.map(({ tmdbId }) => tmdbId)).toEqual([3, 2, 4, 5, 6, 7, 8]);
});

test("gives concurrent appends distinct positions in the persisted order", async () => {
  const client = rpc("lists-concurrent-appends");
  const { id: listId } = await client.lists.create({ name: "Concurrent appends" });
  const appends = await Promise.all(
    [3, 5, 8, 13].map((tmdbId) => client.lists.addItem({ listId, mediaType: "movie", tmdbId })),
  );
  expect(appends).toEqual(Array.from({ length: 4 }, () => ({ added: true })));
  const rows = await db.select().from(listItems).where(eq(listItems.listId, listId));
  expect(rows.map(({ position }) => position).toSorted((a, b) => a - b)).toEqual([0, 1, 2, 3]);
});

test("reorders a list, keeps it after reload, and shows the new order in the preview", async () => {
  const alice = rpc("lists-reorder");
  const list = await alice.lists.create({ name: "Ranked" });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 1 });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 2 });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 3 });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 4 });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 5 });
  const before = await alice.lists.get({ id: list.id });
  expect(before.items.map(({ tmdbId }) => tmdbId)).toEqual([1, 2, 3, 4, 5]);

  const reversed = before.items.map(({ id }) => id).toReversed();
  expect(await alice.lists.reorder({ id: list.id, itemIds: reversed })).toEqual({ reordered: 5 });

  // A second read is a new request, so this is the saved order rather than client state.
  const after = await alice.lists.get({ id: list.id });
  expect(after.items.map(({ id }) => id)).toEqual(reversed);
  expect(after.items.map(({ tmdbId }) => tmdbId)).toEqual([5, 4, 3, 2, 1]);

  const stored = await db.select().from(listItems).where(eq(listItems.listId, list.id));
  expect(stored.map(({ position, tmdbId }) => `${position}:${tmdbId}`).toSorted()).toEqual([
    "0:5",
    "1:4",
    "2:3",
    "3:2",
    "4:1",
  ]);

  const [summary] = await alice.lists.overview();
  expect(summary?.preview.map(({ tmdbId }) => tmdbId)).toEqual([5, 4, 3, 2]);

  // A later addition still goes to the end, after the titles the user arranged.
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 6 });
  const appended = await alice.lists.get({ id: list.id });
  expect(appended.items.map(({ tmdbId }) => tmdbId)).toEqual([5, 4, 3, 2, 1, 6]);
});

test("reorders the lists themselves and leaves the titles inside them in place", async () => {
  const alice = rpc("lists-overview-order");
  const first = await alice.lists.create({ name: "First" });
  const second = await alice.lists.create({ name: "Second" });
  const third = await alice.lists.create({ name: "Third" });

  // Until the user arranges them, the newest list reads first.
  const initial = await alice.lists.overview();
  expect(initial.map(({ name }) => name)).toEqual(["Third", "Second", "First"]);

  await alice.lists.addItem({ listId: second.id, mediaType: "movie", tmdbId: 1 });
  await alice.lists.addItem({ listId: second.id, mediaType: "movie", tmdbId: 2 });
  const before = await alice.lists.get({ id: second.id });
  const titlesBefore = before.items.map(({ id }) => id);

  expect(await alice.lists.reorderLists({ ids: [first.id, second.id, third.id] })).toEqual({
    reordered: 3,
  });

  // A fresh client reads the saved arrangement rather than this caller's state.
  const reloaded = rpc("lists-overview-order");
  const reloadedOverview = await reloaded.lists.overview();
  expect(reloadedOverview.map(({ name }) => name)).toEqual(["First", "Second", "Third"]);
  const membership = await reloaded.lists.forTitle(movie);
  expect(membership.map(({ name }) => name)).toEqual(["First", "Second", "Third"]);

  const stored = await db.select().from(lists).where(eq(lists.userId, "lists-overview-order"));
  expect(stored.map(({ name, position }) => `${name}:${position}`).toSorted()).toEqual([
    "First:0",
    "Second:1",
    "Third:2",
  ]);

  const reordered = await alice.lists.get({ id: second.id });
  expect(reordered.items.map(({ id }) => id)).toEqual(titlesBefore);
  const arranged = await alice.lists.overview();
  const summary = arranged.find(({ id }) => id === second.id);
  expect(summary?.preview.map(({ tmdbId }) => tmdbId)).toEqual([1, 2]);

  // A list created afterwards still reads first, as it did before lists were movable.
  const fourth = await alice.lists.create({ name: "Fourth" });
  const withFourth = await alice.lists.overview();
  expect(withFourth.map(({ name }) => name)).toEqual(["Fourth", "First", "Second", "Third"]);
  expect(
    await alice.lists.reorderLists({ ids: [fourth.id, third.id, second.id, first.id] }),
  ).toEqual({
    reordered: 4,
  });
});

test("rejects reordering to a stale or foreign set of lists", async () => {
  const alice = rpc("lists-overview-guard");
  const bob = rpc("lists-overview-guard-bob");
  const first = await alice.lists.create({ name: "One" });
  const second = await alice.lists.create({ name: "Two" });
  await bob.lists.create({ name: "Bob's list" });

  await expect(alice.lists.reorderLists({ ids: [first.id, first.id] })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  // A list created in another tab is missing from this set.
  await expect(alice.lists.reorderLists({ ids: [first.id] })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  // Bob cannot arrange Alice's lists, and Alice's order stays as it was.
  await expect(bob.lists.reorderLists({ ids: [second.id, first.id] })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  const guarded = await alice.lists.overview();
  expect(guarded.map(({ id }) => id)).toEqual([second.id, first.id]);
});

test("marks only titles on the caller's Watched shelf, and unwatching clears the mark", async () => {
  const alice = rpc("lists-watched-alice");
  const bob = rpc("lists-watched-bob");
  const list = await alice.lists.create({ name: "Seen and queued" });
  const seen = { mediaType: "movie", tmdbId: 301 } as const;
  const queued = { mediaType: "movie", tmdbId: 302 } as const;
  const loggedOnly = { mediaType: "tv", tmdbId: 303 } as const;
  const watchedByBob = { mediaType: "movie", tmdbId: 304 } as const;
  for (const title of [seen, queued, loggedOnly, watchedByBob]) {
    await alice.lists.addItem({ ...title, listId: list.id });
  }

  await alice.library.setStatus({ ...seen, snapshot, status: "watched" });
  await alice.library.setStatus({ ...queued, snapshot, status: "want" });
  await alice.watch.log({ ...loggedOnly, episode: 1, season: 1 });
  await bob.library.setStatus({ ...watchedByBob, snapshot, status: "watched" });

  const marks = async () => {
    const { items } = await alice.lists.get({ id: list.id });
    return Object.fromEntries(
      items.map(({ mediaType, tmdbId, watched }) => [`${mediaType}:${tmdbId}`, watched]),
    );
  };

  // A watch log alone leaves a series in Watching, and another user's Watched
  // shelf is not Alice's, so neither gets the sign.
  expect(await marks()).toEqual({
    "movie:301": true,
    "movie:302": false,
    "movie:304": false,
    "tv:303": false,
  });

  // The watch log survives Unwatch, but the sign follows the Watched shelf.
  await alice.watch.log(seen);
  expect(await alice.library.unwatch(seen)).toEqual({ removed: true });
  expect(await alice.watch.list(seen)).toHaveLength(1);
  expect(await marks()).toEqual({
    "movie:301": false,
    "movie:302": false,
    "movie:304": false,
    "tv:303": false,
  });
});

test("rejects reordering a foreign list or a stale item set", async () => {
  const alice = rpc("lists-reorder-owner");
  const bob = rpc("lists-reorder-other");
  const list = await alice.lists.create({ name: "Alice's ranking" });
  await alice.lists.addItem({ listId: list.id, mediaType: "movie", tmdbId: 11 });
  await alice.lists.addItem({ listId: list.id, mediaType: "tv", tmdbId: 12 });
  const { items } = await alice.lists.get({ id: list.id });
  const [first, second] = items;
  if (first === undefined || second === undefined) {
    throw new Error("The list should hold two titles");
  }

  await expect(
    bob.lists.reorder({ id: list.id, itemIds: [second.id, first.id] }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });

  const bobList = await bob.lists.create({ name: "Bob's ranking" });
  await bob.lists.addItem({ listId: bobList.id, mediaType: "movie", tmdbId: 21 });
  const bobListItems = await bob.lists.get({ id: bobList.id });
  const [bobFirst] = bobListItems.items;
  if (bobFirst === undefined) {
    throw new Error("Bob's list should hold one title");
  }

  // Borrowing another list's item id must not move anything.
  await expect(
    bob.lists.reorder({ id: bobList.id, itemIds: [bobFirst.id, first.id] }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    alice.lists.reorder({ id: list.id, itemIds: [first.id, first.id, second.id] }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(alice.lists.reorder({ id: list.id, itemIds: [first.id] })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });

  const aliceAfter = await alice.lists.get({ id: list.id });
  expect(aliceAfter.items.map(({ id }) => id)).toEqual([first.id, second.id]);
  const bobAfter = await bob.lists.get({ id: bobList.id });
  expect(bobAfter.items.map(({ id }) => id)).toEqual([bobFirst.id]);
});

test("marks which of a user's lists hold a title", async () => {
  const alice = rpc("lists-membership");
  const bob = rpc("lists-membership-bob");
  const holds = await alice.lists.create({ name: "Holds it" });
  const empty = await alice.lists.create({ name: "Empty" });
  await bob.lists.create({ name: "Bob's" });
  await alice.lists.addItem({ ...tv, listId: holds.id });

  const membership = await alice.lists.forTitle(tv);
  expect(membership).toHaveLength(2);
  expect(membership).toEqual(
    expect.arrayContaining([
      { hasTitle: true, id: holds.id, name: "Holds it" },
      { hasTitle: false, id: empty.id, name: "Empty" },
    ]),
  );
  expect(await alice.lists.forTitle(movie)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ hasTitle: false, id: holds.id }),
      expect.objectContaining({ hasTitle: false, id: empty.id }),
    ]),
  );
});

test("deleting a list keeps library entries and watch history intact", async () => {
  const alice = rpc("lists-delete");
  await alice.library.setStatus({ ...tv, snapshot, status: "watched" });
  const watch = await alice.watch.log({ ...tv, rating: 9, watchedOn: "2026-11-20" });
  const list = await alice.lists.create({ name: "To delete" });
  await alice.lists.addItem({ ...tv, listId: list.id });
  await alice.lists.addItem({ ...movie, listId: list.id });

  await alice.lists.delete({ id: list.id });

  expect(await alice.library.list({ mediaType: "tv", tmdbId: tv.tmdbId })).toHaveLength(1);
  expect(await alice.watch.list(tv)).toEqual([expect.objectContaining({ id: watch.id })]);
  expect(await alice.lists.overview()).toEqual([]);
  expect(await db.select().from(listItems).where(eq(listItems.listId, list.id))).toHaveLength(0);
});
