import { useEffect, useState, type ReactElement } from 'react';
import { ContentLink } from '../links/content-link.js';
import { ConfigProvider, useActiveTheme } from '../config/config-store.js';
import { useNoDropNavigation } from '../common/no-drop-navigation.js';
import { NotificationProvider } from '../common/notification.js';
import { LinkPromptHost } from '../link-prompt/link-prompt-host.js';
import { OpenExternalFailedNotice } from '../common/open-external-failed-notice.js';
import { useHelpKey } from '../help/use-help-key.js';
import { ThemeProvider } from '../theme/theme-provider.js';
import { TitleBar } from '../title-bar/title-bar.js';
import './about.css';

/**
 * The "About throng" surface (020, FR-003 / FR-003a). Reached from the cog menu
 * ("About throng"), rendered in the shared app-modal About window
 * (`index.html?about=1`). It presents the running copy's identity:
 *
 *  - the product **version** and internal **build id** as SELECTABLE text, so a user
 *    can copy them straight into a bug report (FR-003);
 *  - a **copyright notice** and a **licence link** (FR-003a);
 *  - the **full AGPL-3.0 licence text** in a read-only, scrollable region (FR-003a);
 *  - the **third-party packages** shipped, each with its version and a live licence link.
 *
 * The version, author, build id, licence text and third-party list all come from the
 * main process over the preload bridge (`window.throng.about.get`) — the version is the
 * root package.json version (the single source, FR-001), NOT `app.getVersion()` (which
 * reports Electron's own version when running unpackaged); nothing is hardcoded here.
 *
 * Control discipline (constitution, T020a): the only *action* control that would need
 * a themeable icon is the window chrome, which the shared TitleBar already draws from
 * theme tokens. The licence link and the Close button are dialog-decision/navigation
 * controls that keep text labels under the stated exception — their colours derive
 * from theme tokens (see about.css), and neither is a hardcoded-colour action icon.
 */
interface ThirdPartyLicence {
  name: string;
  version: string;
  license: string;
  licenseUrl: string;
  projectUrl: string;
}

// US4 (#139) — the STATIC identity paints immediately; the third-party list loads separately.
interface AboutInfo {
  version: string;
  author: string;
  repoUrl: string;
  buildId: string;
  licenseText: string;
}

const AGPL_URL = 'https://www.gnu.org/licenses/agpl-3.0.html';

/**
 * What About shows, with its Close button: the same content in the window of its own and in the main window's modal
 * (082 FR-170), so the two cannot drift apart.
 */
export function AboutContent({ onClose }: { onClose: () => void }): ReactElement {
  const [info, setInfo] = useState<AboutInfo>({
    version: '',
    author: '',
    repoUrl: '',
    buildId: '',
    licenseText: '',
  });
  // US4 (#139) — the third-party list loads asynchronously, after the static content has painted;
  // `loading` shows an affordance until it resolves. Closing the dialog before it resolves drops
  // the result via the `active` guard (FR-016), so no orphaned work updates a torn-down view.
  const [thirdParty, setThirdParty] = useState<ThirdPartyLicence[]>([]);
  const [thirdPartyLoading, setThirdPartyLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void window.throng?.about?.get?.().then((received) => {
      if (active && received) setInfo(received);
    });
    void window.throng?.about?.getThirdParty?.().then((list) => {
      if (!active) return;
      if (list) setThirdParty(list);
      setThirdPartyLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // The throng licence link points at the LICENSE in throng's own repo (falling back to the
  // canonical AGPL text if the repo URL is somehow absent). The repo base is shown separately.
  const throngLicenceUrl = info.repoUrl ? `${info.repoUrl}/blob/HEAD/LICENSE` : AGPL_URL;
  const repoDisplay = info.repoUrl.replace(/^https?:\/\//, '');

  return (
    <>
        <div className="about-body">
          <h1 className="about-product">throng</h1>

          <dl className="about-meta">
            <dt>Version</dt>
            <dd className="about-selectable" data-testid="about-version">
              {info.version}
            </dd>
            <dt>Build</dt>
            <dd className="about-selectable" data-testid="about-build-id">
              {info.buildId}
            </dd>
          </dl>

          <p className="about-copyright" data-testid="about-copyright">
            © {new Date().getFullYear()} {info.author || 'Christopher Sebok'}. Licensed under{' '}
            <ContentLink href={throngLicenceUrl} className="about-licence-link" testId="about-licence-link">
              GNU AGPL-3.0-only
            </ContentLink>
            .
          </p>

          {info.repoUrl ? (
            <p className="about-repo">
              <ContentLink href={info.repoUrl} className="about-licence-link" testId="about-repo-link">
                {repoDisplay}
              </ContentLink>
            </p>
          ) : null}

          <label className="section-heading about-section-label" htmlFor="about-licence-text">
            Licence
          </label>
          <textarea
            id="about-licence-text"
            className="about-licence-text"
            data-testid="about-licence-text"
            readOnly
            wrap="off"
            aria-label="Full licence text"
            value={info.licenseText}
          />

          {/* Third-party packages (FR-003a). Not a <textarea> — a plain text box cannot carry the
              live licence links the requirement asks for — but a read-only, scrollable box styled
              to match the licence box, each row a package with a live link to its licence. */}
          <span className="section-heading about-section-label">
            Third-party packages{thirdPartyLoading ? '' : ` (${thirdParty.length})`}
          </span>
          <div
            className="about-thirdparty"
            data-testid="about-thirdparty"
            role="list"
            aria-label="Third-party packages and licences"
          >
            {thirdPartyLoading ? (
              <div className="about-thirdparty__loading" data-testid="about-thirdparty-loading">
                Loading third-party packages…
              </div>
            ) : (
              thirdParty.map((p) => (
              <div className="about-thirdparty__row" role="listitem" key={`${p.name}@${p.version}`}>
                {p.projectUrl ? (
                  <ContentLink className="about-thirdparty__name" href={p.projectUrl}>
                    {p.name}
                  </ContentLink>
                ) : (
                  <span className="about-thirdparty__name">{p.name}</span>
                )}
                <span className="about-thirdparty__version">{p.version}</span>
                <span className="about-thirdparty__licence-cell">
                  {p.licenseUrl ? (
                    <ContentLink className="about-thirdparty__licence" href={p.licenseUrl}>
                      {p.license}
                    </ContentLink>
                  ) : (
                    <span className="about-thirdparty__licence">{p.license}</span>
                  )}
                </span>
              </div>
              ))
            )}
          </div>

          <div className="about-actions">
            <button
              type="button"
              className="about-close"
              data-testid="about-close"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        </div>
    </>
  );
}

/**
 * 083 re-plan row 26 — Esc closes the About window, as it closes Preferences in its own window: heard on the window,
 * since nothing need hold focus there, and left alone when something inside already took it (a dialog, a menu).
 */
export function closeAboutOnEscape(e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target'>, close: () => void): void {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]')) return;
  close();
}

const closeAboutWindow = (): void => window.throng?.window?.close?.();

function AboutShell(): ReactElement {
  useHelpKey(); // 080 FR-010 — F1 opens the guide (this window mounts no window dispatcher)
  const theme = useActiveTheme();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => closeAboutOnEscape(e, closeAboutWindow);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <ThemeProvider theme={theme}>
      <div className="about-root" data-testid="about-window">
        <TitleBar identity="About — throng" showCog={false} closeOnly />
        <AboutContent onClose={closeAboutWindow} />
      </div>
    </ThemeProvider>
  );
}

export function AboutApp(): ReactElement {
  // The About window is a SEPARATE renderer realm with its own root; without this a
  // file dropped anywhere on it makes the engine navigate to that file, replacing the
  // dialog (mirrors the preferences window's guard, 018 / FR-061a). It has no drop
  // target of its own, so every drop here would otherwise land on nothing and navigate.
  useNoDropNavigation();
  return (
    <ConfigProvider>
      <NotificationProvider>
        {/* 080 FR-011 — a licence link or Help the OS could not open in the browser. */}
        <OpenExternalFailedNotice />
        <LinkPromptHost />
        <AboutShell />
      </NotificationProvider>
    </ConfigProvider>
  );
}
