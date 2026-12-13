import { ORPCError } from "@orpc/server";
import { libraryEntries, listItems, lists } from "@reelory/db/schema";
import type { MediaType } from "@reelory/db/schema";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import type { Context } from "../context";
import { protectedProcedure } from "../index";
import { titleKey } from "./title-key";

/** Poster collages show the first few titles, so the Lists tab never reads a whole list. */
const PREVIEW_SIZE = 4;

export interface ListSummary {
  id: string;
  itemCount: number;
  name: string;
  preview: { mediaType: MediaType; tmdbId: number }[];
}

const listId = z.uuid();

const listName = z
  .string()
  .trim()
  .min(1, { message: "Give the list a name." })
  .max(100, { message: "Keep the name under 100 characters." });

const ownedList = (userId: string, id: string) => and(eq(lists.id, id), eq(lists.userId, userId));

/**
 * The user's arrangement decides the order; equal positions fall back to the
 * newest list, so an unordered account reads the same as before it could drag.
 */
const listOrder = [asc(lists.position), desc(lists.createdAt), desc(lists.id)];

const requireOwnedList = async (db: Context["db"], userId: string, id: string) => {
  const list = await db.select().from(lists).where(ownedList(userId, id)).get();
  if (!list) {
    throw new ORPCError("NOT_FOUND");
  }
  return list;
};

export const listsRouter = {
  addItem: protectedProcedure
    .input(titleKey.extend({ listId }))
    .handler(async ({ context, input }) => {
      const list = await requireOwnedList(context.db, context.auth.userId, input.listId);
      // Computing the position inside the insert serializes concurrent appends.
      const inserted = await context.db.get<{ id: string }>(sql`
        insert into ${listItems} (id, list_id, media_type, tmdb_id, added_at, position)
        select ${crypto.randomUUID()}, id, ${input.mediaType}, ${input.tmdbId}, ${Date.now()},
          (select coalesce(max(position), -1) + 1 from ${listItems} where list_id = ${list.id})
        from ${lists} where ${ownedList(context.auth.userId, list.id)}
        on conflict (list_id, tmdb_id, media_type) do nothing
        returning id
      `);

      return { added: inserted !== undefined };
    }),

  create: protectedProcedure.input(z.object({ name: listName })).handler(({ context, input }) =>
    context.db
      .insert(lists)
      .values({
        name: input.name,
        // A new list reads first, ahead of the arrangement the user saved.
        position: sql`(select coalesce(min(position), 0) - 1 from ${lists}
            where ${lists.userId} = ${context.auth.userId})`,
        userId: context.auth.userId,
      })
      .returning()
      .get(),
  ),

  // Items cascade from the list; library entries and watch records are unrelated rows.
  delete: protectedProcedure.input(z.object({ id: listId })).handler(async ({ context, input }) => {
    const deleted = await context.db
      .delete(lists)
      .where(ownedList(context.auth.userId, input.id))
      .returning({ id: lists.id })
      .get();
    if (!deleted) {
      throw new ORPCError("NOT_FOUND");
    }
    return deleted;
  }),

  // The title page needs to know which of the user's lists already hold this title.
  forTitle: protectedProcedure.input(titleKey).handler(async ({ context, input }) => {
    const rows = await context.db
      .select({ id: lists.id, itemId: listItems.id, name: lists.name })
      .from(lists)
      .leftJoin(
        listItems,
        and(
          eq(listItems.listId, lists.id),
          eq(listItems.tmdbId, input.tmdbId),
          eq(listItems.mediaType, input.mediaType),
        ),
      )
      .where(eq(lists.userId, context.auth.userId))
      .orderBy(...listOrder);

    return rows.map((row) => ({
      hasTitle: row.itemId !== null,
      id: row.id,
      name: row.name,
    }));
  }),

  get: protectedProcedure.input(z.object({ id: listId })).handler(async ({ context, input }) => {
    const list = await requireOwnedList(context.db, context.auth.userId, input.id);
    // Watched is the shelf the title sits on, not its watch history: unwatching
    // removes the shelf entry but keeps the log, and must clear this mark too.
    const rows = await context.db
      .select({
        id: listItems.id,
        mediaType: listItems.mediaType,
        tmdbId: listItems.tmdbId,
        watchedEntryId: libraryEntries.id,
      })
      .from(listItems)
      .leftJoin(
        libraryEntries,
        and(
          eq(libraryEntries.userId, context.auth.userId),
          eq(libraryEntries.tmdbId, listItems.tmdbId),
          eq(libraryEntries.mediaType, listItems.mediaType),
          eq(libraryEntries.status, "watched"),
        ),
      )
      .where(eq(listItems.listId, list.id))
      .orderBy(asc(listItems.position), asc(listItems.addedAt), asc(listItems.id));

    return {
      id: list.id,
      items: rows.map(({ watchedEntryId, ...item }) => ({
        ...item,
        watched: watchedEntryId !== null,
      })),
      name: list.name,
    };
  }),

  // Every list belongs to one user, in the order the user arranged them. Titles
  // inside a list stay in the order they were added, and the preview repeats that
  // order so a collage shows the first four additions.
  overview: protectedProcedure.handler(({ context }): Promise<ListSummary[]> =>
    context.db
      .select({
        id: lists.id,
        itemCount: sql<number>`(select count(*) from ${listItems}
            where ${listItems.listId} = ${lists.id})`,
        name: lists.name,
        preview:
          sql<string>`(select json_group_array(json_object('mediaType', media_type, 'tmdbId', tmdb_id))
            from (select ${listItems.mediaType}, ${listItems.tmdbId} from ${listItems}
              where ${listItems.listId} = ${lists.id}
              order by ${listItems.position}, ${listItems.addedAt}, ${listItems.id}
              limit ${PREVIEW_SIZE}))`.mapWith(
            (value: string) => JSON.parse(value) as ListSummary["preview"],
          ),
      })
      .from(lists)
      .where(eq(lists.userId, context.auth.userId))
      .orderBy(...listOrder)
      .all(),
  ),

  removeItem: protectedProcedure
    .input(titleKey.extend({ listId }))
    .handler(async ({ context, input }) => {
      const list = await requireOwnedList(context.db, context.auth.userId, input.listId);
      const removed = await context.db
        .delete(listItems)
        .where(
          and(
            eq(listItems.listId, list.id),
            eq(listItems.tmdbId, input.tmdbId),
            eq(listItems.mediaType, input.mediaType),
          ),
        )
        .returning({ id: listItems.id })
        .get();
      return { removed: removed !== undefined };
    }),

  rename: protectedProcedure
    .input(z.object({ id: listId, name: listName }))
    .handler(async ({ context, input }) => {
      const updated = await context.db
        .update(lists)
        .set({ name: input.name })
        .where(ownedList(context.auth.userId, input.id))
        .returning()
        .get();
      if (!updated) {
        throw new ORPCError("NOT_FOUND");
      }
      return updated;
    }),

  // The client sends the whole list back in its new order, so one write decides
  // every position. A list that changed in another tab fails instead of applying
  // a partial order to items the caller never saw.
  reorder: protectedProcedure
    .input(z.object({ id: listId, itemIds: z.array(z.uuid()).min(1) }))
    .handler(async ({ context, input }) => {
      const list = await requireOwnedList(context.db, context.auth.userId, input.id);
      const givenIds = new Set(input.itemIds);
      if (givenIds.size !== input.itemIds.length) {
        throw new ORPCError("BAD_REQUEST", {
          message: "The list changed. Reload it and try again.",
        });
      }

      // Equal cardinality plus no missing ID proves this is a permutation of the
      // current list. Check both against the same snapshot that applies the order.
      const reordered = await context.db.all<{ id: string }>(sql`
        with desired as (select key as position, value as id from json_each(${JSON.stringify(input.itemIds)})),
        current as materialized (select id from ${listItems} where list_id = ${list.id})
        update ${listItems}
        set position = desired.position
        from desired
        where ${listItems.listId} = ${list.id} and ${listItems.id} = desired.id
          and (select count(*) from current) = ${givenIds.size}
          and not exists (select id from desired except select id from current)
        returning id
      `);
      if (reordered.length === 0) {
        throw new ORPCError("BAD_REQUEST", {
          message: "The list changed. Reload it and try again.",
        });
      }
      return { reordered: reordered.length };
    }),

  // The client sends every list id in its new order, so one write decides the
  // whole arrangement. A list added or removed in another tab fails instead of
  // saving an order over lists the caller never saw.
  reorderLists: protectedProcedure
    .input(z.object({ ids: z.array(listId).min(1) }))
    .handler(async ({ context, input }) => {
      const givenIds = new Set(input.ids);
      if (givenIds.size !== input.ids.length) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Your lists changed. Reload them and try again.",
        });
      }

      // Equal cardinality plus no missing id proves these are the caller's lists.
      // Both checks read the same snapshot that applies the order.
      const reordered = await context.db.all<{ id: string }>(sql`
        with desired as (select key as position, value as id from json_each(${JSON.stringify(input.ids)})),
        current as materialized (select id from ${lists} where user_id = ${context.auth.userId})
        update ${lists}
        set position = desired.position
        from desired
        where ${lists.userId} = ${context.auth.userId} and ${lists.id} = desired.id
          and (select count(*) from current) = ${givenIds.size}
          and not exists (select id from desired except select id from current)
        returning id
      `);
      if (reordered.length === 0) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Your lists changed. Reload them and try again.",
        });
      }
      return { reordered: reordered.length };
    }),
};
