// A link to another site, as src/components/ExternalLink.astro draws it: a new tab, an arrow, and a word about it for
// screen readers.
import type { ReactNode } from 'react';
import type { Lang } from '@/i18n';
import { newWindow } from '@/components/site';

export interface OutLinkProps {
  lang: Lang;
  href: string;
  className?: string;
  title?: string;
  onClick?: () => void;
  children: ReactNode;
}

export default function OutLink({ lang, href, className = 'text-link', title, onClick, children }: OutLinkProps) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener" title={title} onClick={onClick}>
      {children}
      <span aria-hidden="true">{'\u00a0'}↗</span>
      <span className="visually-hidden"> {newWindow[lang]}</span>
    </a>
  );
}
