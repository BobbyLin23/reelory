import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button as GlassButton } from "glisse";
import { EyeOff, Search, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/arc/dialog/dialog";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { SearchField } from "@/components/arc/search-field/search-field";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { StaggerItem } from "@/components/motion/stagger-item";
import { PageIntro } from "@/components/page-intro";
import { UnwatchDialog } from "@/components/unwatch-dialog";
import { useI18n } from "@/i18n/i18n";
import type { LibraryStatus, MediaType } from "@/utils/media";
import {
  LIBRARY_STATUSES,
  formatStars,
  formatWatchDate,
  isLibraryStatus,
  libraryStatusLabel,
  originalTitleOf,
  titleWithOriginal,
  tmdbImageUrl,
} from "@/utils/media";
import { client, orpc } from "@/utils/orpc";

import { AddTitleDialog } from "./add-title-dialog";

import styles from "./library-home.module.css";

interface LibraryItem {
  id: string;
  latestWatch: { rating: number | null; watchedOn: string | null } | null;
  mediaType: MediaType;
  originalTitle: string | null;
  posterPath: string | null;
  status: LibraryStatus;
  title: string;
  tmdbId: number;
  year: number | null;
}

const titlePath = (entry: LibraryItem) => `/title/${entry.mediaType}/${entry.tmdbId}`;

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
  entries,
  onUnwatch,
}: {
  entries: LibraryItem[];
  onUnwatch: (entry: LibraryItem) => void;
}) => {
  const { t } = useI18n();

  return (
    <ul className={styles.grid}>
      {entries.map((entry, index) => {
        const original = originalTitleOf(entry.title, entry.originalTitle);
        return (
          <StaggerItem index={index} key={entry.id}>
            <div className={styles.cardWrap}>
              <Link className={styles.card} to={titlePath(entry)}>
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

export const LibraryHome = () => {
  const { locale, t } = useI18n();
  const libraryQuery = useQuery(orpc.library.overview.queryOptions());
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [unwatchTarget, setUnwatchTarget] = useState<LibraryItem | null>(null);
  const backfillRequested = useRef(false);
  const statusParam = searchParams.get("status");
  const status: LibraryStatus = isLibraryStatus(statusParam) ? statusParam : "want";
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
    const next = new URLSearchParams(searchParams);
    next.set("status", value);
    setSearchParams(next, { replace: true });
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

  return (
    <div className={styles.page}>
      {intro}
      <Skeleton label={t("records.loading")} lines={6} loading={libraryQuery.isPending}>
        <div className={styles.library}>
          <section aria-labelledby="records-shelf" className={styles.shelf}>
            <div key={status} className={styles.shelfTitle}>
              <h2 className={styles.shelfHeading} id="records-shelf">
                {libraryStatusLabel(status, locale)}
              </h2>
              <span className={styles.shelfCount}>
                {t("count.titles", { count: visible.length })}
              </span>
            </div>
            {visible.length === 0 ? (
              <EmptyState {...emptyStates[status]} />
            ) : (
              <PosterGrid entries={visible} onUnwatch={setUnwatchTarget} />
            )}
          </section>
        </div>
      </Skeleton>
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
