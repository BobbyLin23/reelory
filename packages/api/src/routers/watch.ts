import { ORPCError } from "@orpc/server";
import { VIEWING_METHODS, VIEWING_PROVIDERS, watchEntries } from "@reelory/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../index";
import { titleKey } from "./title-key";

const MAX_TAGS = 20;

const tag = z.string().trim().min(1).max(50);

const watchFields = z.object({
  episode: z.int().positive().nullish(),
  rating: z.int().min(1).max(10).nullish(),
  review: z.string().max(10_000).nullish(),
  season: z.int().nonnegative().nullish(),
  tags: z.array(tag).max(MAX_TAGS).nullish(),
  viewingMethod: z.enum(VIEWING_METHODS).nullish(),
  viewingProvider: z.enum(VIEWING_PROVIDERS).nullish(),
  watchedOn: z.iso.date().nullish(),
});

const pairedEpisode = ({ season, episode }: z.infer<typeof watchFields>) =>
  (typeof season === "number") === (typeof episode === "number");

const validProvider = ({ viewingMethod, viewingProvider }: z.infer<typeof watchFields>) =>
  viewingProvider === undefined || viewingProvider === null || viewingMethod === "streaming";

const providerError = { message: "A viewing provider requires the streaming method." };

const ownedWatch = (id: string, userId: string) =>
  and(eq(watchEntries.id, id), eq(watchEntries.userId, userId));

const episodeKey = ({ episode, season }: { episode: number; season: number }) =>
  `${season}:${episode}`;

/** D1 accepts 100 bound parameters per statement, so a full season fills in small inserts. */
const ROWS_PER_INSERT = 10;

const MAX_EPISODES_PER_REQUEST = 500;

export const watchRouter = {
  delete: protectedProcedure
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context, input }) => {
      const deleted = await context.db
        .delete(watchEntries)
        .where(ownedWatch(input.id, context.auth.userId))
        .returning({ id: watchEntries.id })
        .get();
      if (!deleted) {
        throw new ORPCError("NOT_FOUND");
      }
      return deleted;
    }),

  list: protectedProcedure.input(titleKey).handler(({ context, input }) =>
    context.db
      .select()
      .from(watchEntries)
      .where(
        and(
          eq(watchEntries.userId, context.auth.userId),
          eq(watchEntries.tmdbId, input.tmdbId),
          eq(watchEntries.mediaType, input.mediaType),
        ),
      )
      .orderBy(desc(watchEntries.watchedOn), desc(watchEntries.createdAt), desc(watchEntries.id)),
  ),

  // Labels are private per watch, so the form offers the ones this user already
  // used, most used first, instead of a shared vocabulary.
  tags: protectedProcedure.handler(async ({ context }) => {
    const rows = await context.db
      .select({ tags: watchEntries.tags })
      .from(watchEntries)
      .where(eq(watchEntries.userId, context.auth.userId));
    const counts = new Map<string, number>();
    for (const { tags } of rows) {
      for (const tag of new Set(tags)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
      .slice(0, 100)
      .map(([tag]) => tag);
  }),

  log: protectedProcedure
    .input(
      titleKey
        .extend(watchFields.shape)
        .extend({ viewingMethod: z.enum(VIEWING_METHODS).exclude(["other"]).nullish() })
        .refine(validProvider, providerError)
        .refine(pairedEpisode, { message: "Provide both season and episode, or neither." })
        .refine(({ mediaType, season }) => mediaType === "tv" || typeof season !== "number", {
          message: "Only TV watches can have a season and episode.",
        }),
    )
    .handler(({ context, input }) =>
      context.db
        .insert(watchEntries)
        .values({
          ...input,
          tags: input.tags ?? [],
          userId: context.auth.userId,
        })
        .returning()
        .get(),
    ),

  // Bulk marking fills the gap between what a user has watched and the episode they
  // pick. The caller resolves the range from TMDB's cached season data; this writes
  // one row per missing episode and skips any episode already recorded, so asking
  // twice never duplicates rows.
  markThrough: protectedProcedure
    .input(
      titleKey
        .extend({
          episodes: z
            .array(
              z.object({
                episode: z.int().positive(),
                season: z.int().nonnegative(),
              }),
            )
            .min(1)
            .max(MAX_EPISODES_PER_REQUEST),
          watchedOn: z.iso.date().nullish(),
        })
        .refine(({ mediaType }) => mediaType === "tv", {
          message: "Only series have episodes to mark through.",
        }),
    )
    .handler(async ({ context, input }) => {
      const existing = await context.db
        .select({ episode: watchEntries.episode, season: watchEntries.season })
        .from(watchEntries)
        .where(
          and(
            eq(watchEntries.userId, context.auth.userId),
            eq(watchEntries.tmdbId, input.tmdbId),
            eq(watchEntries.mediaType, input.mediaType),
          ),
        );
      const recorded = new Set(
        existing.flatMap(({ episode, season }) =>
          season === null || episode === null ? [] : [episodeKey({ episode, season })],
        ),
      );
      const requested = new Map(
        input.episodes.map((episode) => [episodeKey(episode), episode] as const),
      );
      const missing = [...requested.values()].filter(
        (episode) => !recorded.has(episodeKey(episode)),
      );

      let created = 0;
      for (let index = 0; index < missing.length; index += ROWS_PER_INSERT) {
        const rows = await context.db
          .insert(watchEntries)
          .values(
            missing.slice(index, index + ROWS_PER_INSERT).map(({ episode, season }) => ({
              episode,
              mediaType: input.mediaType,
              season,
              tmdbId: input.tmdbId,
              userId: context.auth.userId,
              watchedOn: input.watchedOn ?? null,
            })),
          )
          .returning({ id: watchEntries.id });
        created += rows.length;
      }

      return { created, skipped: requested.size - created };
    }),

  update: protectedProcedure
    .input(
      watchFields
        .extend({ id: z.uuid() })
        .refine(validProvider, providerError)
        .refine(
          ({ season, episode }) =>
            pairedEpisode({ episode, season }) &&
            (season === undefined) === (episode === undefined),
          {
            message: "Set or clear season and episode together.",
          },
        )
        .refine(
          ({ id: _id, ...fields }) => Object.values(fields).some((value) => value !== undefined),
          { message: "Provide at least one field to update." },
        ),
    )
    .handler(async ({ context, input: { id, ...rest } }) => {
      const { tags, viewingMethod, viewingProvider, ...changes } = rest;
      const where = ownedWatch(id, context.auth.userId);
      if (typeof changes.season === "number" || viewingMethod === "other") {
        const row = await context.db
          .select({ mediaType: watchEntries.mediaType, viewingMethod: watchEntries.viewingMethod })
          .from(watchEntries)
          .where(where)
          .get();
        if (!row) {
          throw new ORPCError("NOT_FOUND");
        }
        if (typeof changes.season === "number" && row.mediaType !== "tv") {
          throw new ORPCError("BAD_REQUEST", {
            message: "Only TV watches can have a season and episode.",
          });
        }
        if (viewingMethod === "other" && row.viewingMethod !== "other") {
          throw new ORPCError("BAD_REQUEST", {
            message: "Other is no longer a viewing method option.",
          });
        }
      }
      const updated = await context.db
        .update(watchEntries)
        .set({
          ...changes,
          tags: tags === null ? [] : tags,
          viewingMethod: viewingMethod === "other" ? undefined : viewingMethod,
          viewingProvider:
            viewingMethod === undefined || viewingMethod === "streaming" ? viewingProvider : null,
        })
        .where(where)
        .returning()
        .get();
      if (!updated) {
        throw new ORPCError("NOT_FOUND");
      }
      return updated;
    }),
};
