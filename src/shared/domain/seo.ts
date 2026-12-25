export type SeoRouteKey = 'landing' | 'normal' | 'audio' | 'admin-login' | 'admin';

export const SITE_ORIGIN = 'https://study-app-ten-alpha.vercel.app';
export const SITE_NAME = 'VidyaSetu';
export const DEFAULT_OG_IMAGE_URL = `${SITE_ORIGIN}/pwa-512x512.png`;
export const DEFAULT_OG_IMAGE_ALT =
  'VidyaSetu — Accessible Smart Education Platform for Class 10 and Class 12 students in India';

export interface RouteSeoMeta {
  route: SeoRouteKey;
  path: '/' | '/normal' | '/audio' | '/admin-login' | '/admin';
  title: string;
  description: string;
  keywords: string;
  canonicalUrl: string;
  robots: 'index, follow' | 'noindex, nofollow';
  ogType: 'website';
  ogLocale: string;
  ogImage: string;
  ogImageAlt: string;
  twitterCard: 'summary_large_image';
}

const SHARED_KEYWORDS = [
  'VidyaSetu',
  'Class 10 notes',
  'Class 12 notes',
  'audio learning for students',
  'NCERT study material',
  'accessible education India',
];

export const ROUTE_SEO_META: Record<SeoRouteKey, RouteSeoMeta> = {
  landing: {
    route: 'landing',
    path: '/',
    title: 'VidyaSetu — Class 10 & 12 Smart Notes & Audio Learning',
    description:
      "Study Class 10 & Class 12 NCERT notes, PDFs, 5-year PYQs, mock tests, and voice-first audio lessons on VidyaSetu — India's accessible education platform.",
    keywords: [
      ...SHARED_KEYWORDS,
      'CBSE Class 10 study app',
      'CBSE Class 12 board exam prep',
      'Hindi English notes',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/`,
    robots: 'index, follow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  normal: {
    route: 'normal',
    path: '/normal',
    title: 'Class 10 & 12 Notes, PDFs, PYQs & Mock Tests | VidyaSetu',
    description:
      'Read Class 10 & 12 NCERT board notes, solved 5-year PYQs, video lessons, and mock tests in Hindi & English with VidyaSetu Normal Visual Learning Mode.',
    keywords: [
      ...SHARED_KEYWORDS,
      'Class 10 PDF notes',
      'Class 12 PYQ solved papers',
      'NCERT mock tests',
      'board exam preparation India',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/normal`,
    robots: 'index, follow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  audio: {
    route: 'audio',
    path: '/audio',
    title: 'Audio Learning Mode for Class 10 & 12 | VidyaSetu India',
    description:
      'Hands-free audio lessons, voice navigation, and read-aloud NCERT notes for Class 10 & 12 students and visually impaired learners on VidyaSetu Audio Mode.',
    keywords: [
      ...SHARED_KEYWORDS,
      'voice navigation study app',
      'visually impaired students India',
      'read aloud NCERT notes',
      'hands-free audio lessons',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/audio`,
    robots: 'index, follow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  'admin-login': {
    route: 'admin-login',
    path: '/admin-login',
    title: 'Admin Login | VidyaSetu',
    description: 'Authorized administrator sign-in page for VidyaSetu platform management.',
    keywords: 'VidyaSetu admin login',
    canonicalUrl: `${SITE_ORIGIN}/admin-login`,
    robots: 'noindex, nofollow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  admin: {
    route: 'admin',
    path: '/admin',
    title: 'Admin Panel | VidyaSetu',
    description: 'Internal content and platform management workspace for VidyaSetu.',
    keywords: 'VidyaSetu admin panel',
    canonicalUrl: `${SITE_ORIGIN}/admin`,
    robots: 'noindex, nofollow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
};

export function getRoutePath(route: SeoRouteKey): RouteSeoMeta['path'] {
  return ROUTE_SEO_META[route].path;
}

export function getRouteSeoMeta(route: SeoRouteKey): RouteSeoMeta {
  return ROUTE_SEO_META[route];
}

export function isPlainLeftClick(event: {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}
