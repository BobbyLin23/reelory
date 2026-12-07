import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import type { Locale } from "@/i18n/locale";
import { translate } from "@/i18n/messages";
import type { LibraryStatus } from "@/utils/media";
import {
  formatRuntime,
  librarySnapshot,
  originalTitleOf,
  tmdbImageUrl,
  yearFromDate,
} from "@/utils/media";
import { orpc } from "@/utils/orpc";

export const errorCode = (error: unknown): string | undefined => {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return error.code;
  }
};

const useTitleQueries = (mediaType: "movie" | "tv", tmdbId: number) => {
  const isTv = mediaType === "tv";
  const movieQuery = useQuery(
    orpc.tmdb.movie.detail.queryOptions({ enabled: !isTv, input: { id: tmdbId } }),
  );
  const tvQuery = useQuery(
    orpc.tmdb.tv.detail.queryOptions({ enabled: isTv, input: { id: tmdbId } }),
  );
  const creditsQuery = useQuery(
    isTv
      ? orpc.tmdb.tv.credits.queryOptions({ input: { id: tmdbId } })
      : orpc.tmdb.movie.credits.queryOptions({ input: { id: tmdbId } }),
  );
  const libraryQuery = useQuery(orpc.library.list.queryOptions({ input: { mediaType, tmdbId } }));
  const watchesQuery = useQuery(orpc.watch.list.queryOptions({ input: { mediaType, tmdbId } }));
  const movie = movieQuery.data;
  const tv = tvQuery.data;
  const imagesQuery = useQuery(
    orpc.tmdb.movie.images.queryOptions({ enabled: !isTv && !!movie, input: { id: tmdbId } }),
  );

  return {
    credits: creditsQuery.data,
    creditsPending: creditsQuery.isPending,
    detailError: isTv ? tvQuery.error : movieQuery.error,
    detailPending: isTv ? tvQuery.isPending : movieQuery.isPending,
    genres: movie?.genres ?? tv?.genres ?? [],
    isTv,
    libraryStatus: libraryQuery.data?.[0]?.status,
    movie,
    posters: imagesQuery.data?.posters,
    refetchDetail: isTv ? tvQuery.refetch : movieQuery.refetch,
    refetchWatches: watchesQuery.refetch,
    tv,
    watches: watchesQuery.data ?? [],
    watchesError: watchesQuery.isLoadingError,
    watchesPending: watchesQuery.isPending,
  };
};

const useTitleActions = ({
  genres,
  mediaType,
  originalTitle,
  posterPath,
  title,
  tmdbId,
  year,
}: {
  genres: readonly { name: string }[];
  mediaType: "movie" | "tv";
  originalTitle: string | null;
  posterPath: string | null;
  title: string;
  tmdbId: number;
  year: number | null;
}) => {
  const { locale } = useI18n();
  const queryClient = useQueryClient();
  const [pendingStatus, setPendingStatus] = useState<LibraryStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const setStatus = useMutation(orpc.library.setStatus.mutationOptions());
  const deleteWatch = useMutation(orpc.watch.delete.mutationOptions());

  const handleSaveStatus = async (status: LibraryStatus) => {
    if (title === "") {
      return false;
    }
    setPendingStatus(status);
    setStatusError(null);
    let saved = false;
    try {
      await setStatus.mutateAsync({
        mediaType,
        snapshot: librarySnapshot({ genres, originalTitle, posterPath, title, year }),
        status,
        tmdbId,
      });
      // Records and its sidebar counts read the overview, so a status change
      // refreshes that cache along with this title's entry. Lists read the
      // watched shelf too, so their cards gain or lose the sign at once.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.library.list.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.library.overview.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.lists.get.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.stats.monthly.key() }),
      ]);
      saved = true;
    } catch (error) {
      setStatusError(
        translate(
          locale,
          errorCode(error) === "CONFLICT" ? "errors.watchedCannotWant" : "errors.updateLibrary",
        ),
      );
    }
    setPendingStatus(null);
    return saved;
  };

  const handleDeleteLog = async (id: string) => {
    await deleteWatch.mutateAsync({ id });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.watch.list.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.watch.tags.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.library.overview.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.stats.monthly.key() }),
    ]);
  };

  return { handleDeleteLog, handleSaveStatus, pendingStatus, statusError };
};

const first = <T>(left: T | undefined, right: T | undefined, fallback: T) =>
  left ?? right ?? fallback;

const originalTitleFor = (
  movie: ReturnType<typeof useTitleQueries>["movie"],
  tv: ReturnType<typeof useTitleQueries>["tv"],
) =>
  originalTitleOf(
    first(movie?.title, tv?.name, ""),
    first(movie?.originalTitle, tv?.originalName, ""),
  );

const titleSnapshot = (
  movie: ReturnType<typeof useTitleQueries>["movie"],
  tv: ReturnType<typeof useTitleQueries>["tv"],
  locale: Locale,
) => ({
  backdropUrl: tmdbImageUrl(first(movie?.backdropPath, tv?.backdropPath, null), "w1280"),
  creators: tv?.createdBy ?? [],
  originalTitle: originalTitleFor(movie, tv),
  overview: first(movie?.overview, tv?.overview, ""),
  posterPath: first(movie?.posterPath, tv?.posterPath, null),
  runtimeLabel: formatRuntime(first(movie?.runtime, tv?.episodeRunTime[0], null), locale),
  seasons: tv?.seasons ?? [],
  title: first(movie?.title, tv?.name, ""),
  voteAverage: first(movie?.voteAverage, tv?.voteAverage, 0),
  year: yearFromDate(first(movie?.releaseDate, tv?.firstAirDate, null)),
});

export const useTitlePage = (mediaType: "movie" | "tv", tmdbId: number) => {
  const { locale } = useI18n();
  const [logOpen, setLogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const queries = useTitleQueries(mediaType, tmdbId);
  const snapshot = titleSnapshot(queries.movie, queries.tv, locale);
  const actions = useTitleActions({
    genres: queries.genres,
    mediaType,
    originalTitle: snapshot.originalTitle,
    posterPath: snapshot.posterPath,
    title: snapshot.title,
    tmdbId,
    year: snapshot.year,
  });

  // A logged movie is watched. A whole-series watch also finishes a series,
  // while an episode keeps it watching, so recording an episode always puts the
  // series in the library and the whole-series choice still moves it out.
  const handleLogged = (watch: { season: number | null }) =>
    actions.handleSaveStatus(queries.isTv && watch.season !== null ? "watching" : "watched");
  const handleEpisodeLogged = async () =>
    queries.libraryStatus === "watching" || (await actions.handleSaveStatus("watching"));

  return {
    credits: queries.credits,
    creditsPending: queries.creditsPending,
    detailError: queries.detailError,
    detailPending: queries.detailPending,
    editing: queries.watches.find((watch) => watch.id === editingId) ?? null,
    editingId,
    genres: queries.genres,
    handleDeleteLog: actions.handleDeleteLog,
    handleEpisodeLogged,
    handleLogged,
    handleRetryDetail: queries.refetchDetail,
    handleRetryWatches: queries.refetchWatches,
    handleSaveStatus: actions.handleSaveStatus,
    isTv: queries.isTv,
    libraryStatus: queries.libraryStatus,
    logOpen,
    pendingStatus: actions.pendingStatus,
    posters: queries.posters,
    setEditingId,
    setLogOpen,
    statusError: actions.statusError,
    watches: queries.watches,
    watchesError: queries.watchesError,
    watchesPending: queries.watchesPending,
    ...snapshot,
  };
};
