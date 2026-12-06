import "glisse/styles.css";
import { useClerk, useUser } from "@clerk/react-router";
import { Button, Glass } from "glisse";
import { ArrowLeft, ChartNoAxesColumn, Compass, House, ListVideo, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";

import { UserMenu } from "@/components/arc/user-menu/user-menu";
import { BrandMark } from "@/components/brand-mark";
import { LibrarySidebar } from "@/components/library-sidebar/library-sidebar";
import { useTheme } from "@/components/theme-provider";
import { useI18n } from "@/i18n/i18n";
import type { MessageKey } from "@/i18n/messages";

import styles from "./app-shell.module.css";

const destinations = [
  { end: true, icon: House, label: "nav.records", to: "/" },
  { end: false, icon: Compass, label: "nav.discover", to: "/discover" },
  { end: false, icon: ListVideo, label: "nav.lists", to: "/lists" },
  { end: false, icon: ChartNoAxesColumn, label: "nav.stats", to: "/stats" },
  { end: false, icon: Settings, label: "nav.settings", to: "/settings" },
] as const satisfies readonly {
  to: string;
  label: MessageKey;
  icon: typeof House;
  end: boolean;
}[];

/** Next-themes and Clerk both resolve after hydration, so their controls wait for the effect to keep the first render stable. */
function useHydrated() {
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  return hydrated;
}

/** The library sidebar belongs to the screens that browse the library; everything else keeps the wider pane. */
const libraryPaths = (pathname: string) =>
  pathname === "/" || pathname === "/lists" || pathname.startsWith("/lists/");

function DestinationLinks({ className, iconSize = 18 }: { className: string; iconSize?: number }) {
  const { t } = useI18n();

  return (
    <>
      {destinations.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={className}>
          <Icon aria-hidden="true" size={iconSize} strokeWidth={1.75} />
          <span>{t(label)}</span>
        </NavLink>
      ))}
    </>
  );
}

function RailNav() {
  const { t } = useI18n();

  return (
    <>
      <Link aria-label={t("nav.brandHome")} className={styles.brand} to="/">
        <BrandMark className={styles.brandMark} />
      </Link>
      <nav aria-label={t("nav.primary")} className={styles.railNav}>
        <Glass aria-hidden="true" className={styles.railGlass} variant="regular" />
        <ul className={styles.railLinks}>
          {destinations.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink to={to} end={end} className={styles.railLink} aria-label={t(label)}>
                <Icon aria-hidden="true" size={20} strokeWidth={1.75} />
                <span aria-hidden="true" className={styles.tooltip}>
                  {t(label)}
                </span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

function TabBar() {
  const { t } = useI18n();

  return (
    <nav aria-label={t("nav.primary")} className={styles.tabBar}>
      <Glass aria-hidden="true" className={styles.tabGlass} variant="regular" />
      <DestinationLinks className={styles.tabLink} iconSize={20} />
    </nav>
  );
}

/** The title page is the only pushed screen without its own back control; list pages carry an inline link. */
const titlePath = /^\/title\/[^/]+\/[^/]+\/?$/u;

const appHistoryIndex = () =>
  typeof window === "undefined" ? 0 : Number(window.history.state?.idx ?? 0);

function MobileBackButton({ fallback }: { fallback: string | null }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [retracted, setRetracted] = useState(false);

  useEffect(() => {
    if (fallback === null) {
      return;
    }
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y <= 24) {
        setRetracted(false);
      } else if (y > lastY + 2) {
        setRetracted(true);
      } else if (y < lastY - 2) {
        setRetracted(false);
      }
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [fallback]);

  if (fallback === null) {
    return null;
  }

  return (
    <div className={styles.mobileBack} data-retracted={retracted ? "" : undefined}>
      <Button
        aria-label={t("nav.back")}
        icon={<ArrowLeft aria-hidden="true" />}
        size="lg"
        style={{ "--lg-control-size": "44px" } as CSSProperties}
        title={t("nav.back")}
        type="button"
        onClick={() => {
          if (appHistoryIndex() > 0) {
            navigate(-1);
            return;
          }
          // A deep link into the installed app has no entry to return to, so it starts over at Records.
          navigate(fallback, { replace: true });
        }}
      />
    </div>
  );
}

function AccountControls() {
  const hydrated = useHydrated();
  const { isLoaded, user } = useUser();
  const { openSignIn, signOut } = useClerk();
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();
  const navigate = useNavigate();

  if (!(hydrated && isLoaded)) {
    return <span aria-hidden="true" className={styles.accountPlaceholder} />;
  }

  if (!user) {
    return (
      <Button size="sm" type="button" onClick={() => openSignIn()}>
        {t("nav.signIn")}
      </Button>
    );
  }

  const themePreference = theme === "light" || theme === "dark" ? theme : "system";

  return (
    <UserMenu
      align="start"
      labels={{
        account: t("nav.accountMenuLabel"),
        dark: t("menu.dark"),
        light: t("menu.light"),
        signOut: t("menu.signOut"),
        signingOut: t("menu.signingOut"),
        system: t("menu.system"),
        theme: t("menu.theme"),
      }}
      user={{
        avatarSrc: user.imageUrl,
        email: user.primaryEmailAddress?.emailAddress ?? "",
        name:
          user.fullName ||
          user.username ||
          user.primaryEmailAddress?.emailAddress ||
          t("nav.account"),
      }}
      theme={themePreference}
      onThemeChange={setTheme}
      items={[
        {
          icon: <Settings aria-hidden="true" size={16} strokeWidth={1.75} />,
          label: t("menu.settings"),
          onSelect: () => navigate("/settings"),
        },
      ]}
      onSignOut={() => signOut({ redirectUrl: "/" })}
    />
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const backFallback = titlePath.test(pathname) ? "/" : null;

  return (
    <div
      className={styles.shell}
      data-back={backFallback === null ? undefined : "true"}
      data-home={pathname === "/" ? "true" : undefined}
    >
      <a className={styles.skipLink} href="#main-content">
        {t("nav.skip")}
      </a>
      <MobileBackButton fallback={backFallback} key={pathname} />
      <div className={styles.frame}>
        <div className={styles.rail}>
          <RailNav />
          <div className={styles.railFoot}>
            <AccountControls />
          </div>
        </div>
        {libraryPaths(pathname) ? <LibrarySidebar /> : null}
        <main className={styles.main} id="main-content" tabIndex={-1}>
          <div className={styles.container}>{children}</div>
        </main>
      </div>
      <TabBar />
    </div>
  );
}
