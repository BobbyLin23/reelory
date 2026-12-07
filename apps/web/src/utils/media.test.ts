import { expect, test } from "bun:test";

import { assert, integer, nat, property } from "fast-check";

import {
  formatEpisode,
  formatRuntime,
  formatWatchDate,
  formatWatchProgress,
  isMediaType,
  librarySnapshot,
  nextEpisode,
  originalTitleOf,
  parseTmdbId,
  ratingToStars,
  seasonProgress,
  seriesTotals,
  starsToRating,
  titleWithOriginal,
  tmdbImageUrl,
  toIsoDate,
  yearFromDate,
} from "./media";

test("parses title route params and TMDB image paths", () => {
  expect(isMediaType("movie")).toBe(true);
  expect(isMediaType("person")).toBe(false);
  expect(parseTmdbId("550")).toBe(550);
  expect(parseTmdbId("0")).toBeNull();
  expect(tmdbImageUrl("/abc.jpg", "w500")).toBe("https://image.tmdb.org/t/p/w500/abc.jpg");
  expect(tmdbImageUrl(null, "w500")).toBeNull();
});

test("snapshots library metadata and maps half-star ratings to 1-10", () => {
  expect(yearFromDate("1999-10-15")).toBe(1999);
  expect(formatRuntime(142, "en")).toBe("2h 22m");
  expect(starsToRating(4.5)).toBe(9);
  expect(starsToRating(0)).toBeNull();
  expect(ratingToStars(9)).toBe(4.5);
  expect(
    librarySnapshot({
      genres: [{ name: " Drama " }, { name: "" }],
      originalTitle: "  Fight Club  ",
      posterPath: "/poster.jpg",
      title: "  Fight Club  ",
      year: 1999,
    }),
  ).toEqual({
    genres: ["Drama"],
    originalTitle: "Fight Club",
    posterPath: "/poster.jpg",
    title: "Fight Club",
    year: 1999,
  });
  expect(
    librarySnapshot({
      genres: [],
      originalTitle: "将軍",
      posterPath: "poster.jpg",
      title: "Shōgun",
      year: null,
    }),
  ).toEqual({
    genres: [],
    originalTitle: "将軍",
    posterPath: null,
    title: "Shōgun",
    year: null,
  });
  expect(
    librarySnapshot({
      genres: [],
      originalTitle: null,
      posterPath: "poster.jpg",
      title: " ",
      year: null,
    }),
  ).toEqual({
    genres: [],
    originalTitle: "Untitled",
    posterPath: null,
    title: "Untitled",
    year: null,
  });
  const date = new Date(2026, 10, 20);
  expect(toIsoDate(date)).toBe("2026-11-20");
});

test("shows an original title only when it differs from the localized one", () => {
  expect(originalTitleOf("Shōgun", "将軍")).toBe("将軍");
  expect(originalTitleOf("Shogun", "Shogun")).toBeNull();
  expect(originalTitleOf("Spider-Man", "Spider-Man")).toBeNull();
  // Width and spacing differences are the same title, not a second one.
  expect(originalTitleOf("Dune", " Ｄｕｎｅ ")).toBeNull();
  expect(originalTitleOf("Dune", "")).toBeNull();
  expect(originalTitleOf("Dune", null)).toBeNull();
  expect(titleWithOriginal("Shōgun", "将軍")).toBe("Shōgun (将軍)");
  expect(titleWithOriginal("Shōgun", null)).toBe("Shōgun");
});

const seasons = [
  { episodeCount: 3, seasonNumber: 0 },
  { episodeCount: 8, seasonNumber: 1 },
  { episodeCount: 0, seasonNumber: 2 },
  { episodeCount: 10, seasonNumber: 3 },
];

const watchesOf = (season: number, ...numbers: number[]) =>
  numbers.map((episode) => ({ episode, season }));

const progressLabel = (
  watches: readonly { episode: number; season: number }[],
  locale: "en" | "zh-CN",
) => formatWatchProgress(seasonProgress(seasons, watches), locale);

test("formats runtime, dates, and episodes for the interface language", () => {
  expect(formatRuntime(142, "zh-CN")).toBe("2 小时 22 分钟");
  expect(formatRuntime(45, "zh-CN")).toBe("45 分钟");
  expect(formatRuntime(120, "zh-CN")).toBe("2 小时");
  expect(formatEpisode({ episode: 2, season: 3 }, "zh-CN")).toBe("第3季第2集");
  expect(formatWatchDate("2026-11-20", "en")).toBe("Nov 20, 2026");
  expect(formatWatchDate("2026-11-20", "zh-CN")).toBe("2026年11月20日");
  expect(formatWatchDate(null, "zh-CN")).toBeNull();
});

test("counts only regular seasons with episodes, in airing order", () => {
  expect(seriesTotals(seasons)).toEqual({ episodeCount: 18, seasonCount: 2 });
  expect(seriesTotals([])).toEqual({ episodeCount: 0, seasonCount: 0 });
  expect(formatEpisode({ episode: 2, season: 3 }, "en")).toBe("S3E2");
});

test("groups only explicitly watched episodes by regular season", () => {
  const watches = [
    { episode: 8, season: 1 },
    { episode: 8, season: 1 },
    { episode: 9, season: 1 },
    { episode: 8, season: 3 },
    { episode: 2, season: 3 },
    { episode: 1, season: 0 },
    { episode: 1, season: 2 },
    { episode: null, season: null },
  ];
  expect(seasonProgress(seasons.toReversed(), watches)).toEqual([
    { episodeCount: 8, seasonNumber: 1, watched: new Set([8]) },
    { episodeCount: 10, seasonNumber: 3, watched: new Set([2, 8]) },
  ]);
});

test("labels watch progress without implying unmarked episodes", () => {
  expect(progressLabel([], "en")).toBeNull();
  expect(progressLabel(watchesOf(1, 1, 2, 3), "zh-CN")).toBe("已看第1季第3集");
  expect(progressLabel(watchesOf(1, 1, 2, 3), "en")).toBe("Watched S1E3");
  // A single episode away from the start is one episode, not progress through three.
  expect(progressLabel(watchesOf(1, 3), "en")).toBe("Watched 1 episode · S1E3");
  expect(progressLabel(watchesOf(1, 2, 5), "zh-CN")).toBe("已看 2 集 · 第1季第5集");
  expect(progressLabel(watchesOf(1, 3, 4), "zh-CN")).toBe("已看 2 集 · 第1季第4集");
  // Duplicate records for the same episode do not inflate the count.
  expect(progressLabel(watchesOf(1, 1, 1), "en")).toBe("Watched S1E1");
  // A finished season collapses to the season label.
  expect(progressLabel(watchesOf(1, 1, 2, 3, 4, 5, 6, 7, 8), "zh-CN")).toBe("已看第1季");
  expect(progressLabel(watchesOf(1, 1, 2, 3, 4, 5, 6, 7, 8), "en")).toBe("Watched season 1");
  // Watching the finale without the rest of the season does not finish the season.
  expect(progressLabel(watchesOf(3, 1, 2, 3, 4, 5, 6, 7, 8, 10), "en")).toBe(
    "Watched 9 episodes · S3E10",
  );
  // A complete season 1 makes season 3, episode 2 true progress.
  expect(
    progressLabel([...watchesOf(1, 1, 2, 3, 4, 5, 6, 7, 8), ...watchesOf(3, 1, 2)], "en"),
  ).toBe("Watched S3E2");
  // A gap in an earlier season is still not progress, even at a later season.
  expect(progressLabel([...watchesOf(1, 1), ...watchesOf(3, 1)], "en")).toBe(
    "Watched 2 episodes · S3E1",
  );
  // A finished later season names that season, not an unmarked earlier one.
  expect(
    progressLabel([...watchesOf(1, 1), ...watchesOf(3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10)], "zh-CN"),
  ).toBe("已看第3季");
});

test("does not confuse watching a finale with finishing a season", () => {
  assert(
    property(
      integer({ max: 100, min: 1 }),
      integer({ max: 30, min: 2 }),
      nat(),
      (season, episodeCount, omittedIndex) => {
        const catalog = [{ episodeCount, seasonNumber: season }];
        const all = Array.from({ length: episodeCount }, (_, index) => index + 1);
        const gap = omittedIndex % (episodeCount - 1);
        const incomplete = all.filter((_, index) => index !== gap);
        const progress = (episodes: number[]) =>
          formatWatchProgress(seasonProgress(catalog, watchesOf(season, ...episodes)), "en");
        expect(progress(all)).toBe(`Watched season ${season}`);
        const count = incomplete.length;
        expect(progress([...incomplete.toReversed(), episodeCount])).toBe(
          `Watched ${count} ${count === 1 ? "episode" : "episodes"} · S${season}E${episodeCount}`,
        );
      },
    ),
  );
});

test("advances one episode, rolls into the next season, and stops at the last episode", () => {
  expect(nextEpisode(seasons, null)).toEqual({ episode: 1, season: 1 });
  expect(nextEpisode(seasons, { episode: 4, season: 1 })).toEqual({ episode: 5, season: 1 });
  // Season 2 has no episodes, so the next episode opens season 3.
  expect(nextEpisode(seasons, { episode: 8, season: 1 })).toEqual({ episode: 1, season: 3 });
  expect(nextEpisode(seasons, { episode: 10, season: 3 })).toBeNull();
  // Specials are not regular progress, so the next episode opens the series proper.
  expect(nextEpisode(seasons, { episode: 2, season: 0 })).toEqual({ episode: 1, season: 1 });
  expect(nextEpisode([], null)).toBeNull();
});
