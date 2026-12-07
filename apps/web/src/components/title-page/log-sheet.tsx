import type { AppRouterClient } from "@reelory/api/routers/index";
import type { TmdbSeasonDetail, TmdbTvDetail } from "@reelory/api/tmdb/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Modal, Select, Sheet } from "glisse";
import { X } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";

import { useToday } from "@/components/arc/lib/use-today";
import { Rating } from "@/components/arc/rating/rating";
import { Textarea } from "@/components/arc/textarea/textarea";
import { useI18n } from "@/i18n/i18n";
import type { MessageKey, MessageParams } from "@/i18n/messages";
import {
  VIEWING_METHODS,
  fromIsoDate,
  ratingToStars,
  starsToRating,
  toIsoDate,
  viewingMethodLabel,
} from "@/utils/media";
import { orpc } from "@/utils/orpc";

import { LabelPicker } from "./label-picker";
import { ProviderPicker } from "./provider-picker";
import type { ViewingProvider } from "./provider-picker";
import { WatchDateField } from "./watch-date-field";

import styles from "./title-page.module.css";

type WatchLog = Awaited<ReturnType<AppRouterClient["watch"]["list"]>>[number];
interface LogSheetProps {
  entry: WatchLog | null;
  formKey: string;
  mediaType: "movie" | "tv";
  open: boolean;
  seasons: TmdbTvDetail["seasons"];
  tmdbId: number;
  onOpenChange: (open: boolean) => void;
  onSaved: (watch: { season: number | null }) => Promise<unknown>;
}

const none = "none";

const compactQuery = "(max-width: 639px)";
const subscribeCompact = (change: () => void) => {
  const query = window.matchMedia(compactQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

const episodeOptions = (
  season: TmdbSeasonDetail | undefined,
  t: (key: MessageKey, params?: MessageParams) => string,
) => {
  const choose = { label: t("log.chooseEpisode"), value: none };
  if (season === undefined) {
    return [choose];
  }
  return [
    choose,
    ...season.episodes.map((episode) => ({
      label: `${episode.episodeNumber}. ${episode.name}`,
      value: String(episode.episodeNumber),
    })),
  ];
};

const LogForm = ({
  compact,
  entry,
  mediaType,
  onOpenChange,
  onSaved,
  seasons,
  tmdbId,
}: Omit<LogSheetProps, "formKey" | "open"> & { compact: boolean }) => {
  const { locale, t } = useI18n();
  const today = useToday();
  const errorId = useId();
  const methodId = useId();
  const seasonId = useId();
  const episodeId = useId();
  const queryClient = useQueryClient();
  const isTv = mediaType === "tv";
  const [stars, setStars] = useState(() => ratingToStars(entry?.rating ?? null));
  const [review, setReview] = useState(() => entry?.review ?? "");
  const [tags, setTags] = useState<string[]>(() => entry?.tags ?? []);
  const [viewingMethod, setViewingMethod] = useState(() => entry?.viewingMethod ?? null);
  const [viewingProvider, setViewingProvider] = useState<ViewingProvider | null>(() =>
    entry?.viewingMethod === "streaming" ? (entry.viewingProvider ?? null) : null,
  );
  const [season, setSeason] = useState(() =>
    entry?.season === null || entry?.season === undefined ? none : String(entry.season),
  );
  const [episode, setEpisode] = useState(() =>
    entry?.episode === null || entry?.episode === undefined ? none : String(entry.episode),
  );
  const [watchedOn, setWatchedOn] = useState<string | null | undefined>(() =>
    entry === null ? undefined : entry.watchedOn,
  );
  const [error, setError] = useState<string | null>(null);
  const todayDate = today === undefined ? null : toIsoDate(today);
  const resolvedDate = watchedOn === undefined ? todayDate : watchedOn;
  const seasonNumber = season === none ? null : Number(season);
  const labelQuery = useQuery(orpc.watch.tags.queryOptions());
  const seasonQuery = useQuery(
    orpc.tmdb.tv.season.queryOptions({
      enabled: isTv && seasonNumber !== null,
      input: { id: tmdbId, seasonNumber: seasonNumber ?? 0 },
    }),
  );
  const logWatch = useMutation(orpc.watch.log.mutationOptions());
  const updateWatch = useMutation(orpc.watch.update.mutationOptions());
  const pending = logWatch.isPending || updateWatch.isPending;
  const episodeChosen = season === none ? episode === none : episode !== none;
  const canSave = episodeChosen && !pending;
  const methodItems = [
    { label: t("log.viewingMethodNone"), value: none },
    ...VIEWING_METHODS.filter((method) => method !== "other" || viewingMethod === "other").map(
      (method) => ({
        disabled: method === "other",
        label: viewingMethodLabel(method, locale),
        value: method,
      }),
    ),
  ];
  const save = async () => {
    if (!canSave) {
      return;
    }
    setError(null);
    const fields = {
      episode: episode === none ? null : Number(episode),
      rating: starsToRating(stars),
      review: review.trim() === "" ? null : review.trim(),
      season: season === none ? null : Number(season),
      tags,
      viewingMethod,
      viewingProvider,
      watchedOn: resolvedDate,
    };
    try {
      const saved = await (entry === null
        ? logWatch.mutateAsync({
            mediaType,
            tmdbId,
            ...fields,
            viewingMethod: viewingMethod === "other" ? null : viewingMethod,
          })
        : updateWatch.mutateAsync({ id: entry.id, ...fields }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.library.list.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.library.overview.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.watch.list.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.watch.tags.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.stats.monthly.key() }),
      ]);
      await onSaved(saved);
      onOpenChange(false);
    } catch {
      setError(t("log.saveError"));
    }
  };

  return (
    <form
      aria-describedby={error === null ? undefined : errorId}
      className={compact ? `${styles.form} ${styles.sheetForm}` : styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className={styles.formFields}>
        <WatchDateField
          label={t("log.dateLabel")}
          placeholder={t("log.datePlaceholder")}
          value={resolvedDate === null ? undefined : fromIsoDate(resolvedDate)}
          onChange={(date) => setWatchedOn(date === undefined ? null : toIsoDate(date))}
        />
        <Rating
          allowClear
          allowHalf
          clearedLabel={t("arc.rating.cleared")}
          emptyLabel={t("log.noRating")}
          formatSpokenValue={(value, max) => t("arc.rating.spoken", { max, value })}
          formatValue={(value, max) => t("arc.rating.value", { max, value })}
          label={t("log.ratingLabel")}
          max={5}
          value={stars}
          onChange={setStars}
        />
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={methodId}>
            {t("log.viewingMethodLabel")}
          </label>
          <Select
            id={methodId}
            items={methodItems}
            value={viewingMethod ?? none}
            onValueChange={(value) => {
              const method = VIEWING_METHODS.find((candidate) => candidate === value) ?? null;
              setViewingMethod(method);
              if (method !== "streaming") {
                setViewingProvider(null);
              }
            }}
          />
        </div>
        {viewingMethod === "streaming" && (
          <ProviderPicker
            label={t("log.viewingProviderLabel")}
            value={viewingProvider}
            onChange={setViewingProvider}
          />
        )}
        <Textarea
          description={t("log.reviewDescription")}
          label={t("log.reviewLabel")}
          rows={4}
          value={review}
          onChange={(event) => setReview(event.target.value)}
        />
        <LabelPicker
          description={t("log.tagsDescription")}
          label={t("log.tagsLabel")}
          options={labelQuery.data ?? []}
          placeholder={t("log.tagsPlaceholder")}
          value={tags}
          onChange={setTags}
        />
        {isTv ? (
          <div className={styles.pair}>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor={seasonId}>
                {t("log.seasonLabel")}
              </label>
              <Select
                id={seasonId}
                items={[
                  { label: t("log.wholeSeries"), value: none },
                  ...seasons.map((item) => ({
                    label: item.name,
                    value: String(item.seasonNumber),
                  })),
                ]}
                value={season}
                onValueChange={(value) => {
                  setSeason(value);
                  setEpisode(none);
                }}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor={episodeId}>
                {t("log.episodeLabel")}
              </label>
              <Select
                disabled={season === none}
                id={episodeId}
                items={episodeOptions(seasonQuery.data, t)}
                value={episode}
                onValueChange={setEpisode}
              />
            </div>
          </div>
        ) : null}
        {error === null ? null : (
          <p className={styles.error} id={errorId} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={styles.formActions}>
        <Button type="button" onClick={() => onOpenChange(false)}>
          {t("common.cancel")}
        </Button>
        <Button disabled={!canSave} loading={pending} type="submit" variant="filled">
          {entry === null ? t("log.save") : t("common.saveChanges")}
        </Button>
      </div>
    </form>
  );
};

export const LogSheet = ({
  entry,
  formKey,
  mediaType,
  onOpenChange,
  onSaved,
  open,
  seasons,
  tmdbId,
}: LogSheetProps) => {
  const { t } = useI18n();
  const compact = useSyncExternalStore(
    subscribeCompact,
    () => window.matchMedia(compactQuery).matches,
    () => false,
  );
  const title = entry === null ? t("log.titleNew") : t("log.titleEdit");
  const form = (
    <LogForm
      key={formKey}
      compact={compact}
      entry={entry}
      mediaType={mediaType}
      seasons={seasons}
      tmdbId={tmdbId}
      onOpenChange={onOpenChange}
      onSaved={onSaved}
    />
  );

  if (compact) {
    return (
      <Sheet
        action={
          <Button
            aria-label={t("arc.dialog.close")}
            icon={<X aria-hidden="true" />}
            size="sm"
            type="button"
            onClick={() => onOpenChange(false)}
          />
        }
        closeButton={false}
        open={open}
        snapPoints={[0.88]}
        title={title}
        onOpenChange={onOpenChange}
      >
        {form}
      </Sheet>
    );
  }

  return (
    <Modal className={styles.logWindow} open={open} size="lg" onOpenChange={onOpenChange}>
      <Modal.Header>
        <Modal.Title>{title}</Modal.Title>
        <Modal.Close aria-label={t("arc.dialog.close")} />
      </Modal.Header>
      <Modal.Body>{form}</Modal.Body>
    </Modal>
  );
};
