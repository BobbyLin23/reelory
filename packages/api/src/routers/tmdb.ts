import { z } from "zod";

import { publicProcedure } from "../index";
import {
  creditsSchema,
  genresSchema,
  imagesSchema,
  mediaPageSchema,
  movieDetailSchema,
  seasonDetailSchema,
  tmdbLocaleInput,
  tvDetailSchema,
  watchProvidersSchema,
} from "../tmdb/schemas";

const idInput = tmdbLocaleInput.extend({ id: z.number().int().positive() });
const pageInput = tmdbLocaleInput.extend({ page: z.number().int().min(1).max(500).default(1) });
const tmdbProcedure = publicProcedure.use(async ({ context, next }) =>
  next({ context: { tmdb: await context.getTmdb() } }),
);

export const tmdbRouter = {
  genres: {
    movie: tmdbProcedure
      .input(tmdbLocaleInput.default({}))
      .output(genresSchema)
      .handler(({ input, context }) => context.tmdb.genres.movie(input)),

    tv: tmdbProcedure
      .input(tmdbLocaleInput.default({}))
      .output(genresSchema)
      .handler(({ input, context }) => context.tmdb.genres.tv(input)),
  },

  movie: {
    credits: tmdbProcedure
      .input(idInput)
      .output(creditsSchema)
      .handler(({ input, context }) => context.tmdb.movie.credits(input)),

    detail: tmdbProcedure
      .input(idInput)
      .output(movieDetailSchema)
      .handler(({ input, context }) => context.tmdb.movie.detail(input)),

    images: tmdbProcedure
      .input(idInput)
      .output(imagesSchema)
      .handler(({ input, context }) => context.tmdb.movie.images(input)),

    nowPlaying: tmdbProcedure
      .input(pageInput.prefault({}))
      .output(mediaPageSchema)
      .handler(({ input, context }) => context.tmdb.movie.nowPlaying(input)),

    topRated: tmdbProcedure
      .input(pageInput.prefault({}))
      .output(mediaPageSchema)
      .handler(({ input, context }) => context.tmdb.movie.topRated(input)),

    upcoming: tmdbProcedure
      .input(pageInput.prefault({}))
      .output(mediaPageSchema)
      .handler(({ input, context }) => context.tmdb.movie.upcoming(input)),

    watchProviders: tmdbProcedure
      .input(idInput)
      .output(watchProvidersSchema)
      .handler(({ input, context }) => context.tmdb.movie.watchProviders(input)),
  },

  search: tmdbProcedure
    .input(pageInput.extend({ query: z.string().trim().min(1).max(200) }))
    .output(mediaPageSchema)
    .handler(({ input, context }) => context.tmdb.search(input)),

  trending: tmdbProcedure
    .input(
      pageInput.extend({
        mediaType: z.enum(["all", "movie", "tv"]).default("all"),
        window: z.enum(["day", "week"]).default("week"),
      }),
    )
    .output(mediaPageSchema)
    .handler(({ input, context }) => context.tmdb.trending(input)),

  tv: {
    credits: tmdbProcedure
      .input(idInput)
      .output(creditsSchema)
      .handler(({ input, context }) => context.tmdb.tv.credits(input)),

    detail: tmdbProcedure
      .input(idInput)
      .output(tvDetailSchema)
      .handler(({ input, context }) => context.tmdb.tv.detail(input)),

    images: tmdbProcedure
      .input(idInput)
      .output(imagesSchema)
      .handler(({ input, context }) => context.tmdb.tv.images(input)),

    onTheAir: tmdbProcedure
      .input(pageInput.prefault({}))
      .output(mediaPageSchema)
      .handler(({ input, context }) => context.tmdb.tv.onTheAir(input)),

    season: tmdbProcedure
      .input(idInput.extend({ seasonNumber: z.number().int().min(0).max(100) }))
      .output(seasonDetailSchema)
      .handler(({ input, context }) => context.tmdb.tv.season(input)),

    topRated: tmdbProcedure
      .input(pageInput.prefault({}))
      .output(mediaPageSchema)
      .handler(({ input, context }) => context.tmdb.tv.topRated(input)),

    watchProviders: tmdbProcedure
      .input(idInput)
      .output(watchProvidersSchema)
      .handler(({ input, context }) => context.tmdb.tv.watchProviders(input)),
  },
};
