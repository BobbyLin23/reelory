import type { TmdbMediaSummary } from "@reelory/api/tmdb/schemas";
import { useQuery } from "@tanstack/react-query";
import { Modal, Sheet } from "glisse";
import { SearchX } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { Alert } from "@/components/arc/alert/alert";
import { Badge } from "@/components/arc/badge/badge";
import { Button } from "@/components/arc/button/button";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { SearchField } from "@/components/arc/search-field/search-field";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { useI18n } from "@/i18n/i18n";
import type { Locale } from "@/i18n/locale";
import { translate } from "@/i18n/messages";
import type { MediaType } from "@/utils/media";
import { originalTitleOf, tmdbImageUrl, yearFromDate } from "@/utils/media";
import { orpc } from "@/utils/orpc";
import { useTmdbSearchInput } from "@/utils/use-tmdb-search-input";

import { listTitleKey } from "./use-list-titles";

import styles from "./lists.module.css";

const compactQuery = "(max-width: 639px)";
const subscribeCompact = (change: () => void) => {
  const query = window.matchMedia(compactQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

const kindLabel = (mediaType: MediaType, locale: Locale) =>
  translate(locale, mediaType === "movie" ? "common.film" : "common.series");

interface TitleRef {
  mediaType: MediaType;
  tmdbId: number;
}

type TitleSummary = Extract<TmdbMediaSummary, { mediaType: "movie" | "tv" }>;

const isTitle = (result: TmdbMediaSummary): result is TitleSummary => result.mediaType !== "person";

const SearchResults = ({
  addingKey,
  inList,
  onAdd,
  query,
}: {
  addingKey: string | null;
  inList: Set<string>;
  onAdd: (ref: TitleRef) => void;
  query: string;
}) => {
  const { locale, t } = useI18n();
  const search = useQuery(orpc.tmdb.search.queryOptions({ input: { query } }));
  const results = (search.data?.results ?? []).filter(isTitle);
  const total = search.data?.totalResults ?? 0;
  const count =
    (search.data?.totalPages ?? 0) > 1
      ? t("discover.showing", { shown: results.length, total })
      : t("count.matches", { count: total });

  if (search.isError) {
    return (
      <Alert title={t("discover.searchErrorTitle")} tone="danger">
        <p>{t("discover.searchErrorHelp")}</p>
        <Button type="button" variant="secondary" onClick={() => search.refetch()}>
          {t("common.tryAgain")}
        </Button>
      </Alert>
    );
  }

  if (search.isPending) {
    return <Skeleton label={t("discover.loadingSearch")} lines={5} />;
  }

  if (results.length === 0) {
    return (
      <EmptyState
        description={t("discover.noResultsDescription")}
        icon={<SearchX aria-hidden="true" size={20} />}
        title={t("discover.noResultsTitle")}
      />
    );
  }

  return (
    <section aria-labelledby="list-search-heading" className={styles.searchResults}>
      <h3 className={styles.resultsHeading} id="list-search-heading">
        {t("discover.resultsFor", { query })}
      </h3>
      <p className={styles.note}>{count}</p>
      <ul className={styles.results}>
        {results.map((result) => {
          const titleRef: TitleRef = {
            mediaType: result.mediaType,
            tmdbId: result.id,
          };
          const key = listTitleKey(titleRef);
          const name = result.mediaType === "movie" ? result.title : result.name;
          const original = originalTitleOf(
            name,
            result.mediaType === "movie" ? result.originalTitle : result.originalName,
          );
          const year = yearFromDate(
            result.mediaType === "movie" ? result.releaseDate : result.firstAirDate,
          );
          const poster = tmdbImageUrl(result.posterPath, "w185");
          return (
            <li className={styles.resultRow} key={key}>
              <span aria-hidden="true" className={styles.resultPoster}>
                {poster === null ? null : <img alt="" src={poster} />}
              </span>
              <span className={styles.resultCopy}>
                <span className={styles.cardTitle}>{name}</span>
                {original === null ? null : (
                  <span className={styles.originalTitle}>
                    <span className="sr-only">{t("media.originalTitle")}: </span>
                    {original}
                  </span>
                )}
                <span className={styles.meta}>
                  {year ?? t("common.noYear")} · {kindLabel(titleRef.mediaType, locale)}
                </span>
              </span>
              {inList.has(key) ? (
                <Badge pill size="sm">
                  {t("lists.inList")}
                </Badge>
              ) : (
                <Button
                  loading={addingKey === key}
                  size="sm"
                  type="button"
                  variant="secondary"
                  onClick={() => onAdd(titleRef)}
                >
                  {t("common.add")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

interface ListSearchDialogProps {
  addingKey: string | null;
  error: string | null;
  inList: Set<string>;
  onAdd: (ref: TitleRef) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

/** Searching TMDB is a focused task, so the list page keeps it in a dialog instead of a section below the titles. */
export const ListSearchDialog = ({
  addingKey,
  error,
  inList,
  onAdd,
  onOpenChange,
  open,
}: ListSearchDialogProps) => {
  const { t } = useI18n();
  const { fieldProps, onSubmit, query, reset } = useTmdbSearchInput();
  const field = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const compact = useSyncExternalStore(
    subscribeCompact,
    () => window.matchMedia(compactQuery).matches,
    () => false,
  );
  const close = (next: boolean) => {
    if (!next) {
      reset();
    }
    onOpenChange(next);
  };

  // The field is the point of the dialog, so focus lands in it as soon as the dialog settles.
  useEffect(() => {
    if (!open) {
      return;
    }
    const frame = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [compact, open]);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [error]);

  // A native dialog leaves one Tab stop on the body, so wrap from the ends instead of dropping focus off the dialog.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") {
        return;
      }
      const dialog = field.current?.closest("dialog");
      if (!(dialog instanceof HTMLDialogElement) || !dialog.open) {
        return;
      }
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((node) => node.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (first === undefined || last === undefined) {
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const body = (
    <div
      className={styles.searchDialogBody}
      onKeyDown={(event) => {
        // Escape closes the dialog; without this the focused search input would only clear itself first.
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          close(false);
        }
      }}
    >
      <form onSubmit={onSubmit}>
        <SearchField
          {...fieldProps}
          ref={field}
          autoComplete="off"
          clearLabel={t("arc.search.clear")}
          label={t("lists.searchLabel")}
          maxLength={200}
          placeholder={t("lists.searchPlaceholder")}
        />
      </form>
      {error === null ? null : (
        <p ref={errorRef} className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {query === "" ? (
        <p className={styles.note}>{t("lists.addTitlesDescription")}</p>
      ) : (
        <SearchResults
          key={query}
          addingKey={addingKey}
          inList={inList}
          query={query}
          onAdd={(titleRef) => {
            onAdd(titleRef);
            // The Add button becomes a badge, so keep the keyboard in the field rather than dropping it to the page.
            requestAnimationFrame(() => field.current?.focus());
          }}
        />
      )}
    </div>
  );

  if (compact) {
    return (
      <Sheet
        closeButton
        fullWidth
        open={open}
        snapPoints={[0.94]}
        title={t("lists.addTitles")}
        onOpenChange={close}
      >
        {body}
      </Sheet>
    );
  }

  return (
    <Modal open={open} size="md" title={t("lists.addTitles")} onOpenChange={close}>
      <Modal.Body>{body}</Modal.Body>
    </Modal>
  );
};
