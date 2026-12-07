import { ORPCError } from "@orpc/server";
import { LIBRARY_STATUSES, libraryEntries, watchEntries } from "@reelory/db/schema";
import { and, count, desc, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../index";
import { titleKey } from "./title-key";

const status = z.enum(LIBRARY_STATUSES);
/** Old snapshots get their production title one home load at a time. */
const BACKFILL_LIMIT = 50;

const snapshot = z.object({
  genres: z.array(z.string().trim().min(1).max(100)).max(50),
  originalTitle: z.string().trim().min(1).max(500).nullable().optional(),
  posterPath: z
    .string()
    .regex(/^\/[\w-]+\.[a-zA-Z0-9]+$/u)
    .max(255)
    .nullable(),
  title: z.string().trim().min(1).max(500),
  year: z.int().min(1).max(9999).nullable(),
});

interface WatchSummary {
  createdAt: Date;
  episode: number | null;
  id: string;
  rating: number | null;
  season: number | null;
  tags: string[];
  watchedOn: string | null;
}

/** A watch with no remembered day still counts from the day it was logged. */
const watchRecency = (watch: WatchSummary) =>
  `${watch.watchedOn ?? watch.createdAt.toISOString().slice(0, 10)} ${watch.createdAt.toISOString()}`;

const compareWatches = (left: WatchSummary, right: WatchSummary) => {
  const byRecency = watchRecency(left).localeCompare(watchRecency(right));
  return byRecency === 0 ? left.id.localeCompare(right.id) : byRecency;
};

const isFurtherEpisode = (
  candidate: { episode: number; season: number },
  current: { episode: number; season: number },
) =>
  candidate.season > current.season ||
  (candidate.season === current.season && candidate.episode > current.episode);

export const libraryRouter = {
  // Home reads the whole library once: counts for the status tabs, the latest
  // watch for each card, and the furthest episode for the continue-watching rail.
  overview: protectedProcedure.handler(async ({ context }) => {
    const [entries, watches] = await Promise.all([
      context.db
        .select()
        .from(libraryEntries)
        .where(eq(libraryEntries.userId, context.auth.userId))
        .orderBy(
          desc(libraryEntries.updatedAt),
          desc(libraryEntries.createdAt),
          desc(libraryEntries.id),
        ),
      context.db
        .select({
          createdAt: watchEntries.createdAt,
          episode: watchEntries.episode,
          id: watchEntries.id,
          mediaType: watchEntries.mediaType,
          rating: watchEntries.rating,
          season: watchEntries.season,
          tags: watchEntries.tags,
          tmdbId: watchEntries.tmdbId,
          watchedOn: watchEntries.watchedOn,
        })
        .from(watchEntries)
        .where(eq(watchEntries.userId, context.auth.userId)),
    ]);

    const summaries = new Map<
      string,
      {
        episodes: Set<string>;
        latest: WatchSummary | null;
        progress: { episode: number; season: number } | null;
      }
    >();
    for (const watch of watches) {
      const key = `${watch.mediaType}:${watch.tmdbId}`;
      const summary = summaries.get(key) ?? {
        episodes: new Set<string>(),
        latest: null,
        progress: null,
      };
      if (summary.latest === null || compareWatches(watch, summary.latest) > 0) {
        summary.latest = watch;
      }
      if (watch.season !== null && watch.episode !== null) {
        summary.episodes.add(`${watch.season}:${watch.episode}`);
        if (
          summary.progress === null ||
          isFurtherEpisode({ episode: watch.episode, season: watch.season }, summary.progress)
        ) {
          summary.progress = { episode: watch.episode, season: watch.season };
        }
      }
      summaries.set(key, summary);
    }

    const counts = { want: 0, watched: 0, watching: 0 };
    for (const entry of entries) {
      counts[entry.status] += 1;
    }

    return {
      counts,
      entries: entries.map((entry) => {
        const summary = summaries.get(`${entry.mediaType}:${entry.tmdbId}`);
        return {
          ...entry,
          latestWatch:
            summary?.latest === null || summary?.latest === undefined
              ? null
              : {
                  rating: summary.latest.rating,
                  tags: summary.latest.tags,
                  watchedOn: summary.latest.watchedOn,
                },
          progress:
            summary?.progress === null || summary?.progress === undefined
              ? null
              : { ...summary.progress, watchedEpisodes: summary.episodes.size },
        };
      }),
    };
  }),

  // Snapshots saved before the original title existed have a null column. Fill
  // them from TMDB without touching the localized title, year, or update order.
  // A title TMDB no longer serves stays null and is retried on a later load.
  backfillOriginalTitles: protectedProcedure.handler(async ({ context }) => {
    const entries = await context.db
      .select({
        id: libraryEntries.id,
        mediaType: libraryEntries.mediaType,
        title: libraryEntries.title,
        tmdbId: libraryEntries.tmdbId,
      })
      .from(libraryEntries)
      .where(
        and(eq(libraryEntries.userId, context.auth.userId), isNull(libraryEntries.originalTitle)),
      )
      .limit(BACKFILL_LIMIT);

    const originals = await Promise.all(
      entries.map(async (entry) => {
        const tmdb = await context.getTmdb();
        try {
          const detail =
            entry.mediaType === "movie"
              ? await tmdb.movie.detail({ id: entry.tmdbId })
              : await tmdb.tv.detail({ id: entry.tmdbId });
          const original = (
            "originalTitle" in detail ? detail.originalTitle : detail.originalName
          ).trim();
          return {
            id: entry.id,
            originalTitle: original.length > 0 ? original : entry.title,
          };
        } catch {
          return null;
        }
      }),
    );
    const updates = originals.filter((update) => update !== null);
    const statements = updates.map((update) =>
      context.db
        .update(libraryEntries)
        .set({ originalTitle: update.originalTitle })
        .where(
          and(
            eq(libraryEntries.userId, context.auth.userId),
            eq(libraryEntries.id, update.id),
            isNull(libraryEntries.originalTitle),
          ),
        )
        .returning({ id: libraryEntries.id }),
    );
    const [firstStatement, ...restStatements] = statements;
    let updated = 0;
    if (firstStatement !== undefined) {
      const results = await context.db.batch([firstStatement, ...restStatements]);
      updated = results.reduce((total, rows) => total + rows.length, 0);
    }

    const remaining = await context.db
      .select({ total: count() })
      .from(libraryEntries)
      .where(
        and(eq(libraryEntries.userId, context.auth.userId), isNull(libraryEntries.originalTitle)),
      )
      .get();
    return { remaining: remaining?.total ?? 0, updated };
  }),

  list: protectedProcedure
    .input(
      z
        .object({
          mediaType: titleKey.shape.mediaType.optional(),
          status: status.optional(),
          tmdbId: titleKey.shape.tmdbId.optional(),
        })
        .default({}),
    )
    .handler(({ context, input }) =>
      context.db
        .select()
        .from(libraryEntries)
        .where(
          and(
            eq(libraryEntries.userId, context.auth.userId),
            input.status ? eq(libraryEntries.status, input.status) : undefined,
            input.mediaType ? eq(libraryEntries.mediaType, input.mediaType) : undefined,
            input.tmdbId ? eq(libraryEntries.tmdbId, input.tmdbId) : undefined,
          ),
        )
        .orderBy(
          desc(libraryEntries.updatedAt),
          desc(libraryEntries.createdAt),
          desc(libraryEntries.id),
        ),
    ),

  // Removing from Want only clears a row that is still queued. If the title moved
  // to Watching or Watched after the confirmation opened, the newer status wins.
  removeWant: protectedProcedure.input(titleKey).handler(async ({ context, input }) => {
    const removed = await context.db
      .delete(libraryEntries)
      .where(
        and(
          eq(libraryEntries.userId, context.auth.userId),
          eq(libraryEntries.mediaType, input.mediaType),
          eq(libraryEntries.tmdbId, input.tmdbId),
          eq(libraryEntries.status, "want"),
        ),
      )
      .returning({ id: libraryEntries.id })
      .get();
    return { removed: removed !== undefined };
  }),

  // Unwatching takes a title off the Watched shelf without touching the watch
  // log: dates, ratings, reviews, tags, and list membership are separate rows.
  // Only the row still in Watched is removed, so a newer status wins.
  unwatch: protectedProcedure.input(titleKey).handler(async ({ context, input }) => {
    const removed = await context.db
      .delete(libraryEntries)
      .where(
        and(
          eq(libraryEntries.userId, context.auth.userId),
          eq(libraryEntries.mediaType, input.mediaType),
          eq(libraryEntries.tmdbId, input.tmdbId),
          eq(libraryEntries.status, "watched"),
        ),
      )
      .returning({ id: libraryEntries.id })
      .get();
    return { removed: removed !== undefined };
  }),

  // Want is a queue, so a title already marked Watched cannot go back into it.
  // The conditional conflict update skips a watched row atomically; only that
  // skip leaves this insert without a returned row.
  setStatus: protectedProcedure
    .input(titleKey.extend({ snapshot, status }))
    .handler(async ({ context, input }) => {
      const values = { ...input.snapshot, status: input.status, updatedAt: new Date() };
      const saved = await context.db
        .insert(libraryEntries)
        .values({
          ...values,
          mediaType: input.mediaType,
          tmdbId: input.tmdbId,
          userId: context.auth.userId,
        })
        .onConflictDoUpdate({
          set: values,
          setWhere: input.status === "want" ? ne(libraryEntries.status, "watched") : undefined,
          target: [libraryEntries.userId, libraryEntries.tmdbId, libraryEntries.mediaType],
        })
        .returning()
        .get();
      if (saved === undefined) {
        throw new ORPCError("CONFLICT", {
          message: "A watched title cannot return to Want.",
        });
      }
      return saved;
    }),
};
