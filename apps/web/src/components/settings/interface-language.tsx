"use client";

import { SegmentedControl } from "glisse";
import { Languages } from "lucide-react";

import { useI18n } from "@/i18n/i18n";
import { isLocale } from "@/i18n/locale";

import { SettingsPicker } from "./settings-picker";

import styles from "./settings.module.css";

const options = [
  { label: "English", value: "en" },
  { label: "简体中文", value: "zh-CN" },
];

/** The interface language is a display choice, so it applies at once and is saved for the next visit. */
export const InterfaceLanguage = ({ compact }: { compact: boolean }) => {
  const { locale, setLocale, t } = useI18n();

  return (
    <SettingsPicker
      compact={compact}
      icon={Languages}
      title={t("settings.interfaceTitle")}
      value={options.find((option) => option.value === locale)?.label}
    >
      <p className={styles.description}>{t("settings.interfaceDescription")}</p>
      <div className={styles.controls}>
        <SegmentedControl
          aria-label={t("settings.interfaceControl")}
          items={options}
          value={locale}
          onValueChange={(value) => {
            if (isLocale(value)) {
              setLocale(value);
            }
          }}
        />
      </div>
      <p className={styles.description}>{t("settings.interfaceNote")}</p>
    </SettingsPicker>
  );
};
