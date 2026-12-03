// The only file most projects need to edit. Name the project, its navigation and the links in the
// footer. Everything else in the template reads from here, so a new project is this file plus pages.
import type { NavEntry, NavLink } from '@/lib/nav';

// `datum-ui new` fills the {{placeholders}}. Until then the template runs as the kit's own gallery
// under these fallbacks, so it can be opened and judged as it is.
const ph = (v: string, fallback: string) => (v.startsWith('{{') && v.endsWith('}}') ? fallback : v);

// Declared with their types (rather than inline) so the sidebar and the palette always see the wide
// NavEntry shape, even in a project whose nav has no sub-items.
const NAV: NavEntry[] = [
  { href: '/', label: 'Home', icon: 'home' },
  { href: '/log', label: 'Activity', icon: 'list' },
  { href: '/account', label: 'Account', icon: 'user' },
];
// Presenter tools: the talk's fallbacks and the QR codes. They live in a small menu in the sidebar's
// footer rather than the product's navigation, because they are not part of the product.
export const PRESENTER: NavLink[] = [
  { href: '/cards', label: 'Gift card codes' },
  { href: '/replay', label: 'Recordings' },
  { href: '/setup', label: 'Phone and room links' },
];
const LINKS: NavLink[] = [];

export const site = {
  name: ph('Tragentic', 'Datum UI kit'),
  // One sentence: what this is and who it is for. Used as the meta description and on the home page.
  description: ph('An AI agent acting as treasurer for a student society, with spending rules it cannot change.', 'How we build interfaces at Datum Labs: shadcn/ui components on the Datum tokens, one shell, one set of rules, and the checks that keep them true.'),
  // The line under the wordmark in the sidebar, and the browser tab suffix.
  owner: 'Tragentic',
  // Left nav. `icon` is a name from lib/nav.ts ICONS; `children` render as a collapsible list.
  nav: NAV,
  // Shown in the footer and the command palette's "Datum" group.
  links: LINKS,
  // One line in the footer: what a reader should know about this app. Keep it honest.
  footnote: 'A local demo. Money is test money unless the console says it is real.',
};
export type Site = typeof site;
