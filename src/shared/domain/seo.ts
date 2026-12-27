export type SeoRouteKey =
  | 'landing'
  | 'normal'
  | 'search'
  | 'pyq'
  | 'audio'
  | 'admin-login'
  | 'admin';

export const SITE_ORIGIN = 'https://study-app-ten-alpha.vercel.app';
export const SITE_NAME = 'VidyaSetu';
export const DEFAULT_OG_IMAGE_URL = `${SITE_ORIGIN}/pwa-512x512.png`;
export const DEFAULT_OG_IMAGE_ALT =
  'VidyaSetu — UP Board Class 10 and Class 12 PYQ Papers, Model Papers, Notes & Smart Search';

export interface RouteSeoMeta {
  route: SeoRouteKey;
  path: '/' | '/normal' | '/search' | '/pyq' | '/audio' | '/admin-login' | '/admin';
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
  'UP Board PYQ',
  'UPMSP Model Paper',
  'Class 10 notes',
  'Class 12 notes',
  'UP Board previous year paper',
  'NCERT study material',
  'यूपी बोर्ड मॉडल पेपर',
  'यूपी बोर्ड प्रश्न पत्र',
];

export const ROUTE_SEO_META: Record<SeoRouteKey, RouteSeoMeta> = {
  landing: {
    route: 'landing',
    path: '/',
    title: 'UP Board Class 10 & 12 PYQ, Model Papers & Notes | VidyaSetu',
    description:
      'Free UP Board Class 10 & 12 NCERT notes, previous year papers, model papers, VVI questions & solved PDFs in Hindi and English.',
    keywords: [
      ...SHARED_KEYWORDS,
      'UP Board study material',
      'Class 12 Hindi Question Paper',
      'Class 10 important questions',
      'board exam preparation India',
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
    title: 'Class 10 & 12 Study Hub, Notes PDF & PYQ Bank | VidyaSetu',
    description:
      'Read UP Board Class 10 & 12 NCERT board notes, solved previous year papers, PDFs, video lessons, and mock tests in Hindi & English on VidyaSetu.',
    keywords: [
      ...SHARED_KEYWORDS,
      'Class 10 PDF notes',
      'Class 12 PYQ solved papers',
      'NCERT mock tests',
      'handwritten notes PDF',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/normal`,
    robots: 'index, follow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  search: {
    route: 'search',
    path: '/search',
    title: 'UP Board Smart Search — PYQ, Model Papers & VVI | VidyaSetu',
    description:
      'Search UP Board Class 10 & 12 previous year papers, model papers, VVI questions, chapter-wise notes & solved PDFs in Hindi, English, or Hinglish.',
    keywords: [
      ...SHARED_KEYWORDS,
      'UP Board search',
      'UP Board question paper PDF',
      'UP Board VVI questions 2026',
      'पुराने प्रश्न पत्र',
      'अति महत्वपूर्ण प्रश्न',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/search`,
    robots: 'index, follow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  pyq: {
    route: 'pyq',
    path: '/pyq',
    title: 'UP Board Class 10 & 12 PYQ & Solved Papers PDF | VidyaSetu',
    description:
      'Download UP Board Class 10 and Class 12 previous year question papers, last 5 year papers, repeated questions, and solved PDFs in Hindi & English.',
    keywords: [
      ...SHARED_KEYWORDS,
      'UP Board PYQ 2026',
      'UP Board PYQ 2025',
      'last 5 year paper UP Board',
      'repeated questions UP Board',
      'पिछले वर्षों के प्रश्न',
      'हल सहित प्रश्न पत्र',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/pyq`,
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
    title: 'Audio Learning Mode | VidyaSetu',
    description:
      'Accessible audio lessons and read-aloud study resources on VidyaSetu.',
    keywords: ['VidyaSetu', 'audio learning', 'read aloud notes'].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/audio`,
    robots: 'noindex, nofollow',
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
