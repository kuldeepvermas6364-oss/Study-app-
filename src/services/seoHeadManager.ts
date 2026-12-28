import {
  DEFAULT_OG_IMAGE_ALT,
  DEFAULT_OG_IMAGE_URL,
  getRouteSeoMeta,
  SITE_NAME,
  SITE_ORIGIN,
  type SeoRouteKey,
} from '../shared/domain/seo.ts';

function upsertMetaTag(
  selectorAttr: 'name' | 'property',
  key: string,
  content: string
): void {
  let el = document.head.querySelector(`meta[${selectorAttr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(selectorAttr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLinkTag(rel: string, href: string): void {
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertJsonLd(id: string, data: Record<string, unknown> | null): void {
  const existing = document.head.querySelector(`script[type="application/ld+json"][id="${id}"]`);
  if (!data) {
    existing?.remove();
    return;
  }
  const el = existing ?? document.createElement('script');
  el.setAttribute('type', 'application/ld+json');
  el.setAttribute('id', id);
  el.textContent = JSON.stringify(data);
  if (!existing) {
    document.head.appendChild(el);
  }
}

export function applyRouteSeoMeta(route: SeoRouteKey): void {
  if (typeof document === 'undefined' || !document.head) return;

  const meta = getRouteSeoMeta(route);
  document.title = meta.title;

  upsertMetaTag('name', 'description', meta.description);
  upsertMetaTag('name', 'keywords', meta.keywords);
  upsertMetaTag('name', 'robots', meta.robots);

  upsertLinkTag('canonical', meta.canonicalUrl);

  upsertMetaTag('property', 'og:type', meta.ogType);
  upsertMetaTag('property', 'og:site_name', SITE_NAME);
  upsertMetaTag('property', 'og:locale', meta.ogLocale);
  upsertMetaTag('property', 'og:url', meta.canonicalUrl);
  upsertMetaTag('property', 'og:title', meta.title);
  upsertMetaTag('property', 'og:description', meta.description);
  upsertMetaTag('property', 'og:image', meta.ogImage);
  upsertMetaTag('property', 'og:image:alt', meta.ogImageAlt);

  upsertMetaTag('name', 'twitter:card', meta.twitterCard);
  upsertMetaTag('name', 'twitter:title', meta.title);
  upsertMetaTag('name', 'twitter:description', meta.description);
  upsertMetaTag('name', 'twitter:image', meta.ogImage);
  upsertMetaTag('name', 'twitter:image:alt', meta.ogImageAlt);

  if (route === 'admin' || route === 'admin-login') {
    upsertJsonLd('vidyasetu-dynamic-ld', null);
  } else if (route === 'about' || route === 'contact' || route === 'privacy-policy' || route === 'disclaimer') {
    upsertJsonLd('vidyasetu-dynamic-ld', {
      '@context': 'https://schema.org',
      '@type': route === 'about' ? 'AboutPage' : route === 'contact' ? 'ContactPage' : 'WebPage',
      name: meta.title,
      description: meta.description,
      url: meta.canonicalUrl,
      isPartOf: {
        '@type': 'WebSite',
        name: SITE_NAME,
        url: SITE_ORIGIN,
      },
    });
  } else {
    upsertJsonLd('vidyasetu-dynamic-ld', {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      url: SITE_ORIGIN,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${SITE_ORIGIN}/search?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    });
  }
}

export function applyDynamicSeoMeta(params: {
  title: string;
  description: string;
  keywords: string[];
  canonicalPath: string;
  robots?: 'index, follow' | 'noindex, nofollow';
  jsonLd?: Record<string, unknown> | null;
}): void {
  if (typeof document === 'undefined' || !document.head) return;

  const cleanPath = params.canonicalPath.startsWith('/') ? params.canonicalPath : `/${params.canonicalPath}`;
  const canonicalUrl = `${SITE_ORIGIN}${cleanPath}`;
  const robots = params.robots ?? 'index, follow';

  document.title = params.title;
  upsertMetaTag('name', 'description', params.description);
  upsertMetaTag('name', 'keywords', params.keywords.join(', '));
  upsertMetaTag('name', 'robots', robots);
  upsertLinkTag('canonical', canonicalUrl);

  upsertMetaTag('property', 'og:type', 'website');
  upsertMetaTag('property', 'og:site_name', SITE_NAME);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:title', params.title);
  upsertMetaTag('property', 'og:description', params.description);
  upsertMetaTag('property', 'og:image', DEFAULT_OG_IMAGE_URL);
  upsertMetaTag('property', 'og:image:alt', DEFAULT_OG_IMAGE_ALT);

  upsertMetaTag('name', 'twitter:card', 'summary_large_image');
  upsertMetaTag('name', 'twitter:title', params.title);
  upsertMetaTag('name', 'twitter:description', params.description);
  upsertMetaTag('name', 'twitter:image', DEFAULT_OG_IMAGE_URL);
  upsertMetaTag('name', 'twitter:image:alt', DEFAULT_OG_IMAGE_ALT);

  if (params.jsonLd !== undefined) {
    upsertJsonLd('vidyasetu-dynamic-ld', params.jsonLd);
  }
}
