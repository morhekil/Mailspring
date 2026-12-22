import MailspringStore from 'mailspring-store';

export const ADAPT_EMAILS_KEY = 'core.appearance.adaptEmailsInDarkThemes';

const ACCENT_SHEET = '[source-path="system-accent:dynamic"]';
const EMAIL_SHEET = '[source-path*="email-frame.less"]';

class EmailFrameStylesStore extends MailspringStore {
  _styles?: string;
  _mutationObserver: MutationObserver;
  _configDisposable?: { dispose: () => void };

  // Theme switches need no listener of their own: they rewrite the stylesheets in
  // <managed-styles>, which the mutation observer already re-reads.
  constructor() {
    super();
    this._configDisposable = AppEnv.config.onDidChange(ADAPT_EMAILS_KEY, this._findStyles);
  }

  styles() {
    if (!this._styles) {
      this._findStyles();
      this._listenToStyles();
    }
    return {
      themeStyles: this._styles,
      renderModeStyles: this._renderModeStyles(),
    };
  }

  _findStyles = () => {
    this._styles = '';

    // Include the system accent CSS variables so that var(--system-accent, ...)
    // resolves correctly inside email iframes (which have their own document).
    const accentSheet = document.querySelector(ACCENT_SHEET);
    if (accentSheet) {
      this._styles += `\n${(accentSheet as HTMLElement).innerText}`;
    }

    for (const sheet of document.querySelectorAll(EMAIL_SHEET)) {
      this._styles += `\n${(sheet as HTMLElement).innerText}`;
    }
    this._styles = this._styles.replace(/.ignore-in-parent-frame/g, '');
    this.trigger();
  };

  /**
   * The only filter layer on email bodies. Third-party themes' email-frame.less may still
   * carry the filters of the legacy dark-theme inversion, so filters are reset first (#2850).
   *
   * In a dark theme, emails with no backgrounds already blend in (see prepareEmailColors),
   * and emails whose own `prefers-color-scheme: dark` rules apply are never given a page.
   * Only white pages of dark text are inverted, which keeps links, the theme's text color,
   * dark-aware emails and emails designed for a dark page intact. Images are inverted
   * twice to restore them.
   */
  _renderModeStyles() {
    let css = '\nbody { filter: none !important; }' + '\nimg { filter: none !important; }';
    if (AppEnv.config.get(ADAPT_EMAILS_KEY) && AppEnv.themes.isActiveThemeDark()) {
      const page = '#inbox-html-wrapper.has-background:not(.has-light-text)';
      css +=
        `\n${page} { filter: invert(100%) hue-rotate(180deg) !important; }` +
        `\n${page} img { filter: invert(100%) hue-rotate(180deg) !important; }`;
    }
    return css;
  }

  _listenToStyles() {
    const target = document.getElementsByTagName('managed-styles')[0];
    // Rewriting the message document for every plugin stylesheet stalls inline replies.
    const affectsEmail = (node: Node) =>
      node instanceof Element && node.matches(`${ACCENT_SHEET}, ${EMAIL_SHEET}`);
    this._mutationObserver = new MutationObserver((changes) => {
      for (const change of changes) {
        if ([change.target, ...change.addedNodes, ...change.removedNodes].some(affectsEmail)) {
          this._findStyles();
          return;
        }
      }
    });
    this._mutationObserver.observe(target, { attributes: true, subtree: true, childList: true });
  }

  _unlistenToStyles() {
    if (this._mutationObserver) {
      this._mutationObserver.disconnect();
    }
    if (this._configDisposable) {
      this._configDisposable.dispose();
      this._configDisposable = undefined;
    }
  }
}

export { EmailFrameStylesStore };
export default new EmailFrameStylesStore();
