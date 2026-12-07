"use client";

import type { TmdbLocale } from "@reelory/api/tmdb/locale";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Select } from "glisse";
import { Globe } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { FormEvent } from "react";

import { Alert } from "@/components/arc/alert/alert";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { useI18n } from "@/i18n/i18n";
import { orpc } from "@/utils/orpc";

import { SettingsPicker } from "./settings-picker";

import styles from "./locale-preferences.module.css";
import groupStyles from "./settings.module.css";

interface Option {
  label: string;
  value: string;
}

/** TMDB serves Chinese per locale, so those three stay distinct; other languages use the base code. */
const languages: Option[] = [
  { label: "简体中文", value: "zh-CN" },
  { label: "繁體中文", value: "zh-TW" },
  { label: "繁體中文（香港）", value: "zh-HK" },
  { label: "English", value: "en" },
  { label: "日本語", value: "ja" },
  { label: "한국어", value: "ko" },
  { label: "Français", value: "fr" },
  { label: "Deutsch", value: "de" },
  { label: "Español", value: "es" },
  { label: "Português", value: "pt" },
  { label: "Italiano", value: "it" },
  { label: "Русский", value: "ru" },
  { label: "हिन्दी", value: "hi" },
  { label: "ไทย", value: "th" },
  { label: "Tiếng Việt", value: "vi" },
  { label: "Bahasa Indonesia", value: "id" },
  { label: "Türkçe", value: "tr" },
  { label: "العربية", value: "ar" },
  { label: "Nederlands", value: "nl" },
  { label: "Polski", value: "pl" },
  { label: "Svenska", value: "sv" },
  { label: "Українська", value: "uk" },
];

const regions = [
  "CN",
  "HK",
  "TW",
  "US",
  "GB",
  "JP",
  "KR",
  "SG",
  "CA",
  "AU",
  "NZ",
  "DE",
  "FR",
  "ES",
  "IT",
  "PT",
  "NL",
  "SE",
  "PL",
  "RU",
  "UA",
  "IN",
  "TH",
  "VN",
  "ID",
  "MY",
  "PH",
  "TR",
  "SA",
  "AE",
  "BR",
  "MX",
  "AR",
];

const languageNamesFor = (locale: string) => new Intl.DisplayNames([locale], { type: "language" });
const regionNamesFor = (locale: string) => new Intl.DisplayNames([locale], { type: "region" });

/** Keep a locale the request brought in selectable even when it is not a listed option. */
const withCurrent = (options: Option[], value: string, fallbackLabel: string): Option[] =>
  options.some((option) => option.value === value)
    ? options
    : [...options, { label: fallbackLabel, value }];

export const LocalePreferences = ({
  compact,
  defaultLocale,
}: {
  compact: boolean;
  defaultLocale: TmdbLocale;
}) => {
  const { locale, t } = useI18n();
  const id = useId();
  const queryClient = useQueryClient();
  const preferences = useQuery(orpc.preferences.get.queryOptions());
  const save = useMutation(orpc.preferences.set.mutationOptions());
  const [changes, setChanges] = useState<Partial<TmdbLocale>>({});
  const [saved, setSaved] = useState(false);
  const languageNames = useMemo(() => languageNamesFor(locale), [locale]);
  const regionNames = useMemo(() => regionNamesFor(locale), [locale]);
  const regionOptions = useMemo(
    () => regions.map((code) => ({ label: regionNames.of(code) ?? code, value: code })),
    [regionNames],
  );

  const current = {
    language: changes.language ?? preferences.data?.language ?? defaultLocale.language,
    region: changes.region ?? preferences.data?.region ?? defaultLocale.region,
  };
  const dirty = Object.keys(changes).length > 0;

  const change = (patch: Partial<TmdbLocale>) => {
    setSaved(false);
    save.reset();
    setChanges((previous) => ({ ...previous, ...patch }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = await save.mutateAsync(changes).catch(() => null);

    if (!result) {
      return;
    }

    queryClient.setQueryData(orpc.preferences.get.queryKey(), result);
    // Stop old-locale reads before refetching active queries in the new locale.
    const tmdbQueries = { queryKey: orpc.tmdb.key() };
    await queryClient.cancelQueries(tmdbQueries);
    await queryClient.invalidateQueries(tmdbQueries);
    setChanges({});
    setSaved(true);
  };

  return (
    <SettingsPicker compact={compact} icon={Globe} title={t("settings.metadataTitle")}>
      <Skeleton label={t("settings.loading")} lines={2} loading={preferences.isPending}>
        {preferences.isError ? (
          <Alert title={t("settings.loadError")} tone="danger">
            <Button onClick={() => preferences.refetch()} type="button">
              {t("common.tryAgain")}
            </Button>
          </Alert>
        ) : (
          <form className={styles.form} onSubmit={submit}>
            <div className={groupStyles.section}>
              <label htmlFor={`${id}-language`}>{t("settings.metadataLabel")}</label>
              <p className={groupStyles.description} id={`${id}-language-help`}>
                {t("settings.metadataDescription")}
              </p>
              <Select
                aria-describedby={`${id}-language-help`}
                id={`${id}-language`}
                items={withCurrent(
                  languages,
                  current.language,
                  languageNames.of(current.language.split("-")[0] ?? "") ?? current.language,
                )}
                onValueChange={(language) => change({ language })}
                value={current.language}
              />
            </div>
            <div className={groupStyles.section}>
              <label htmlFor={`${id}-region`}>{t("settings.regionLabel")}</label>
              <p className={groupStyles.description} id={`${id}-region-help`}>
                {t("settings.regionDescription")}
              </p>
              <Select
                aria-describedby={`${id}-region-help`}
                id={`${id}-region`}
                items={withCurrent(
                  regionOptions,
                  current.region,
                  regionNames.of(current.region) ?? current.region,
                )}
                onValueChange={(region) => change({ region })}
                value={current.region}
              />
            </div>

            {save.isError ? (
              <Alert title={t("settings.saveError")} tone="danger">
                {t("settings.saveHelp")}
              </Alert>
            ) : null}

            <div className={styles.actions}>
              <Button disabled={!dirty} loading={save.isPending} type="submit" variant="filled">
                {saved && !dirty ? t("common.saved") : t("common.saveChanges")}
              </Button>
            </div>
          </form>
        )}
      </Skeleton>
    </SettingsPicker>
  );
};
