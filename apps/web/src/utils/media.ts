import type { Locale } from "@/i18n/locale";
import type { MessageKey } from "@/i18n/messages";
import { translate } from "@/i18n/messages";

const POSTER_PATH = /^\/[\w-]+\.[a-zA-Z0-9]+$/u;
const YEAR = /^(?<year>\d{4})/u;
const TMDB_IMAGE = "https://image.tmdb.org/t/p";

export type MediaType = "movie" | "tv";
export const LIBRARY_STATUSES = ["want", "watching", "watched"] as const;
export type LibraryStatus = (typeof LIBRARY_STATUSES)[number];

export const VIEWING_METHODS = ["cinema", "streaming", "tv", "physical", "other"] as const;
export type ViewingMethod = (typeof VIEWING_METHODS)[number];

const VIEWING_METHOD_KEYS = {
  cinema: "log.viewingMethodCinema",
  other: "log.viewingMethodOther",
  physical: "log.viewingMethodPhysical",
  streaming: "log.viewingMethodStreaming",
  tv: "log.viewingMethodTv",
} as const satisfies Record<ViewingMethod, MessageKey>;

export const viewingMethodLabel = (method: ViewingMethod, locale: Locale): string =>
  translate(locale, VIEWING_METHOD_KEYS[method]);

export const libraryStatusLabel = (status: LibraryStatus, locale: Locale): string =>
  translate(locale, `status.${status}`);

export const isLibraryStatus = (value: string | null | undefined): value is LibraryStatus =>
  LIBRARY_STATUSES.some((status) => status === value);

export const isMediaType = (value: string | undefined): value is MediaType =>
  value === "movie" || value === "tv";

export const parseTmdbId = (value: string | undefined): number | null => {
  if (value === undefined || !/^\d+$/u.test(value)) {
    return null;
  }
  const id = Number(value);
  return id >= 1 ? id : null;
};

export const tmdbImageUrl = (
  path: string | null,
  size: "w185" | "w500" | "w780" | "w1280" | "original",
): string | null => (path === null ? null : `${TMDB_IMAGE}/${size}${path}`);

export const yearFromDate = (value: string | null): number | null => {
  const year = value === null ? Number.NaN : Number(YEAR.exec(value)?.groups?.year);
  return year >= 1 && year <= 9999 ? year : null;
};

const normalizedTitle = (value: string) =>
  value.normalize("NFKC").replaceAll(/\s+/gu, " ").trim().toLowerCase();

/**
 * The production title when it says something the localized title does not.
 * Repeating an identical title under every card would only add noise.
 */
export const originalTitleOf = (
  localized: string,
  original: string | null | undefined,
): string | null => {
  const value = original?.trim();
  if (!value) {
    return null;
  }
  return normalizedTitle(value) === normalizedTitle(localized) ? null : value;
};

/** A single label for dialog copy and accessible names. */
export const titleWithOriginal = (title: string, original: string | null): string =>
  original === null ? title : `${title} (${original})`;

export const formatRuntime = (
  minutes: number | null | undefined,
  locale: Locale,
): string | null => {
  if (typeof minutes !== "number" || minutes <= 0) {
    return null;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return translate(locale, "media.minutes", { minutes: rest });
  }
  if (rest === 0) {
    return translate(locale, "media.hours", { hours });
  }
  return translate(locale, "media.hoursMinutes", { hours, minutes: rest });
};

const voteFormats: Record<Locale, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 }),
  "zh-CN": new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  }),
};

export const formatVote = (value: number, locale: Locale): string =>
  voteFormats[locale].format(value);

export interface EpisodePosition {
  episode: number;
  season: number;
}

export interface SeasonSummary {
  episodeCount: number;
  seasonNumber: number;
}

/** TMDB season summaries without specials (season 0) or announced empty seasons, in order. */
export const regularSeasons = <T extends SeasonSummary>(seasons: readonly T[]): T[] =>
  seasons
    .filter((season) => season.seasonNumber >= 1 && season.episodeCount > 0)
    .toSorted((left, right) => left.seasonNumber - right.seasonNumber);

export const seasonProgress = <T extends SeasonSummary>(
  seasons: readonly T[],
  watches: readonly { episode: number | null; season: number | null }[],
) => {
  const progress = regularSeasons(seasons).map((season) => ({
    ...season,
    watched: new Set<number>(),
  }));
  const bySeason = new Map(progress.map((season) => [season.seasonNumber, season]));
  for (const { episode, season } of watches) {
    const group = season === null ? undefined : bySeason.get(season);
    if (group !== undefined && episode !== null && episode >= 1 && episode <= group.episodeCount) {
      group.watched.add(episode);
    }
  }
  return progress;
};

export const seriesTotals = (
  seasons: readonly SeasonSummary[],
): { episodeCount: number; seasonCount: number } => {
  const regular = regularSeasons(seasons);
  return {
    episodeCount: regular.reduce((total, season) => total + season.episodeCount, 0),
    seasonCount: regular.length,
  };
};

export const formatEpisode = ({ episode, season }: EpisodePosition, locale: Locale): string =>
  translate(locale, "media.episodeShort", { episode, season });

/**
 * Names the furthest watched episode for the Watching button. When earlier
 * episodes are unmarked, the label adds how many episodes are watched so a
 * non-consecutive selection does not read as progress through every episode.
 */
export const formatWatchProgress = (
  progress: readonly {
    episodeCount: number;
    seasonNumber: number;
    watched: ReadonlySet<number>;
  }[],
  locale: Locale,
): string | null => {
  let count = 0;
  let furthest: EpisodePosition | null = null;
  for (const season of progress) {
    for (const episode of season.watched) {
      count += 1;
      if (
        furthest === null ||
        season.seasonNumber > furthest.season ||
        (season.seasonNumber === furthest.season && episode > furthest.episode)
      ) {
        furthest = { episode, season: season.seasonNumber };
      }
    }
  }
  if (furthest === null) {
    return null;
  }

  const seasonComplete = progress.some(
    (season) =>
      season.seasonNumber === furthest.season && season.watched.size >= season.episodeCount,
  );
  if (seasonComplete) {
    return translate(locale, "series.watchedSeason", { season: furthest.season });
  }

  const gapBefore = progress.some((season) => {
    if (season.seasonNumber > furthest.season) {
      return false;
    }
    if (season.seasonNumber < furthest.season) {
      return season.watched.size < season.episodeCount;
    }
    for (let episode = 1; episode <= furthest.episode; episode += 1) {
      if (!season.watched.has(episode)) {
        return true;
      }
    }
    return false;
  });

  return gapBefore
    ? translate(locale, "series.watchedProgressCount", {
        count,
        episode: furthest.episode,
        season: furthest.season,
      })
    : translate(locale, "series.watchedProgress", {
        episode: furthest.episode,
        season: furthest.season,
      });
};

/**
 * The episode after `progress`, rolling into the next season when the current
 * season ends. Null means the cached season data has no further episode, and
 * the library status stays exactly as the user set it.
 */
export const nextEpisode = (
  seasons: readonly SeasonSummary[],
  progress: EpisodePosition | null,
): EpisodePosition | null => {
  const regular = regularSeasons(seasons);
  const [firstSeason] = regular;
  if (firstSeason === undefined) {
    return null;
  }
  if (progress === null) {
    return { episode: 1, season: firstSeason.seasonNumber };
  }
  const current = regular.find((season) => season.seasonNumber === progress.season);
  if (current !== undefined && progress.episode < current.episodeCount) {
    return { episode: progress.episode + 1, season: progress.season };
  }
  const following = regular.find((season) => season.seasonNumber > progress.season);
  return following === undefined ? null : { episode: 1, season: following.seasonNumber };
};

export const toIsoDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const fromIsoDate = (value: string): Date => {
  const [year = 1970, month = 1, day = 1] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};

export const starsToRating = (stars: number): number | null => {
  if (stars <= 0) {
    return null;
  }
  return Math.min(10, Math.max(1, Math.round(stars * 2)));
};

export const ratingToStars = (rating: number | null): number => (rating === null ? 0 : rating / 2);

const watchDateFormats: Record<Locale, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }),
  "zh-CN": new Intl.DateTimeFormat("zh-CN", { day: "numeric", month: "short", year: "numeric" }),
};

export const formatWatchDate = (value: string | null, locale: Locale): string | null => {
  if (value === null) {
    return null;
  }

  return watchDateFormats[locale].format(fromIsoDate(value));
};

/** A 1-10 rating as the half-star value people see, without a trailing zero. */
export const formatStars = (rating: number): string => {
  const stars = ratingToStars(rating);
  return Number.isInteger(stars) ? String(stars) : stars.toFixed(1);
};

export const librarySnapshot = ({
  genres,
  originalTitle,
  posterPath,
  title,
  year,
}: {
  genres: readonly { name: string }[];
  originalTitle: string | null;
  posterPath: string | null;
  title: string;
  year: number | null;
}) => {
  const trimmedTitle = title.trim().slice(0, 500);
  const savedTitle = trimmedTitle.length > 0 ? trimmedTitle : "Untitled";
  const trimmedOriginal = originalTitle?.trim().slice(0, 500);
  return {
    genres: genres
      .map((genre) => genre.name.trim())
      .filter(Boolean)
      .slice(0, 50),
    // Store the production title even when it matches today's localized one, so
    // a later language change or a backfill can still tell it was captured.
    originalTitle:
      trimmedOriginal === undefined || trimmedOriginal.length === 0 ? savedTitle : trimmedOriginal,
    posterPath: posterPath !== null && POSTER_PATH.test(posterPath) ? posterPath : null,
    title: savedTitle,
    year,
  };
};
