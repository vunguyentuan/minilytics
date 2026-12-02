import type { ReactNode } from 'react';
import { api, type Site } from '../lib/api';
import { toast } from '../lib/feedback';
import { useFinePointer } from '../lib/hooks';
import { navigate } from '../lib/router';
import { useTheme, type ThemePref } from '../lib/theme';
import { ChevronDown, GridIcon, KeyboardIcon, LogoutIcon, MonitorIcon, MoonIcon, MoreIcon, PlusIcon, SettingsIcon, SunIcon } from './glyphs';
import { Favicon } from './Icons';
import { LogoMark } from './Logo';
import { Dropdown, Link, MenuDivider, MenuItem } from './ui';

export async function logout() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  window.history.replaceState(null, '', '/');
  window.dispatchEvent(new Event('ml:logout'));
  toast('Signed out', 'info');
}

const THEMES: { value: ThemePref; label: string; icon: ReactNode }[] = [
  { value: 'light', label: 'Light', icon: <SunIcon size={15} /> },
  { value: 'dark', label: 'Dark', icon: <MoonIcon size={15} /> },
  { value: 'system', label: 'Auto', icon: <MonitorIcon size={15} /> },
];

/** The top bar on every signed-in page: logo, site switcher, and the account menu. */
export function Header({
  site,
  sites,
  right,
  onShortcuts,
  narrow = false,
}: {
  site?: Site;
  sites?: Site[] | null;
  right?: ReactNode;
  onShortcuts?: () => void;
  /** Match pages whose content is max-w-5xl. */
  narrow?: boolean;
}) {
  const { pref, setTheme } = useTheme();
  const fine = useFinePointer();
  return (
    <header className={`mx-auto flex h-14 items-center ${narrow ? 'max-w-5xl' : 'max-w-[1480px]'} gap-1.5 px-3 sm:h-16 sm:px-6`}>
      <Link to="/" className="-ml-1 rounded-xl p-1 transition hover:bg-stone-100" aria-label="All websites">
        <LogoMark size={28} />
      </Link>
      {site ? (
        <>
          <span className="select-none text-xl font-light text-stone-300" aria-hidden="true">
            /
          </span>
          <SiteSwitcher site={site} sites={sites ?? [site]} />
        </>
      ) : (
        <span className="ml-1 font-semibold tracking-tight">Minilytics</span>
      )}

      <div className="ml-auto flex items-center gap-1">
        {right}
        <Dropdown
          align="right"
          title="Menu"
          width="w-60"
          button={
            <button className="icon-btn" aria-label="Menu">
              <MoreIcon size={20} />
            </button>
          }
        >
          {(close) => (
            <>
              <MenuItem href="/" onClick={close}>
                <GridIcon size={16} /> All websites
              </MenuItem>
              {site && (
                <MenuItem href={`/site/${site.id}/settings`} onClick={close}>
                  <SettingsIcon size={16} /> Site settings
                </MenuItem>
              )}
              {onShortcuts && fine && (
                <MenuItem
                  onClick={() => {
                    close();
                    onShortcuts();
                  }}
                  hint={<kbd className="kbd">?</kbd>}
                >
                  <KeyboardIcon size={16} /> Keyboard shortcuts
                </MenuItem>
              )}
              <MenuDivider />
              <div className="px-3 pb-1 pt-1.5 text-xs font-medium text-stone-400">Theme</div>
              <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                {THEMES.map((t) => (
                  <button
                    key={t.value}
                    role="menuitemradio"
                    aria-checked={pref === t.value}
                    className={`flex flex-col items-center gap-1 rounded-lg py-2 text-xs transition ${
                      pref === t.value ? 'bg-stone-100 font-medium text-ink' : 'text-stone-500 hover:bg-stone-50 hover:text-ink'
                    }`}
                    onClick={() => setTheme(t.value)}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                ))}
              </div>
              <MenuDivider />
              <MenuItem
                onClick={() => {
                  close();
                  logout();
                }}
              >
                <LogoutIcon size={16} /> Sign out
              </MenuItem>
            </>
          )}
        </Dropdown>
      </div>
    </header>
  );
}

function SiteSwitcher({ site, sites }: { site: Site; sites: Site[] }) {
  const onSettings = window.location.pathname.endsWith('/settings');
  return (
    <Dropdown
      title="Websites"
      width="w-72"
      button={
        <button className="flex min-w-0 items-center gap-2 rounded-xl px-2 py-1.5 transition hover:bg-stone-100">
          <Favicon domain={site.domain} size={20} />
          <span className="max-w-[40vw] truncate font-semibold sm:max-w-[260px]">{site.name}</span>
          <ChevronDown size={15} className="shrink-0 text-stone-400" />
        </button>
      }
    >
      {(close) => (
        <>
          {sites.map((s) => (
            <MenuItem
              key={s.id}
              active={s.id === site.id}
              href={`/site/${s.id}${onSettings ? '/settings' : window.location.search}`}
              onClick={close}
            >
              <Favicon domain={s.domain} size={18} />
              <span className="min-w-0">
                <span className="block truncate">{s.name}</span>
                <span className="block truncate text-xs font-normal text-stone-400">{s.domain}</span>
              </span>
            </MenuItem>
          ))}
          <MenuDivider />
          <MenuItem
            onClick={() => {
              close();
              navigate('/?add=1');
            }}
          >
            <PlusIcon size={16} /> Add a website
          </MenuItem>
        </>
      )}
    </Dropdown>
  );
}
