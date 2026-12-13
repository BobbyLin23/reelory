import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button as GlassButton } from "glisse";
import { EyeOff, Search, Star } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useSearchParams } from "react-router";

import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/arc/dialog/dialog";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { SearchField } from "@/components/arc/search-field/search-field";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { StaggerItem } from "@/components/motion/stagger-item";
import { PageIntro } from "@/components/page-intro";
import { LogSheet } from "@/components/title-page/log-sheet";
import { UnwatchDialog } from "@/components/unwatch-dialog";
import { useI18n } from "@/i18n/i18n";
import type { LibraryStatus, MediaType } from "@/utils/media";
import {
  LIBRARY_STATUSES,
  formatStars,
  formatWatchDate,
  isLibraryStatus,
  librarySnapshot,
  libraryStatusLabel,
  originalTitleOf,
  titleWithOriginal,
  tmdbImageUrl,
} from "@/utils/media";
import { client, orpc } from "@/utils/orpc";

import { AddTitleDialog } from "./add-title-dialog";
import { TitlePreview } from "./title-preview";
import type { ShelfPeek } from "./use-shelf-swipe";
import { useShelfSwipe } from "./use-shelf-swipe";

import styles from "./library-home.module.css";

export interface LibraryItem {
  genres: string[];
  id: string;
  latestWatch: {
    rating: number | null;
    tags: string[];
    watchedOn: string | null;
  } | null;
  mediaType: MediaType;
  originalTitle: string | null;
  posterPath: string | null;
  progress: { episode: number; season: number; watchedEpisodes: number } | null;
  status: LibraryStatus;
  title: string;
  tmdbId: number;
  year: number | null;
}

const titlePath = (entry: LibraryItem) => `/title/${entry.mediaType}/${entry.tmdbId}`;

/** The phone layout, which is also where a horizontal swipe changes the shelf. */
const mobileQuery = "(max-width: 899px)";
const subscribeMobile = (change: () => void) => {
  const query = window.matchMedia(mobileQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

const kindLabel = (mediaType: MediaType, t: (key: "common.film" | "common.series") => string) =>
  t(mediaType === "movie" ? "common.film" : "common.series");

const Poster = ({
  className,
  path,
  size,
}: {
  className: string;
  path: string | null;
  size: "w185" | "w500";
}) => {
  const src = tmdbImageUrl(path, size);
  return (
    <div aria-hidden="true" className={className}>
      {src === null ? null : <img alt="" src={src} />}
    </div>
  );
};

const LibrarySearch = ({ entries }: { entries: LibraryItem[] | undefined }) => {
  const { locale, t } = useI18n();
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const term = query.trim().toLowerCase();
  const matches = term
    ? (entries ?? []).filter(
        (entry) =>
          entry.title.toLowerCase().includes(term) ||
          entry.originalTitle?.toLowerCase().includes(term) === true,
      )
    : [];
  let message = "";
  if (entries?.length === 0) {
    message = t("records.searchEmpty");
  } else if (term && matches.length === 0) {
    message = t("records.searchNoMatch");
  } else if (matches.length > 0) {
    message = t("count.titlesFound", { count: matches.length });
  }

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          setQuery("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          aria-label={t("records.searchButton")}
          className={styles.actionTrigger}
          disabled={entries === undefined}
          size="lg"
          type="button"
          variant="secondary"
        >
          <Search aria-hidden="true" />
          <span className={styles.actionLabel}>{t("records.searchButton")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        closeLabel={t("arc.dialog.close")}
        description={t("records.searchDescription")}
        title={t("records.searchTitle")}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          field.current?.focus();
        }}
      >
        <div className={styles.titleSearch}>
          <SearchField
            ref={field}
            autoComplete="off"
            clearLabel={t("arc.search.clear")}
            label={t("records.searchLabel")}
            placeholder={t("records.searchPlaceholder")}
            value={query}
            onValueChange={setQuery}
          />
          <output className={!message || matches.length > 0 ? styles.srOnly : styles.searchMeta}>
            {message}
          </output>
          {matches.length > 0 ? (
            <ul aria-label={t("records.searchResultsLabel")} className={styles.searchResults}>
              {matches.map((entry) => {
                const original = originalTitleOf(entry.title, entry.originalTitle);
                return (
                  <li key={entry.id}>
                    <Link className={styles.searchResult} to={titlePath(entry)}>
                      <Poster className={styles.searchPoster} path={entry.posterPath} size="w185" />
                      <span className={styles.searchCopy}>
                        <span className={styles.cardTitle}>{entry.title}</span>
                        {original === null ? null : (
                          <span className={styles.originalTitle}>
                            <span className={styles.srOnly}>{t("media.originalTitle")}: </span>
                            {original}
                          </span>
                        )}
                        <span className={styles.searchMeta}>
                          {[
                            kindLabel(entry.mediaType, t),
                            entry.year,
                            libraryStatusLabel(entry.status, locale),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const WatchMeta = ({ watch }: { watch: LibraryItem["latestWatch"] }) => {
  const { locale, t } = useI18n();
  if (watch === null || (watch.rating === null && watch.watchedOn === null)) {
    return null;
  }
  const date = formatWatchDate(watch.watchedOn, locale);
  const rating = watch.rating === null ? null : formatStars(watch.rating);
  return (
    <p className={styles.meta}>
      <span aria-hidden="true" className={styles.watchMeta}>
        {date === null ? null : <span className={styles.dateFull}>{date}</span>}
        {watch.watchedOn === null ? null : (
          <span className={styles.dateCompact}>{watch.watchedOn}</span>
        )}
        {rating === null ? null : (
          <span className={styles.rating}>
            {date === null ? null : <span className={styles.watchDivider}>·</span>}
            <Star className={styles.star} fill="currentColor" size={12} strokeWidth={0} />
            {rating}
          </span>
        )}
      </span>
      <span className={styles.srOnly}>
        {[date, rating === null ? null : t("records.searchRated", { value: rating })]
          .filter(Boolean)
          .join(", ")}
      </span>
    </p>
  );
};

const TitleMeta = ({ entry }: { entry: LibraryItem }) => {
  const { t } = useI18n();

  return (
    <p className={`${styles.meta} ${styles.yearMeta}`}>
      {entry.year ?? t("common.noYear")} · {kindLabel(entry.mediaType, t)}
    </p>
  );
};

const PosterGrid = ({
  enter = true,
  entries,
  onPreview,
  onUnwatch,
}: {
  enter?: boolean;
  entries: LibraryItem[];
  onPreview: (entry: LibraryItem) => void;
  onUnwatch: (entry: LibraryItem) => void;
}) => {
  const { t } = useI18n();

  return (
    <ul className={styles.grid}>
      {entries.map((entry, index) => {
        const original = originalTitleOf(entry.title, entry.originalTitle);
        return (
          <StaggerItem enter={enter} index={index} key={entry.id}>
            <div className={styles.cardWrap}>
              <Link
                aria-haspopup={entry.status === "want" ? undefined : "dialog"}
                className={styles.card}
                to={titlePath(entry)}
                onClick={(event) => {
                  // Want still opens the page where it can be saved; the other shelves
                  // answer the click here. Modified presses keep the link's own behavior,
                  // so opening the title in a new tab still works.
                  if (
                    entry.status === "want" ||
                    event.defaultPrevented ||
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  ) {
                    return;
                  }
                  event.preventDefault();
                  onPreview(entry);
                }}
              >
                <Poster className={styles.cardPoster} path={entry.posterPath} size="w500" />
                <div className={styles.cardCopy}>
                  <p className={styles.cardTitle}>{entry.title}</p>
                  {original === null ? null : (
                    <p className={styles.originalTitle} title={original}>
                      <span className={styles.srOnly}>{t("media.originalTitle")}: </span>
                      {original}
                    </p>
                  )}
                  <TitleMeta entry={entry} />
                  <WatchMeta watch={entry.latestWatch} />
                </div>
              </Link>
              {entry.status === "watched" ? (
                <GlassButton
                  aria-haspopup="dialog"
                  aria-label={t("title.unwatchCard", {
                    title: titleWithOriginal(entry.title, original),
                  })}
                  className={styles.unwatch}
                  icon={<EyeOff aria-hidden="true" />}
                  size="sm"
                  title={t("title.unwatch")}
                  type="button"
                  onClick={() => onUnwatch(entry)}
                />
              ) : null}
            </div>
          </StaggerItem>
        );
      })}
    </ul>
  );
};

const Shelf = ({
  enter = true,
  entries,
  hidden = false,
  onPreview,
  onUnwatch,
  status,
}: {
  enter?: boolean;
  entries: LibraryItem[];
  hidden?: boolean;
  onPreview: (entry: LibraryItem) => void;
  onUnwatch: (entry: LibraryItem) => void;
  status: LibraryStatus;
}) => {
  const { locale, t } = useI18n();
  const emptyStates: Record<LibraryStatus, { description: string; title: string }> = {
    want: {
      description: t("records.emptyWantDescription"),
      title: t("records.emptyWantTitle"),
    },
    watched: {
      description: t("records.emptyWatchedDescription"),
      title: t("records.emptyWatchedTitle"),
    },
    watching: {
      description: t("records.emptyWatchingDescription"),
      title: t("records.emptyWatchingTitle"),
    },
  };
  const headingId = hidden ? undefined : "records-shelf";

  return (
    <section aria-hidden={hidden || undefined} aria-labelledby={headingId} className={styles.shelf}>
      <div key={status} className={styles.shelfTitle}>
        <h2 className={styles.shelfHeading} id={headingId}>
          {libraryStatusLabel(status, locale)}
        </h2>
        <span className={styles.shelfCount}>{t("count.titles", { count: entries.length })}</span>
      </div>
      {entries.length === 0 ? (
        <EmptyState {...emptyStates[status]} />
      ) : (
        <PosterGrid enter={enter} entries={entries} onPreview={onPreview} onUnwatch={onUnwatch} />
      )}
    </section>
  );
};

export const LibraryHome = () => {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const libraryQuery = useQuery(orpc.library.overview.queryOptions());
  const [searchParams, setSearchParams] = useSearchParams();
  const [unwatchTarget, setUnwatchTarget] = useState<LibraryItem | null>(null);
  const backfillRequested = useRef(false);
  const [preview, setPreview] = useState<LibraryItem | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [recordTarget, setRecordTarget] = useState<LibraryItem | null>(null);
  const setStatus = useMutation(orpc.library.setStatus.mutationOptions());
  const recordTv = useQuery(
    orpc.tmdb.tv.detail.queryOptions({
      enabled: recordTarget?.mediaType === "tv",
      input: { id: recordTarget?.tmdbId ?? 0 },
    }),
  );
  const statusParam = searchParams.get("status");
  const statusFromUrl: LibraryStatus = isLibraryStatus(statusParam) ? statusParam : "want";
  // A tap or swipe moves the shelf at once and lets the URL catch up; a sidebar link or the
  // back button still moves it, because the URL stays the value every other surface reads.
  const [pendingStatus, setPendingStatus] = useState<LibraryStatus | null>(null);
  const status = pendingStatus ?? statusFromUrl;
  useEffect(() => {
    setPendingStatus(null);
  }, [statusFromUrl]);
  const counts = libraryQuery.data?.counts ?? { want: 0, watched: 0, watching: 0 };
  const entries = libraryQuery.data?.entries ?? [];
  const visible = entries.filter((entry) => entry.status === status);

  // Saved entries from before original titles were captured fill themselves in
  // once per visit, so old shelves get the same treatment as new saves.
  useEffect(() => {
    const saved = libraryQuery.data?.entries;
    if (
      backfillRequested.current ||
      saved === undefined ||
      !saved.some((entry) => entry.originalTitle === null)
    ) {
      return;
    }
    backfillRequested.current = true;
    const run = async () => {
      try {
        const { updated } = await client.library.backfillOriginalTitles();
        if (updated > 0) {
          await queryClient.invalidateQueries({ queryKey: orpc.library.overview.key() });
        }
      } catch {
        // The next Records visit retries when TMDB is reachable again.
      }
    };
    void run();
  }, [libraryQuery.data, queryClient]);

  // The URL carries the status so the sidebar, the phone tabs, and a shared link all show the same shelf.
  const changeStatus = (value: string) => {
    if (!isLibraryStatus(value)) {
      return;
    }
    setPendingStatus(value);
    const next = new URLSearchParams(searchParams);
    next.set("status", value);
    setSearchParams(next, { replace: true });
  };

  const mobile = useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(mobileQuery).matches,
    () => false,
  );
  const [peek, setPeek] = useState<ShelfPeek | null>(null);
  const shelfRef = useRef<HTMLDivElement>(null);
  const shelfSwipe = useShelfSwipe({
    enabled: mobile,
    onPeek: setPeek,
    onStatusChange: changeStatus,
    shelfRef,
    status,
  });
  const peekEntries = peek === null ? [] : entries.filter((entry) => entry.status === peek.status);

  const openPreview = (entry: LibraryItem) => {
    setPreview(entry);
    setPreviewOpen(true);
  };

  // The preview leaves the top layer before the watch sheet mounts, so the two
  // native dialogs never stack.
  const recordProgress = () => {
    if (preview === null) {
      return;
    }
    setPreview(null);
    setPreviewOpen(false);
    setRecordTarget(preview);
  };

  // A whole-series watch finishes the series, as it does on the title page; a
  // single episode leaves it on the Watching shelf.
  const handleRecorded = async (watch: { season: number | null }) => {
    if (recordTarget === null) {
      return;
    }
    const next = recordTarget.mediaType === "tv" && watch.season !== null ? "watching" : "watched";
    if (next === recordTarget.status) {
      return;
    }
    try {
      await setStatus.mutateAsync({
        mediaType: recordTarget.mediaType,
        snapshot: librarySnapshot({
          genres: recordTarget.genres.map((name) => ({ name })),
          originalTitle: recordTarget.originalTitle,
          posterPath: recordTarget.posterPath,
          title: recordTarget.title,
          year: recordTarget.year,
        }),
        status: next,
        tmdbId: recordTarget.tmdbId,
      });
    } catch {
      // The watch itself is saved; the shelf keeps its old status so the user can retry.
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.library.overview.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.library.list.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.lists.get.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.stats.monthly.key() }),
    ]);
  };

  const intro = (
    <header className={styles.pageHeader}>
      <div className={styles.introWrap}>
        <PageIntro description={t("records.description")} title={t("records.title")} />
      </div>
      <div aria-label={t("records.statusControl")} className={styles.mobileTabs} role="group">
        {LIBRARY_STATUSES.map((value) => {
          const label = libraryStatusLabel(value, locale);
          return (
            <button
              key={value}
              aria-label={`${label}, ${t("count.titles", { count: counts[value] })}`}
              aria-pressed={status === value}
              className={styles.mobileTab}
              type="button"
              onClick={() => changeStatus(value)}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className={styles.pageActions}>
        <LibrarySearch entries={libraryQuery.data?.entries} />
        <AddTitleDialog />
      </div>
    </header>
  );

  if (libraryQuery.error) {
    return (
      <div className={styles.page}>
        {intro}
        <Alert title={t("records.loadError")} tone="danger">
          <Button type="button" variant="secondary" onClick={() => libraryQuery.refetch()}>
            {t("common.tryAgain")}
          </Button>
        </Alert>
      </div>
    );
  }
  return (
    <div className={styles.page} {...shelfSwipe}>
      {intro}
      <Skeleton label={t("records.loading")} lines={6} loading={libraryQuery.isPending}>
        <div className={styles.library} data-status={status} ref={shelfRef}>
          <Shelf
            enter={peek?.status !== status}
            entries={visible}
            status={status}
            onPreview={openPreview}
            onUnwatch={setUnwatchTarget}
          />
          {peek === null ? null : (
            <div aria-hidden="true" className={styles.peek} data-side={peek.side} inert>
              <Shelf
                enter={false}
                entries={peekEntries}
                hidden
                status={peek.status}
                onPreview={openPreview}
                onUnwatch={setUnwatchTarget}
              />
            </div>
          )}
        </div>
      </Skeleton>
      {preview === null ? null : (
        <TitlePreview
          entry={preview}
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          onRecordProgress={recordProgress}
        />
      )}
      {recordTarget === null ? null : (
        <LogSheet
          entry={null}
          formKey={`${recordTarget.mediaType}:${recordTarget.tmdbId}`}
          mediaType="tv"
          open
          seasons={recordTv.data?.seasons ?? []}
          tmdbId={recordTarget.tmdbId}
          onOpenChange={(open) => {
            if (!open) {
              setRecordTarget(null);
            }
          }}
          onSaved={handleRecorded}
        />
      )}
      {unwatchTarget === null ? null : (
        <UnwatchDialog
          mediaType={unwatchTarget.mediaType}
          open
          title={titleWithOriginal(
            unwatchTarget.title,
            originalTitleOf(unwatchTarget.title, unwatchTarget.originalTitle),
          )}
          tmdbId={unwatchTarget.tmdbId}
          onOpenChange={(open) => {
            if (!open) {
              setUnwatchTarget(null);
            }
          }}
        />
      )}
    </div>
  );
};
