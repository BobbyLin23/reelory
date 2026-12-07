import { localeFromAcceptLanguage } from "@reelory/api/tmdb/locale";
import { useSyncExternalStore } from "react";

import { PageIntro } from "@/components/page-intro";
import { AppPreferences } from "@/components/settings/app-preferences";
import { InterfaceLanguage } from "@/components/settings/interface-language";
import { LocalePreferences } from "@/components/settings/locale-preferences";
import { useI18n } from "@/i18n/i18n";
import { pageTitle } from "@/i18n/meta";

import type { Route } from "./+types/_app.settings";

import styles from "@/components/settings/settings.module.css";

export const meta: Route.MetaFunction = ({ matches }: Route.MetaArgs) => [
  { title: pageTitle(matches, "nav.settings") },
];

export const loader = ({ request }: Route.LoaderArgs) => ({
  locale: localeFromAcceptLanguage(request.headers.get("accept-language")),
});

const compactQuery = "(width < 900px)";
const subscribe = (change: () => void) => {
  const query = window.matchMedia(compactQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

const Settings = ({ loaderData }: Route.ComponentProps) => {
  const { t } = useI18n();
  const compact = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(compactQuery).matches,
    () => false,
  );

  return (
    <>
      <div className={styles.intro}>
        <PageIntro description={t("settings.description")} title={t("nav.settings")} />
      </div>
      <div className={styles.groups}>
        <section aria-labelledby="settings-customization" className={styles.group}>
          <h2 className={styles.groupHeading} id="settings-customization">
            {t("settings.customization")}
          </h2>
          <InterfaceLanguage compact={compact} />
          <LocalePreferences compact={compact} defaultLocale={loaderData.locale} />
        </section>
        <AppPreferences compact={compact} />
      </div>
    </>
  );
};

export default Settings;
