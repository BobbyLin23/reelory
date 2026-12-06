import { useQuery } from "@tanstack/react-query";
import { Button as GlassButton, Modal, Sheet } from "glisse";
import { ChevronRight, ListVideo, X } from "lucide-react";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { Link, useNavigate } from "react-router";

import { Badge } from "@/components/arc/badge/badge";
import { Rating } from "@/components/arc/rating/rating";
import { useI18n } from "@/i18n/i18n";
import type { LibraryStatus, MediaType } from "@/utils/media";
import { formatWatchDate, libraryStatusLabel, ratingToStars, tmdbImageUrl } from "@/utils/media";
import { orpc } from "@/utils/orpc";

import styles from "./title-preview.module.css";

/** What the quick look reads from a Records card, so the card keeps ownership of its full row. */
interface PreviewEntry {
  genres: string[];
  id: string;
  latestWatch: {
    rating: number | null;
    tags: string[];
    watchedOn: string | null;
  } | null;
  mediaType: MediaType;
  posterPath: string | null;
  progress: { episode: number; season: number; watchedEpisodes: number } | null;
  status: LibraryStatus;
  title: string;
  tmdbId: number;
  year: number | null;
}

interface TitlePreviewProps {
  entry: PreviewEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRecordProgress: () => void;
}

const compactQuery = "(max-width: 639px)";
const subscribeCompact = (change: () => void) => {
  const query = window.matchMedia(compactQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

const recordable = (entry: PreviewEntry) => entry.status === "watching" && entry.mediaType === "tv";

const PreviewActions = ({
  entry,
  onRecordProgress,
  onViewDetails,
}: {
  entry: PreviewEntry;
  onRecordProgress: () => void;
  onViewDetails: () => void;
}) => {
  const { t } = useI18n();
  const canRecord = recordable(entry);

  return (
    <>
      <GlassButton
        size="lg"
        type="button"
        variant={canRecord ? "glass" : "filled"}
        onClick={onViewDetails}
      >
        {t("records.previewDetails")}
      </GlassButton>
      {canRecord ? (
        <GlassButton size="lg" type="button" variant="filled" onClick={onRecordProgress}>
          {t("records.previewProgress")}
        </GlassButton>
      ) : null}
    </>
  );
};

const PreviewBody = ({
  entry,
  onOpenList,
}: {
  entry: PreviewEntry;
  onOpenList: (listId: string) => void;
}) => {
  const { locale, t } = useI18n();
  const tagsHeading = useId();
  const listsHeading = useId();
  const listsQuery = useQuery(
    orpc.lists.forTitle.queryOptions({
      input: { mediaType: entry.mediaType, tmdbId: entry.tmdbId },
    }),
  );
  const poster = tmdbImageUrl(entry.posterPath, "w500");
  const lists = listsQuery.data?.filter((list) => list.hasTitle) ?? [];
  const watch = entry.latestWatch;
  const rating = watch?.rating ?? null;
  const tags = watch?.tags ?? [];
  const date = watch === null ? null : formatWatchDate(watch.watchedOn, locale);
  const kind = t(entry.mediaType === "movie" ? "common.film" : "common.series");

  return (
    <div className={styles.preview}>
      <div className={styles.lead}>
        <div className={styles.poster}>{poster === null ? null : <img alt="" src={poster} />}</div>
        <div className={styles.copy}>
          <div className={styles.meta}>
            <Badge pill size="sm">
              {libraryStatusLabel(entry.status, locale)}
            </Badge>
            <span>{[entry.year ?? t("common.noYear"), kind].join(" · ")}</span>
          </div>
          {entry.genres.length === 0 ? null : (
            <ul className={styles.genres}>
              {entry.genres.map((genre) => (
                <li key={genre}>
                  <Badge size="sm">{genre}</Badge>
                </li>
              ))}
            </ul>
          )}
          {watch === null ? null : (
            <div className={styles.watch}>
              <p className={styles.watchDate}>
                {t("records.previewWatchedOn", { date: date ?? t("common.unknownDate") })}
              </p>
              {rating === null ? null : (
                <Rating
                  allowHalf
                  formatSpokenValue={(value, max) => t("arc.rating.spoken", { max, value })}
                  formatValue={(value, max) => t("arc.rating.value", { max, value })}
                  label={t("title.yourRating")}
                  max={5}
                  readOnly
                  showValue
                  size="sm"
                  value={ratingToStars(rating)}
                  valueLabels={[]}
                />
              )}
            </div>
          )}
        </div>
      </div>
      {entry.progress === null ? null : (
        <p className={styles.progress}>
          {t("series.watchedProgressCount", {
            count: entry.progress.watchedEpisodes,
            episode: entry.progress.episode,
            season: entry.progress.season,
          })}
        </p>
      )}
      {tags.length === 0 ? null : (
        <section aria-labelledby={tagsHeading} className={styles.section}>
          <h3 className={styles.heading} id={tagsHeading}>
            {t("log.tagsLabel")}
          </h3>
          <ul className={styles.tags}>
            {tags.map((tag) => (
              <li key={tag}>
                <Badge pill size="sm">
                  {tag}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      )}
      {lists.length === 0 ? null : (
        <section aria-labelledby={listsHeading} className={styles.section}>
          <h3 className={styles.heading} id={listsHeading}>
            {t("lists.title")}
          </h3>
          <ul className={styles.lists}>
            {lists.map((list) => (
              <li key={list.id}>
                <Link
                  className={styles.listLink}
                  to={`/lists/${list.id}`}
                  onClick={(event) => {
                    if (
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    ) {
                      return;
                    }
                    event.preventDefault();
                    onOpenList(list.id);
                  }}
                >
                  <ListVideo aria-hidden="true" size={18} strokeWidth={1.75} />
                  <span>{list.name}</span>
                  <ChevronRight aria-hidden="true" size={16} strokeWidth={1.75} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export const TitlePreview = ({
  entry,
  open,
  onOpenChange,
  onRecordProgress,
}: TitlePreviewProps) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const pushed = useRef(false);
  // The progress button opens the watch form, which needs the season list. Load
  // it while the preview is open so the form never starts with only "Whole series".
  useQuery(
    orpc.tmdb.tv.detail.queryOptions({
      enabled: open && recordable(entry),
      input: { id: entry.tmdbId },
    }),
  );
  const compact = useSyncExternalStore(
    subscribeCompact,
    () => window.matchMedia(compactQuery).matches,
    () => false,
  );

  // On phones the sheet owns a history entry, so the system back gesture closes
  // it instead of leaving Records. A later View details replaces that entry.
  useEffect(() => {
    if (!open || !compact) {
      return;
    }
    const onPop = () => {
      if (!pushed.current) {
        return;
      }
      pushed.current = false;
      onOpenChange(false);
    };
    window.addEventListener("popstate", onPop);
    if (!pushed.current) {
      pushed.current = true;
      navigate(`${window.location.pathname}${window.location.search}`, {
        preventScrollReset: true,
      });
    }
    return () => window.removeEventListener("popstate", onPop);
  }, [compact, navigate, open, onOpenChange]);

  const leavePreview = (to: string) => {
    const replace = pushed.current;
    pushed.current = false;
    onOpenChange(false);
    navigate(to, { replace });
  };

  const recordProgress = () => {
    if (pushed.current) {
      pushed.current = false;
      navigate(-1);
    }
    onRecordProgress();
  };

  const close = (next: boolean) => {
    if (!next && pushed.current) {
      pushed.current = false;
      navigate(-1);
    }
    onOpenChange(next);
  };

  const body = <PreviewBody entry={entry} onOpenList={(id) => leavePreview(`/lists/${id}`)} />;
  const actions = (
    <PreviewActions
      entry={entry}
      onRecordProgress={recordProgress}
      onViewDetails={() => leavePreview(`/title/${entry.mediaType}/${entry.tmdbId}`)}
    />
  );

  const closeLabel = t("arc.dialog.close");

  if (compact) {
    return (
      <Sheet
        action={
          <GlassButton
            aria-label={closeLabel}
            icon={<X aria-hidden="true" />}
            type="button"
            onClick={() => close(false)}
          />
        }
        open={open}
        title={entry.title}
        onOpenChange={close}
      >
        {body}
        <div className={styles.actions}>{actions}</div>
      </Sheet>
    );
  }

  return (
    <Modal footer={actions} open={open} size="lg" onOpenChange={close}>
      <Modal.Header>
        <Modal.Title>{entry.title}</Modal.Title>
        <Modal.Close aria-label={closeLabel} />
      </Modal.Header>
      <Modal.Body>{body}</Modal.Body>
    </Modal>
  );
};
