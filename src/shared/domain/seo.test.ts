import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getRoutePath,
  getRouteSeoMeta,
  isPlainLeftClick,
  ROUTE_SEO_META,
  SITE_ORIGIN,
  type SeoRouteKey,
} from './seo.ts';

describe('seo domain metadata', () => {
  const publicRoutes: SeoRouteKey[] = ['landing', 'normal', 'search', 'pyq'];
  const privateRoutes: SeoRouteKey[] = ['audio', 'admin-login', 'admin'];

  it('defines unique keyword-rich titles under 60 characters for public routes', () => {
    const titles = publicRoutes.map((route) => {
      const meta = getRouteSeoMeta(route);
      assert.ok(meta.title.length >= 30 && meta.title.length <= 60, `${route} title length ${meta.title.length}`);
      assert.ok(meta.title.includes('VidyaSetu'), `${route} title should include VidyaSetu`);
      return meta.title;
    });
    assert.equal(new Set(titles).size, publicRoutes.length);
  });

  it('defines unique compelling descriptions under 155 characters for public routes', () => {
    const descriptions = publicRoutes.map((route) => {
      const meta = getRouteSeoMeta(route);
      assert.ok(
        meta.description.length >= 115 && meta.description.length <= 155,
        `${route} description length ${meta.description.length}`
      );
      assert.match(meta.description, /Class 10/i);
      assert.match(meta.description, /12/i);
      assert.match(meta.description, /(UP Board|NCERT)/i);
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
      assert.ok(meta.keywords.includes('Class 10 notes'));
      assert.ok(meta.keywords.includes('Class 12 notes'));
      assert.ok(meta.keywords.includes('NCERT study material'));
      assert.ok(meta.ogImage.startsWith(SITE_ORIGIN));
      assert.equal(meta.twitterCard, 'summary_large_image');
    }
  });

  it('marks admin and retired audio routes as noindex, nofollow', () => {
    for (const route of privateRoutes) {
      const meta = ROUTE_SEO_META[route];
      assert.equal(meta.robots, 'noindex, nofollow');
      assert.equal(meta.canonicalUrl, `${SITE_ORIGIN}${meta.path}`);
    }
  });

  it('maps route paths accurately for crawlable anchor links', () => {
    assert.equal(getRoutePath('landing'), '/');
    assert.equal(getRoutePath('normal'), '/normal');
    assert.equal(getRoutePath('search'), '/search');
    assert.equal(getRoutePath('pyq'), '/pyq');
    assert.equal(getRoutePath('audio'), '/audio');
    assert.equal(getRoutePath('admin-login'), '/admin-login');
    assert.equal(getRoutePath('admin'), '/admin');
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
