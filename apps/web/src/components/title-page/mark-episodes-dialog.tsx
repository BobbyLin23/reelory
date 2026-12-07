import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/arc/button/button";
import { Checkbox } from "@/components/arc/checkbox/checkbox";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/arc/dialog/dialog";
import { useToday } from "@/components/arc/lib/use-today";
import { Select } from "@/components/arc/select/select";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { useI18n } from "@/i18n/i18n";
import { formatWatchProgress, fromIsoDate, toIsoDate } from "@/utils/media";
import { client, orpc } from "@/utils/orpc";

import type { SeriesProgressProps } from "./title-sections";
import { WatchDateField } from "./watch-date-field";

import styles from "./title-page.module.css";

interface MarkEpisodesProps extends SeriesProgressProps {
  disabled: boolean;
  isWatching: boolean;
  tmdbId: number;
  onTrack: () => Promise<boolean>;
}

const MarkEpisodesForm = ({
  onSaved,
  onTrack,
  progress,
  tmdbId,
}: Pick<MarkEpisodesProps, "onTrack" | "progress" | "tmdbId"> & { onSaved: () => void }) => {
  const { t } = useI18n();
  const today = useToday();
  const queryClient = useQueryClient();
  const [seasonNumber, setSeasonNumber] = useState(
    () =>
      (progress.find((season) => season.watched.size < season.episodeCount) ?? progress[0])
        .seasonNumber,
  );
  const [selected, setSelected] = useState(new Set<number>());
  const [watchedOn, setWatchedOn] = useState<string | null>();
  const todayDate = today ? toIsoDate(today) : null;
  const resolvedDate = watchedOn === undefined ? todayDate : watchedOn;
  const season = progress.find((item) => item.seasonNumber === seasonNumber) ?? progress[0];
  const episodes = Array.from({ length: season.episodeCount }, (_, index) => index + 1);
  const unwatched = episodes.filter((episode) => !season.watched.has(episode));
  const selectedCount = unwatched.filter((episode) => selected.has(episode)).length;
  const allSelected = unwatched.length > 0 && selectedCount === unwatched.length;
  const mark = useMutation({
    mutationFn: async () => {
      const episodesToMark = [...selected];
      // The existing bulk endpoint accepts at most 500 episode positions per call.
      const batchSize = 500;
      for (let index = 0; index < episodesToMark.length; index += batchSize) {
        // D1 writes are kept sequential so retrying a partial save is safe.
        // oxlint-disable-next-line no-await-in-loop
        await client.watch.markThrough({
          episodes: episodesToMark
            .slice(index, index + batchSize)
            .map((episode) => ({ episode, season: seasonNumber })),
          mediaType: "tv",
          tmdbId,
          watchedOn: resolvedDate,
        });
      }
      if (!(await onTrack())) {
        throw new Error("Could not update series status");
      }
    },
    onSettled: async (_data, error) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.library.overview.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.stats.monthly.key() }),
        queryClient.invalidateQueries({
          queryKey: orpc.watch.list.key({ input: { mediaType: "tv", tmdbId } }),
        }),
      ]);
      if (error === null) {
        onSaved();
      }
    },
  });

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!mark.isPending && selected.size > 0) {
          mark.mutate();
        }
      }}
    >
      <Select
        disabled={mark.isPending}
        label={t("log.seasonLabel")}
        options={progress.map((item) => ({
          label: item.name,
          value: String(item.seasonNumber),
        }))}
        value={String(seasonNumber)}
        onValueChange={(value) => {
          setSeasonNumber(Number(value));
          setSelected(new Set());
          mark.reset();
        }}
      />
      <fieldset className={styles.episodeChoices} disabled={mark.isPending}>
        <legend className="sr-only">{t("series.episodeChoices")}</legend>
        <div className={styles.seasonChoice}>
          <Checkbox
            checked={allSelected || (selectedCount > 0 ? "indeterminate" : false)}
            description={unwatched.length === 0 ? t("series.seasonComplete") : undefined}
            disabled={unwatched.length === 0 || mark.isPending}
            label={t("series.selectSeason")}
            onCheckedChange={(checked) => setSelected(new Set(checked ? unwatched : []))}
          />
        </div>
        <div className={styles.episodeList}>
          {episodes.map((episode) => {
            const watched = season.watched.has(episode);
            return (
              <Checkbox
                checked={watched || selected.has(episode)}
                description={watched ? t("series.alreadyWatched") : undefined}
                disabled={watched || mark.isPending}
                key={episode}
                label={t("series.episodeLabel", { number: episode })}
                onCheckedChange={(checked) => {
                  setSelected((previous) => {
                    const next = new Set(previous);
                    if (checked) {
                      next.add(episode);
                    } else {
                      next.delete(episode);
                    }
                    return next;
                  });
                }}
              />
            );
          })}
        </div>
      </fieldset>
      <WatchDateField
        label={t("log.dateLabel")}
        placeholder={t("log.datePlaceholder")}
        value={resolvedDate === null ? undefined : fromIsoDate(resolvedDate)}
        onChange={(date) => setWatchedOn(date === undefined ? null : toIsoDate(date))}
      />
      {mark.isError ? (
        <p className={styles.error} role="alert">
          {t("series.saveEpisodesError")}
        </p>
      ) : null}
      <div className={styles.formActions}>
        <DialogClose asChild>
          <Button type="button" variant="secondary">
            {t("common.cancel")}
          </Button>
        </DialogClose>
        <Button disabled={selected.size === 0} loading={mark.isPending} type="submit">
          {t("series.markWatched")}
        </Button>
      </div>
    </form>
  );
};

export const MarkEpisodesDialog = ({
  disabled,
  isWatching,
  onRetry,
  onTrack,
  progress,
  tmdbId,
  watchesError,
  watchesPending,
}: MarkEpisodesProps) => {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const progressLabel = formatWatchProgress(progress, locale);

  let body = <p className={styles.note}>{t("series.noEpisodes")}</p>;
  if (watchesPending) {
    body = <Skeleton label={t("series.loading")} lines={4} />;
  } else if (watchesError) {
    body = (
      <div className={styles.dialogBody}>
        <p className={styles.error} role="alert">
          {t("series.loadError")}
        </p>
        <Button type="button" variant="secondary" onClick={onRetry}>
          {t("common.tryAgain")}
        </Button>
      </div>
    );
  } else if (progress.length > 0) {
    body = (
      <MarkEpisodesForm
        progress={progress}
        tmdbId={tmdbId}
        onSaved={() => setOpen(false)}
        onTrack={onTrack}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button disabled={disabled && !open} size="lg" type="button">
          {progressLabel ?? (isWatching ? t("title.currentlyWatching") : t("title.watching"))}
        </Button>
      </DialogTrigger>
      <DialogContent
        closeLabel={t("arc.dialog.close")}
        description={t("series.markDescription")}
        title={t("series.markTitle")}
      >
        {body}
      </DialogContent>
    </Dialog>
  );
};
