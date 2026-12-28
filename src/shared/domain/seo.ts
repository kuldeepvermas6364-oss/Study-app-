export type SeoRouteKey =
  | 'landing'
  | 'normal'
  | 'search'
  | 'pyq'
  | 'about'
  | 'contact'
  | 'privacy-policy'
  | 'disclaimer'
  | 'audio'
  | 'admin-login'
  | 'admin';

export const SITE_ORIGIN = 'https://study-app-ten-alpha.vercel.app';
export const SITE_NAME = 'VidyaSetu';
export const DEFAULT_OG_IMAGE_URL = `${SITE_ORIGIN}/pwa-512x512.png`;
export const DEFAULT_OG_IMAGE_ALT =
  'VidyaSetu — UP Board, CBSE, BSEB & MPBSE Class 10 and 12 PYQ Papers, Model Papers & Notes';

export type SeoRoutePath =
  | '/'
  | '/normal'
  | '/search'
  | '/pyq'
  | '/about'
  | '/contact'
  | '/privacy-policy'
  | '/disclaimer'
  | '/audio'
  | '/admin-portal'
  | '/admin';

export interface RouteSeoMeta {
  route: SeoRouteKey;
  path: SeoRoutePath;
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
  'CBSE Class 10 12 PYQ',
  'BSEB Model Paper',
  'MPBSE Question Paper',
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
    title: 'UP Board & CBSE Class 10, 12 PYQ, Model Papers | VidyaSetu',
    description:
      'Free UP Board, CBSE, BSEB & MPBSE Class 10 & 12 NCERT notes, previous year papers, model papers, and solved PDFs in Hindi & English.',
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
      'Read UP Board & CBSE Class 10 & 12 NCERT notes, solved previous year papers, PDFs, video lessons, and mock tests in Hindi & English.',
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
    title: 'Board Exam Smart Search — PYQ, Model Papers | VidyaSetu',
    description:
      'Search UP Board, CBSE, BSEB & MPBSE Class 10 & 12 previous year papers, model papers, VVI questions, and solved PDFs in Hindi or English.',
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
    title: 'UP Board & CBSE Class 10, 12 PYQ Solved PDF | VidyaSetu',
    description:
      'Download UP Board, CBSE, BSEB & MPBSE Class 10 and Class 12 previous year question papers, last 5 year papers, and solved PDFs free.',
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
  about: {
    route: 'about',
    path: '/about',
    title: 'About VidyaSetu — Free Class 10 & 12 Study Portal',
    description:
      'Learn about VidyaSetu, our mission to provide free, accessible Class 10 & 12 NCERT notes, UP Board PYQs, and model papers for students.',
    keywords: [
      ...SHARED_KEYWORDS,
      'About VidyaSetu',
      'free board exam study portal India',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/about`,
    robots: 'index, follow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  contact: {
    route: 'contact',
    path: '/contact',
    title: 'Contact Us — Student Support & Feedback | VidyaSetu',
    description:
      'Contact VidyaSetu for UP Board, CBSE, BSEB & MPBSE Class 10 & 12 question paper requests, PDF corrections, or general student support.',
    keywords: [
      ...SHARED_KEYWORDS,
      'Contact VidyaSetu',
      'student feedback UP Board',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/contact`,
    robots: 'index, follow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  'privacy-policy': {
    route: 'privacy-policy',
    path: '/privacy-policy',
    title: 'Privacy Policy — Student Data & Cookies | VidyaSetu',
    description:
      'Read VidyaSetu Privacy Policy covering Class 10 & 12 student accounts, local storage, cookies, and Adsterra third-party ad network practices.',
    keywords: [
      ...SHARED_KEYWORDS,
      'VidyaSetu Privacy Policy',
      'student data privacy India',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/privacy-policy`,
    robots: 'index, follow',
    ogType: 'website',
    ogLocale: 'en_IN',
    ogImage: DEFAULT_OG_IMAGE_URL,
    ogImageAlt: DEFAULT_OG_IMAGE_ALT,
    twitterCard: 'summary_large_image',
  },
  disclaimer: {
    route: 'disclaimer',
    path: '/disclaimer',
    title: 'Educational Disclaimer & Board Notice | VidyaSetu',
    description:
      'Educational disclaimer for VidyaSetu Class 10 & 12 PYQs, model papers, and NCERT notes. Independent portal not affiliated with boards.',
    keywords: [
      ...SHARED_KEYWORDS,
      'VidyaSetu Disclaimer',
      'UPMSP CBSE unofficial educational disclaimer',
    ].join(', '),
    canonicalUrl: `${SITE_ORIGIN}/disclaimer`,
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
    path: '/admin-portal',
    title: 'Admin Portal | VidyaSetu',
    description: 'Authorized administrator portal for VidyaSetu platform management.',
    keywords: 'VidyaSetu admin portal',
    canonicalUrl: `${SITE_ORIGIN}/admin-portal`,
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

export function getStaticPageSeoByPath(pathname: string): RouteSeoMeta | null {
  const clean = pathname.split('?')[0].split('#')[0].trim().toLowerCase().replace(/\/+$/, '') || '/';
  const staticKeys: SeoRouteKey[] = ['about', 'contact', 'privacy-policy', 'disclaimer'];
  for (const key of staticKeys) {
    if (ROUTE_SEO_META[key].path === clean) {
      return ROUTE_SEO_META[key];
    }
  }
  return null;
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
