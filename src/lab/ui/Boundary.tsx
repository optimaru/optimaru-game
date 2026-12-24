// The last net: a mistake of ours in drawing the page leaves a sentence and a way on, not an empty page.
import { Component } from 'react';
import type { ReactNode } from 'react';
import type { Lang } from '@/i18n';
import { words } from './words';

export default class Boundary extends Component<{ lang: Lang; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError(): { broken: boolean } {
    return { broken: true };
  }

  override render(): ReactNode {
    if (!this.state.broken) return this.props.children;
    const t = words[this.props.lang];
    return (
      <div className="lab-notice" role="alert">
        <div>
          <h2 className="lab-title">{t.brokenTitle}</h2>
          <p>{t.brokenText}</p>
          <button type="button" className="btn" onClick={() => location.reload()}>
            {t.reload}
          </button>
        </div>
      </div>
    );
  }
}
