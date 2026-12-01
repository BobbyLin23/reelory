import type { TmdbCredits, TmdbTvDetail } from "@reelory/api/tmdb/schemas";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ListVideo } from "lucide-react";
import { Link } from "react-router";

import { Alert } from "@/components/arc/alert/alert";
import { Avatar } from "@/components/arc/avatar/avatar";
import { Badge } from "@/components/arc/badge/badge";
import { Button } from "@/components/arc/button/button";
import { ConfirmMorph } from "@/components/arc/confirm-morph/confirm-morph";
import { Progress } from "@/components/arc/progress/progress";
import { Rating } from "@/components/arc/rating/rating";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { useI18n } from "@/i18n/i18n";
import type { MessageKey } from "@/i18n/messages";
import type { MediaType, seasonProgress, ViewingMethod } from "@/utils/media";
import {
  formatWatchDate,
  ratingToStars,
  tmdbImageUrl,
  viewingMethodLabel,
  yearFromDate,
} from "@/utils/media";
import { orpc } from "@/utils/orpc";

import styles from "./title-page.module.css";

const CAST_LIMIT = 12;
const CREW_ROLES: readonly [string, MessageKey][] = [
  ["Director", "title.directedBy"],
  ["Producer", "title.producedBy"],
  ["Executive Producer", "title.executiveProduction"],
];

export interface WatchLog {
  episode: number | null;
  id: string;
  rating: number | null;
  review: string | null;
  season: number | null;
  tags: string[];
  viewingMethod: ViewingMethod | null;
  watchedOn: string | null;
}

export const ListsSection = ({ mediaType, tmdbId }: { mediaType: MediaType; tmdbId: number }) => {
  const { t } = useI18n();
  const { data } = useQuery(orpc.lists.forTitle.queryOptions({ input: { mediaType, tmdbId } }));
  const memberships = data?.filter((list) => list.hasTitle);

  if (!memberships?.length) {
    return null;
  }

  return (
    <section aria-labelledby="lists-heading" className={styles.section}>
      <h2 className={styles.heading} id="lists-heading">
        {t("lists.title")}
      </h2>
      <ul className={styles.memberships} role="list">
        {memberships.map(({ id, name }) => (
          <li key={id}>
            <Link className={styles.membershipLink} to={`/lists/${id}`}>
              <ListVideo aria-hidden="true" size={20} strokeWidth={1.75} />
              <span>{name}</span>
              <ChevronRight aria-hidden="true" size={16} strokeWidth={1.75} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};

export const CrewSection = ({
  creators,
  credits,
  isTv,
}: {
  creators: TmdbTvDetail["createdBy"];
  credits: TmdbCredits | undefined;
  isTv: boolean;
}) => {
  const { t } = useI18n();
  const roles = CREW_ROLES.map(([job, key]) => ({
    label: t(key),
    names: (credits?.crew ?? []).filter((person) => person.job === job).map(({ name }) => name),
  }));
  const createdBy = {
    label: t("title.createdBy"),
    names: creators.map(({ name }) => name),
  };
  const rows = [createdBy, ...roles]
    .map(({ label, names }) => ({
      label,
      names: [...new Set(names.map((name) => name.trim()).filter(Boolean))],
    }))
    .filter(({ names }) => names.length > 0);
  if (rows.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="crew-heading" className={styles.section}>
      <h2 className={styles.heading} id="crew-heading">
        {t("title.crew")}
      </h2>
      {isTv && roles.some(({ names }) => names.length > 0) ? (
        <p className={styles.note}>{t("title.crewNote")}</p>
      ) : null}
      <dl className={styles.crew}>
        {rows.map(({ label, names }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{names.join(", ")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

export const CastSection = ({
  credits,
  isPending,
}: {
  credits: TmdbCredits | undefined;
  isPending: boolean;
}) => {
  const { t } = useI18n();
  const cast = [...(credits?.cast ?? [])]
    .toSorted((left, right) => left.order - right.order)
    .slice(0, CAST_LIMIT);
  if (!isPending && cast.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="cast-heading" className={styles.section}>
      <h2 className={styles.heading} id="cast-heading">
        {t("title.cast")}
      </h2>
      <Skeleton label={t("title.loadingCast")} lines={2} loading={isPending}>
        {cast.length > 0 ? (
          <div aria-labelledby="cast-heading" className={styles.cast} role="region" tabIndex={0}>
            <ul className={styles.castList}>
              {cast.map((person) => (
                <li className={styles.person} key={person.id}>
                  <Avatar
                    name={person.name}
                    size="lg"
                    src={tmdbImageUrl(person.profilePath, "w185") ?? undefined}
                  />
                  <p className={styles.personName}>{person.name}</p>
                  {person.character === "" ? null : (
                    <p className={styles.character}>{person.character}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Skeleton>
    </section>
  );
};

export interface SeriesProgressProps {
  progress: ReturnType<typeof seasonProgress<TmdbTvDetail["seasons"][number]>>;
  watchesError: boolean;
  watchesPending: boolean;
  onRetry: () => Promise<unknown>;
}

export const SeasonsSection = ({
  onRetry,
  progress,
  seasons,
  watchesError,
  watchesPending,
}: SeriesProgressProps & { seasons: TmdbTvDetail["seasons"] }) => {
  const { t } = useI18n();

  if (seasons.length === 0) {
    return null;
  }
  const watchedBySeason = new Map(progress.map(({ id, watched }) => [id, watched.size]));
  return (
    <section aria-labelledby="seasons-heading" className={styles.section}>
      <h2 className={styles.heading} id="seasons-heading">
        {t("title.seasons")}
      </h2>
      {progress.length > 0 && watchesError ? (
        <Alert title={t("series.loadError")} tone="danger">
          <Button type="button" variant="secondary" onClick={onRetry}>
            {t("common.tryAgain")}
          </Button>
        </Alert>
      ) : null}
      {progress.length > 0 && watchesPending ? (
        <Skeleton label={t("series.loading")} lines={2} />
      ) : null}
      <div className={styles.seasons}>
        {seasons.map((season) => {
          const year = yearFromDate(season.airDate);
          const watched =
            watchesPending || watchesError ? undefined : watchedBySeason.get(season.id);
          return (
            <article className={styles.season} key={season.id}>
              {watched === undefined ? (
                <p className={styles.seasonName}>{season.name}</p>
              ) : (
                <Progress label={season.name} max={season.episodeCount} showValue value={watched} />
              )}
              <p className={styles.seasonMeta}>
                {watched === undefined
                  ? t("count.episodes", { count: season.episodeCount })
                  : t("series.count", { total: season.episodeCount, watched })}
                {year === null ? "" : ` · ${year}`}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
};

export const WatchesSection = ({
  isPending,
  onDelete,
  onEdit,
  watches,
}: {
  isPending: boolean;
  onDelete: (id: string) => Promise<unknown>;
  onEdit: (id: string) => void;
  watches: WatchLog[];
}) => {
  const { locale, t } = useI18n();

  return (
    <section aria-labelledby="watches-heading" className={styles.section}>
      <h2 className={styles.heading} id="watches-heading">
        {t("title.yourWatches")}
      </h2>
      <Skeleton label={t("title.loadingWatches")} lines={3} loading={isPending}>
        {watches.length === 0 ? (
          <p className={styles.overview}>{t("title.noWatches")}</p>
        ) : (
          <ul className={styles.logs}>
            {watches.map((watch) => {
              const episode =
                watch.season === null || watch.episode === null
                  ? null
                  : t("title.seasonEpisode", {
                      episode: watch.episode,
                      season: watch.season,
                    });
              const method =
                watch.viewingMethod === null
                  ? null
                  : viewingMethodLabel(watch.viewingMethod, locale);
              const details = [episode, method].filter((detail) => detail !== null);
              return (
                <li className={styles.log} key={watch.id}>
                  <div className={styles.logHeader}>
                    <div className={styles.logMeta}>
                      <p className={styles.logDate}>
                        {formatWatchDate(watch.watchedOn, locale) ?? t("common.unknownDate")}
                      </p>
                      {details.length === 0 ? null : (
                        <p className={styles.logEpisode}>{details.join(" · ")}</p>
                      )}
                      {watch.rating === null ? null : (
                        <Rating
                          allowHalf
                          formatSpokenValue={(value, max) => t("arc.rating.spoken", { max, value })}
                          formatValue={(value, max) => t("arc.rating.value", { max, value })}
                          label={t("title.yourRating")}
                          max={5}
                          readOnly
                          showValue
                          value={ratingToStars(watch.rating)}
                        />
                      )}
                    </div>
                    <div className={styles.logActions}>
                      <Button type="button" variant="secondary" onClick={() => onEdit(watch.id)}>
                        {t("title.editWatch")}
                      </Button>
                      <ConfirmMorph
                        cancelLabel={t("common.cancel")}
                        confirmLabel={t("common.delete")}
                        doneLabel={t("common.deleted")}
                        errorLabel={t("common.errorLabel")}
                        label={t("common.delete")}
                        pendingLabel={t("common.deleting")}
                        prompt={t("title.deleteWatchPrompt")}
                        retryLabel={t("common.tryAgain")}
                        onConfirm={() => onDelete(watch.id)}
                      />
                    </div>
                  </div>
                  {watch.review === null || watch.review === "" ? null : (
                    <p className={styles.review}>{watch.review}</p>
                  )}
                  {watch.tags.length === 0 ? null : (
                    <ul aria-label={t("log.tagsLabel")} className={styles.tags}>
                      {watch.tags.map((tag) => (
                        <li key={tag}>
                          <Badge pill size="sm">
                            {tag}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Skeleton>
    </section>
  );
};
