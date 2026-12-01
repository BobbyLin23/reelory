import type { AppRouterClient } from "@reelory/api/routers/index";
import type { TmdbSeasonDetail, TmdbTvDetail } from "@reelory/api/tmdb/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Cloud, Globe } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";

import { BottomSheet } from "@/components/arc/bottom-sheet/bottom-sheet";
import { Button } from "@/components/arc/button/button";
import { Dialog, DialogContent } from "@/components/arc/dialog/dialog";
import { useToday } from "@/components/arc/lib/use-today";
import { Rating } from "@/components/arc/rating/rating";
import { Select } from "@/components/arc/select/select";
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
import { WatchDateField } from "./watch-date-field";

import styles from "./title-page.module.css";

type WatchLog = Awaited<ReturnType<AppRouterClient["watch"]["list"]>>[number];
type ViewingProvider = NonNullable<WatchLog["viewingProvider"]>;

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

const providers = [
  { label: "Netflix", value: "netflix" },
  { label: "Disney+", value: "disney-plus" },
  { label: "Amazon Prime Video", value: "prime-video" },
  { label: "Apple TV+", value: "apple-tv-plus" },
  { label: "HBO Max", value: "hbo-max" },
  { label: "Bilibili", value: "bilibili" },
  { label: "YouTube", value: "youtube" },
  { icon: Globe, label: "log.viewingProviderWebsite", value: "video-website" },
  { icon: Cloud, label: "log.viewingProviderCloud", value: "cloud-storage" },
] as const satisfies readonly { icon?: typeof Globe; label: string; value: ViewingProvider }[];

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
  entry,
  mediaType,
  onOpenChange,
  onSaved,
  seasons,
  tmdbId,
}: Omit<LogSheetProps, "formKey" | "open">) => {
  const { locale, t } = useI18n();
  const today = useToday();
  const errorId = useId();
  const queryClient = useQueryClient();
  const isTv = mediaType === "tv";
  const [stars, setStars] = useState(() => ratingToStars(entry?.rating ?? null));
  const [review, setReview] = useState(() => entry?.review ?? "");
  const [tags, setTags] = useState<string[]>(() => entry?.tags ?? []);
  const [viewingMethod, setViewingMethod] = useState(() => entry?.viewingMethod ?? null);
  const [viewingProvider, setViewingProvider] = useState(() =>
    entry?.viewingMethod === "streaming" ? entry.viewingProvider : null,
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
  const methodOptions = [
    { label: t("log.viewingMethodNone"), method: null, value: none },
    ...VIEWING_METHODS.filter((method) => method !== "other" || viewingMethod === "other").map(
      (method) => ({
        disabled: method === "other",
        label: viewingMethodLabel(method, locale),
        method,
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
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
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
      <Select
        label={t("log.viewingMethodLabel")}
        options={methodOptions}
        value={viewingMethod ?? none}
        onValueChange={(value) => {
          const method = methodOptions.find((option) => option.value === value)?.method ?? null;
          setViewingMethod(method);
          if (method !== "streaming") {
            setViewingProvider(null);
          }
        }}
      />
      {viewingMethod === "streaming" && (
        <Select
          label={t("log.viewingProviderLabel")}
          options={[
            { label: t("log.viewingMethodNone"), value: none },
            ...providers.map((provider) => {
              if ("icon" in provider) {
                const Icon = provider.icon;
                return { icon: <Icon />, label: t(provider.label), value: provider.value };
              }
              return {
                icon: <img alt="" src={`/viewing-providers/${provider.value}.svg`} />,
                label: provider.label,
                value: provider.value,
              };
            }),
          ]}
          value={viewingProvider ?? none}
          onValueChange={(value) => {
            setViewingProvider(
              providers.find((provider) => provider.value === value)?.value ?? null,
            );
          }}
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
          <Select
            label={t("log.seasonLabel")}
            options={[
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
          <Select
            disabled={season === none}
            label={t("log.episodeLabel")}
            options={episodeOptions(seasonQuery.data, t)}
            value={episode}
            onValueChange={setEpisode}
          />
        </div>
      ) : null}
      {error === null ? null : (
        <p className={styles.error} id={errorId} role="alert">
          {error}
        </p>
      )}
      <div className={styles.formActions}>
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
          {t("common.cancel")}
        </Button>
        <Button disabled={!canSave} loading={pending} type="submit">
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
  const form = (
    <LogForm
      key={formKey}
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
      <BottomSheet
        closeLabel={t("arc.dialog.close")}
        detents={[0.94]}
        open={open}
        title={entry === null ? t("log.titleNew") : t("log.titleEdit")}
        onOpenChange={onOpenChange}
      >
        {form}
      </BottomSheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        closeLabel={t("arc.dialog.close")}
        title={entry === null ? t("log.titleNew") : t("log.titleEdit")}
      >
        {open ? form : null}
      </DialogContent>
    </Dialog>
  );
};
