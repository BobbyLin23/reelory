import { useClerk, useUser } from "@clerk/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button, SegmentedControl } from "glisse";
import { LogOut, SunMoon, Trash2 } from "lucide-react";
import { useSyncExternalStore, useState } from "react";

import { useTheme } from "@/components/theme-provider";
import { useI18n } from "@/i18n/i18n";
import { orpc } from "@/utils/orpc";

import { SettingsPicker } from "./settings-picker";

import styles from "./settings.module.css";

const subscribe = () => () => {
  // Hydration has no events to unsubscribe from.
};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export const AppPreferences = ({ compact }: { compact: boolean }) => {
  const { t } = useI18n();
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const { theme, setTheme } = useTheme();
  const { signOut } = useClerk();
  const { isSignedIn } = useUser();
  const queries = useQueryClient();
  const [cacheCleared, setCacheCleared] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const themeOptions = [
    { label: t("menu.light"), value: "light" },
    { label: t("menu.dark"), value: "dark" },
    { label: t("menu.system"), value: "system" },
  ];
  const clearCache = () => {
    queries.removeQueries({ queryKey: orpc.tmdb.key() });
    setCacheCleared(true);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutFailed(false);
    try {
      await signOut({ redirectUrl: "/" });
    } catch {
      setSignOutFailed(true);
      setSigningOut(false);
    }
  };

  return (
    <section aria-labelledby="settings-other" className={styles.group}>
      <h2 className={styles.groupHeading} id="settings-other">
        {t("settings.other")}
      </h2>
      <SettingsPicker
        compact={compact}
        icon={SunMoon}
        title={t("settings.appearance")}
        value={hydrated ? themeOptions.find((option) => option.value === theme)?.label : undefined}
      >
        <div className={styles.controls}>
          <SegmentedControl
            aria-label={t("settings.appearance")}
            items={themeOptions}
            onValueChange={setTheme}
            value={hydrated ? (theme ?? null) : null}
          />
        </div>
      </SettingsPicker>
      {compact ? (
        <div className={styles.rowBlock}>
          <button
            aria-describedby="settings-cache-help"
            className={styles.row}
            onClick={clearCache}
            type="button"
          >
            <Trash2 aria-hidden="true" size={21} />
            <span>{t("settings.clearCache")}</span>
          </button>
          <p className={styles.rowNote} id="settings-cache-help">
            {t("settings.cacheDescription")}
          </p>
          {cacheCleared ? (
            <output className={styles.rowNote}>{t("settings.cacheCleared")}</output>
          ) : null}
        </div>
      ) : (
        <section aria-labelledby="settings-cache" className={styles.section}>
          <h3 className={styles.heading} id="settings-cache">
            {t("settings.cache")}
          </h3>
          <p className={styles.description}>{t("settings.cacheDescription")}</p>
          <div className={styles.controls}>
            <Button type="button" onClick={clearCache}>
              {t("settings.clearCache")}
            </Button>
          </div>
          {cacheCleared ? (
            <output className={styles.status}>{t("settings.cacheCleared")}</output>
          ) : null}
        </section>
      )}
      {compact ? (
        <div className={styles.rowBlock}>
          <button
            className={styles.row}
            disabled={!isSignedIn || signingOut}
            onClick={handleSignOut}
            type="button"
          >
            <LogOut aria-hidden="true" size={21} />
            <span>{signingOut ? t("menu.signingOut") : t("menu.signOut")}</span>
          </button>
          {signOutFailed ? (
            <p className={styles.rowNote} role="alert">
              {t("settings.signOutError")}
            </p>
          ) : null}
        </div>
      ) : (
        <section aria-labelledby="settings-account" className={styles.section}>
          <h3 className={styles.heading} id="settings-account">
            {t("nav.account")}
          </h3>
          <div className={styles.controls}>
            <Button
              disabled={!isSignedIn}
              icon={<LogOut aria-hidden="true" />}
              loading={signingOut}
              onClick={handleSignOut}
              type="button"
            >
              {signingOut ? t("menu.signingOut") : t("menu.signOut")}
            </Button>
          </div>
          {signOutFailed ? (
            <p className={styles.status} role="alert">
              {t("settings.signOutError")}
            </p>
          ) : null}
        </section>
      )}
    </section>
  );
};
