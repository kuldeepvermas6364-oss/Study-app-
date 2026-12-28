import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getRoutePath,
  getRouteSeoMeta,
  getStaticPageSeoByPath,
  isPlainLeftClick,
  ROUTE_SEO_META,
  SITE_ORIGIN,
  type SeoRouteKey,
} from './seo.ts';

describe('seo domain metadata', () => {
  const publicRoutes: SeoRouteKey[] = [
    'landing',
    'normal',
    'search',
    'pyq',
    'about',
    'contact',
    'privacy-policy',
    'disclaimer',
  ];
  const privateRoutes: SeoRouteKey[] = ['audio', 'admin-login', 'admin'];

  it('defines unique keyword-rich titles under 62 characters for public routes', () => {
    const titles = publicRoutes.map((route) => {
      const meta = getRouteSeoMeta(route);
      assert.ok(meta.title.length >= 25 && meta.title.length <= 62, `${route} title length ${meta.title.length}`);
      assert.ok(meta.title.includes('VidyaSetu'), `${route} title should include VidyaSetu`);
      return meta.title;
    });
    assert.equal(new Set(titles).size, publicRoutes.length);
  });

  it('defines unique compelling descriptions under 160 characters for public routes', () => {
    const descriptions = publicRoutes.map((route) => {
      const meta = getRouteSeoMeta(route);
      assert.ok(
        meta.description.length >= 100 && meta.description.length <= 160,
        `${route} description length ${meta.description.length}`
      );
      return meta.description;
    });
    assert.equal(new Set(descriptions).size, publicRoutes.length);
  });

  it('sets self-referencing canonical URLs and indexable robots on public routes', () => {
    for (const route of publicRoutes) {
      const meta = getRouteSeoMeta(route);
      assert.equal(meta.canonicalUrl, `${SITE_ORIGIN}${meta.path}`);
      assert.equal(meta.robots, 'index, follow');
      assert.ok(meta.keywords.includes('VidyaSetu'));
      assert.ok(meta.ogImage.startsWith(SITE_ORIGIN));
      assert.equal(meta.twitterCard, 'summary_large_image');
    }
  });

  it('marks admin-portal, admin, and retired audio routes as noindex, nofollow', () => {
    for (const route of privateRoutes) {
      const meta = ROUTE_SEO_META[route];
      assert.equal(meta.robots, 'noindex, nofollow');
      assert.equal(meta.canonicalUrl, `${SITE_ORIGIN}${meta.path}`);
    }
  });

  it('maps route paths accurately including hidden /admin-portal and trust pages', () => {
    assert.equal(getRoutePath('landing'), '/');
    assert.equal(getRoutePath('normal'), '/normal');
    assert.equal(getRoutePath('search'), '/search');
    assert.equal(getRoutePath('pyq'), '/pyq');
    assert.equal(getRoutePath('about'), '/about');
    assert.equal(getRoutePath('contact'), '/contact');
    assert.equal(getRoutePath('privacy-policy'), '/privacy-policy');
    assert.equal(getRoutePath('disclaimer'), '/disclaimer');
    assert.equal(getRoutePath('audio'), '/audio');
    assert.equal(getRoutePath('admin-login'), '/admin-portal');
    assert.equal(getRoutePath('admin'), '/admin');

    assert.equal(getStaticPageSeoByPath('/about')?.route, 'about');
    assert.equal(getStaticPageSeoByPath('/privacy-policy/')?.route, 'privacy-policy');
    assert.equal(getStaticPageSeoByPath('/pyq'), null);
  });

  it('detects plain left clicks without interfering with new-tab modifiers', () => {
    assert.equal(
      isPlainLeftClick({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }),
      true
    );
    assert.equal(
      isPlainLeftClick({ button: 1, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }),
      false
    );
    assert.equal(
      isPlainLeftClick({ button: 0, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }),
      false
    );
    assert.equal(
      isPlainLeftClick({ button: 0, metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }),
      false
    );
  });
});
