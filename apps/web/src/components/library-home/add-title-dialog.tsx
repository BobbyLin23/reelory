import type { TmdbMediaSummary, TmdbTitleSummary } from "@reelory/api/tmdb/schemas";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/arc/dialog/dialog";
import { SearchField } from "@/components/arc/search-field/search-field";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { useI18n } from "@/i18n/i18n";
import { originalTitleOf, tmdbImageUrl, yearFromDate } from "@/utils/media";
import { orpc } from "@/utils/orpc";
import { useTmdbSearchInput } from "@/utils/use-tmdb-search-input";

import styles from "./library-home.module.css";

const ACTOR_LIMIT = 3;
const normalizeQuery = (query: string) => query.trim().replaceAll(/\s+/gu, " ");

const titleMatches = (results: TmdbMediaSummary[]) => {
  const matches = new Map<string, { title: TmdbTitleSummary; actor?: string }>();
  const actors = results
    .filter((result) => result.mediaType === "person")
    .filter((person) => person.knownForDepartment === "Acting" && person.knownFor?.length);

  for (const title of results) {
    if (title.mediaType !== "person") {
      matches.set(`${title.mediaType}:${title.id}`, { title });
    }
  }
  for (const actor of actors.slice(0, ACTOR_LIMIT)) {
    for (const title of actor.knownFor ?? []) {
      const key = `${title.mediaType}:${title.id}`;
      if (!matches.has(key)) {
        matches.set(key, { actor: actor.name, title });
      }
    }
  }
  return [...matches];
};

export const AddTitleDialog = () => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { fieldProps, onSubmit, query, reset } = useTmdbSearchInput(normalizeQuery);
  const field = useRef<HTMLInputElement>(null);

  const search = useQuery({
    ...orpc.tmdb.search.queryOptions({
      enabled: open && query !== "",
      input: { query },
    }),
    retry: false,
  });

  let body: ReactNode;
  let status = "";
  if (query === "") {
    body = null;
  } else if (search.isPending) {
    status = t("add.searching");
    body = <Skeleton aria-hidden="true" label={t("add.searching")} lines={3} />;
  } else if (search.isError) {
    body = (
      <Alert title={t("add.errorTitle")} tone="danger">
        <p>{t("add.errorHelp")}</p>
        <Button type="button" variant="secondary" onClick={() => search.refetch()}>
          {t("add.retry")}
        </Button>
      </Alert>
    );
  } else {
    const matches = titleMatches(search.data.results);
    status = t("count.titlesFound", { count: matches.length });
    body =
      matches.length === 0 ? (
        <p className={styles.searchMeta}>{t("add.noResults")}</p>
      ) : (
        <ul aria-label={t("add.resultsLabel")} className={styles.searchResults}>
          {matches.map(([key, { title, actor }]) => {
            const movie = title.mediaType === "movie";
            const year = yearFromDate(movie ? title.releaseDate : title.firstAirDate);
            const poster = tmdbImageUrl(title.posterPath, "w185");
            const name = movie ? title.title : title.name;
            const original = originalTitleOf(
              name,
              movie ? title.originalTitle : title.originalName,
            );

            return (
              <li key={key}>
                <Link className={styles.searchResult} to={`/title/${title.mediaType}/${title.id}`}>
                  <span aria-hidden="true" className={styles.searchPoster}>
                    {poster ? <img alt="" loading="lazy" src={poster} /> : null}
                  </span>
                  <span className={styles.searchCopy}>
                    <span className={styles.cardTitle}>{name}</span>
                    {original === null ? null : (
                      <span className={styles.originalTitle}>
                        <span className={styles.srOnly}>{t("media.originalTitle")}: </span>
                        {original}
                      </span>
                    )}
                    <span className={styles.searchMeta}>
                      {[
                        movie ? t("common.film") : t("common.series"),
                        year,
                        actor && t("add.knownFor", { name: actor }),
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
      );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          aria-label={t("add.button")}
          className={styles.actionTrigger}
          size="lg"
          type="button"
        >
          <Plus aria-hidden="true" />
          <span className={styles.actionLabel}>{t("add.button")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        closeLabel={t("arc.dialog.close")}
        description={t("add.description")}
        title={t("add.title")}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          field.current?.focus();
        }}
      >
        <div className={styles.titleSearch}>
          <form onSubmit={onSubmit}>
            <SearchField
              {...fieldProps}
              ref={field}
              autoComplete="off"
              clearLabel={t("arc.search.clear")}
              label={t("add.fieldLabel")}
              maxLength={200}
              placeholder={t("add.placeholder")}
            />
          </form>
          <output className={styles.srOnly}>{status}</output>
          {body}
        </div>
      </DialogContent>
    </Dialog>
  );
};
