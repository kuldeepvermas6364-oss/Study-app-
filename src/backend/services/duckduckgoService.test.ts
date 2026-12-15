import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAdminMcqSearchQuery,
  normalizeGeneratedMcqItems,
} from './adminMcqGenerator.ts';
import {
  decodeHtmlEntities,
  extractDuckDuckGoTargetUrl,
  extractReadableTextFromHtml,
  formatDuckDuckGoGroundingBlock,
  getDuckDuckGoStatus,
  isSafePublicHttpUrl,
  parseDuckDuckGoHtmlResults,
  parseDuckDuckGoInstantJson,
  searchDuckDuckGo,
  shouldTriggerAutoWebSearch,
  simplifySearchTopicQuery,
  testDuckDuckGoConnection,
} from './duckduckgoService.ts';

describe('duckduckgoService', () => {
  it('decodes HTML entities and extracts real target URLs from DuckDuckGo uddg redirects', () => {
    assert.equal(
      decodeHtmlEntities('Gauss&apos;s &amp; Ohm&#39;s Law &lt;V=IR&gt; &quot;CBSE&quot;'),
      'Gauss\'s & Ohm\'s Law <V=IR> "CBSE"'
    );
    assert.equal(
      decodeHtmlEntities('<b>Electric</b>&nbsp;Flux &#x27;Physics&#x27;'),
      "Electric Flux 'Physics'"
    );
    assert.equal(
      extractDuckDuckGoTargetUrl(
        '//duckduckgo.com/l/?uddg=https%3A%2F%2Fen.wikipedia.org%2Fwiki%2FGauss%2527_law&amp;rut=abc'
      ),
      "https://en.wikipedia.org/wiki/Gauss%27_law"
    );
    assert.equal(
      extractDuckDuckGoTargetUrl('https://ncert.nic.in/textbook.php'),
      'https://ncert.nic.in/textbook.php'
    );
  });

  it('enforces SSRF guards blocking private/loopback/metadata URLs and extracts clean readable HTML text', () => {
    assert.equal(isSafePublicHttpUrl('https://ncert.nic.in/textbook.php'), true);
    assert.equal(isSafePublicHttpUrl('http://127.0.0.1:3000/secret'), false);
    assert.equal(isSafePublicHttpUrl('http://localhost/admin'), false);
    assert.equal(isSafePublicHttpUrl('http://169.254.169.254/latest/meta-data'), false);
    assert.equal(isSafePublicHttpUrl('http://192.168.1.5/router'), false);
    assert.equal(isSafePublicHttpUrl('http://10.0.0.8/internal'), false);
    assert.equal(isSafePublicHttpUrl('http://172.16.0.10/api'), false);
    assert.equal(isSafePublicHttpUrl('http://[::1]/secret'), false);
    assert.equal(isSafePublicHttpUrl('file:///etc/passwd'), false);

    const messyHtml = `
      <html>
        <head><style>.nav{color:red}</style><script>alert(1)</script></head>
        <body>
          <nav>Home | Login | Signup</nav>
          <article>
            <h1>Kirchhoff&#39;s Circuit Laws</h1>
            <p>Kirchhoff&#39;s current law states that the algebraic sum of currents in a network of conductors meeting at a point is zero.</p>
            <p>Kirchhoff&#39;s voltage law states that the directed sum of potential differences around any closed loop is zero.</p>
          </article>
          <footer>Copyright 2026</footer>
        </body>
      </html>
    `;
    const extracted = extractReadableTextFromHtml(messyHtml, 1000);
    assert.ok(extracted.includes("Kirchhoff's Circuit Laws"));
    assert.ok(extracted.includes('algebraic sum of currents'));
    assert.ok(!extracted.includes('alert(1)'));
    assert.ok(!extracted.includes('Home | Login'));
    assert.ok(!extracted.includes('Copyright 2026'));
  });

  it('parses DuckDuckGo HTML search results, Lite table results, and blocks anomaly challenges', () => {
    const sampleHtml = `
      <div class="result">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fncert.nic.in%2Fch1">NCERT Class 12 &amp; Electric Charges</a>
        <a class="result__snippet" href="#">Gauss&#39;s law relates electric flux through a closed surface to enclosed charge.</a>
      </div>
      <div class="result">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fncert.nic.in%2Fch1">Duplicate URL</a>
        <a class="result__snippet" href="#">Should be deduplicated</a>
      </div>
      <div class="result">
        <a class="result__a" href="https://en.wikipedia.org/wiki/Electric_flux">Electric Flux - Wikipedia</a>
        <div class="result__snippet">Electric flux is the measure of electric field through a given area.</div>
      </div>
    `;
    const parsed = parseDuckDuckGoHtmlResults(sampleHtml, 5);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].title, 'NCERT Class 12 & Electric Charges');
    assert.equal(parsed[0].url, 'https://ncert.nic.in/ch1');
    assert.equal(
      parsed[0].snippet,
      "Gauss's law relates electric flux through a closed surface to enclosed charge."
    );

    const anomalyHtml = '<div class="anomaly-modal__mask">Unfortunately, bots use DuckDuckGo too.</div>';
    assert.deepEqual(parseDuckDuckGoHtmlResults(anomalyHtml, 5), []);

    const liteHtml = `
      <table>
        <tr><td><a class="result-link" href="https://example.edu/ohm">Ohm&#39;s Law Notes</a></td></tr>
        <tr><td class="result-snippet">V equals I times R at constant temperature.</td></tr>
      </table>
    `;
    const liteParsed = parseDuckDuckGoHtmlResults(liteHtml, 5);
    assert.equal(liteParsed.length, 1);
    assert.equal(liteParsed[0].title, "Ohm's Law Notes");
  });

  it('parses DuckDuckGo Instant Answer JSON including nested RelatedTopics', () => {
    const instant = parseDuckDuckGoInstantJson(
      {
        Heading: "Ohm's law",
        AbstractText: 'Current is proportional to voltage across a conductor.',
        AbstractURL: "https://en.wikipedia.org/wiki/Ohm's_law",
        RelatedTopics: [
          {
            Text: 'Electrical resistance - opposition to current flow',
            FirstURL: 'https://duckduckgo.com/Electrical_resistance',
          },
          {
            Name: 'Subtopics',
            Topics: [
              {
                Text: 'Resistivity - material property of a conductor',
                FirstURL: 'https://duckduckgo.com/Electrical_resistivity',
              },
            ],
          },
        ],
      },
      5
    );
    assert.equal(instant.length, 3);
    assert.equal(instant[0].title, "Ohm's law");
    assert.equal(instant[2].title, 'Resistivity');
  });

  it('simplifies noisy exam queries and decides when to trigger live web search', () => {
    assert.equal(
      simplifySearchTopicQuery('CBSE Class 12 Physics Gauss Law MCQ questions'),
      'Physics Gauss Law'
    );
    assert.equal(
      shouldTriggerAutoWebSearch({ prompt: 'hi', verifiedSourcesCount: 0, configEnabled: true }),
      false
    );
    assert.equal(
      shouldTriggerAutoWebSearch({
        prompt: 'Explain Gauss Law',
        verifiedSourcesCount: 2,
        explicitUseWebSearch: false,
        configEnabled: true,
      }),
      false
    );
    assert.equal(
      shouldTriggerAutoWebSearch({
        prompt: 'Explain Gauss Law',
        verifiedSourcesCount: 0,
        configEnabled: true,
      }),
      true
    );
    assert.equal(
      shouldTriggerAutoWebSearch({
        prompt: 'Explain Gauss Law',
        verifiedSourcesCount: 0,
        explicitUseWebSearch: true,
        configEnabled: false,
      }),
      false
    );
  });

  it('enriches search results with full extracted web/Wikipedia page content and formats grounding block', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://html.duckduckgo.com/')) {
        return new Response(
          `<div class="result">
            <a class="result__a" href="https://physics.example.edu/faraday">Faraday Law Notes</a>
            <div class="result__snippet">Short snippet about electromagnetic induction.</div>
          </div>`,
          { status: 200 }
        );
      }
      if (url === 'https://physics.example.edu/faraday') {
        return new Response(
          `<html><body><main><h1>Faraday Law of Induction</h1><p>The induced electromotive force in any closed circuit is equal to the negative rate of change of magnetic flux enclosed by the circuit. Formula: e = -dPhi/dt.</p></main></body></html>`,
          { status: 200, headers: { 'content-type': 'text/html' } }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const res = await searchDuckDuckGo({
      query: 'Faraday Law of Induction',
      fetchImpl: mockFetch,
    });
    assert.equal(res.ok, true);
    assert.equal(res.extractedCount, 1);
    assert.equal(res.results[0].contentFetched, true);
    assert.ok(res.results[0].extractedContent?.includes('e = -dPhi/dt'));

    const block = formatDuckDuckGoGroundingBlock(res.effectiveQuery, res.results);
    assert.ok(block.includes('Extracted Content:'));
    assert.ok(block.includes('e = -dPhi/dt'));
  });

  it('falls back cleanly from DuckDuckGo HTML 202 challenge to Instant Answer JSON and tests connection', async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith('https://html.duckduckgo.com/')) {
        return new Response('<div class="anomaly-modal">challenge</div>', { status: 202 });
      }
      if (url.startsWith('https://api.duckduckgo.com/')) {
        if (url.includes('CBSE')) {
          return new Response(JSON.stringify({ AbstractText: '', RelatedTopics: [] }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            Heading: "Gauss's law",
            AbstractText: 'Total electric flux equals enclosed charge divided by epsilon zero.',
            AbstractURL: 'https://en.wikipedia.org/wiki/Gauss%27s_law',
            RelatedTopics: [],
          }),
          { status: 200 }
        );
      }
      if (url.includes('en.wikipedia.org/w/api.php') && url.includes('prop=extracts')) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                '1': {
                  extract:
                    'Gauss law in electromagnetism relates the distribution of electric charge to the resulting electric field across closed Gaussian surfaces.',
                },
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const res = await searchDuckDuckGo({
      query: 'CBSE Class 12 Gauss Law MCQ',
      fetchImpl: mockFetch,
    });
    assert.equal(res.ok, true);
    assert.equal(res.sourceEngine, 'duckduckgo-instant-api');
    assert.equal(res.effectiveQuery, 'Gauss Law');
    assert.equal(res.results.length, 1);
    assert.equal(res.results[0].contentFetched, true);
    assert.ok(res.results[0].extractedContent?.includes('Gaussian surfaces'));
    assert.ok(formatDuckDuckGoGroundingBlock(res.effectiveQuery, res.results).includes('Extracted Content:'));

    const status = getDuckDuckGoStatus(true);
    assert.equal(status.configured, true);
    assert.equal(status.enabled, true);
    assert.equal(status.requiresApiKey, false);

    const conn = await testDuckDuckGoConnection(mockFetch);
    assert.equal(conn.ok, true);
    assert.equal(conn.sampleTitle, "Gauss's law");
    assert.equal(conn.extractedCount, 1);
    assert.ok(calls.length >= 2);
  });
});

describe('adminMcqGenerator pure helpers', () => {
  it('builds scoped search queries and normalizes valid MCQs in English and Hindi', () => {
    const q = buildAdminMcqSearchQuery({
      topic: 'Gauss Law',
      subjectName: 'Physics',
      chapterTitle: 'Electric Charges and Fields',
      classLevel: 12,
      boardName: 'CBSE',
    });
    assert.equal(q, 'Gauss Law Physics Electric Charges and Fields Class 12 CBSE');

    const normalized = normalizeGeneratedMcqItems(
      {
        mcqs: [
          {
            questionText: 'What is the SI unit of electric flux?',
            options: ['A) N m^2 / C', 'B) V / m', 'C) C / m^2', 'D) N / C'],
            correctAnswer: 'A',
            explanation: 'Flux = E * A, so unit is (N/C)*m^2.',
            topicName: 'Electric Flux',
            difficulty: 'easy',
            marks: 1,
          },
          {
            questionText: 'ओम का नियम किसके बीच संबंध दर्शाता है?',
            options: ['विभव और धारा', 'द्रव्यमान और वेग', 'बल और त्वरण', 'कार्य और समय'],
            correctOptionIndex: 0,
            explanation: 'नियत ताप पर V = IR होता है।',
            difficulty: 'medium',
            marks: 2,
          },
          {
            questionText: 'Bad',
            options: ['Only one'],
          },
        ],
      },
      { fallbackTopic: 'Electrostatics', fallbackDifficulty: 'medium', maxItems: 5 }
    );

    assert.equal(normalized.length, 2);
    assert.equal(normalized[0].options[0], 'N m^2 / C');
    assert.equal(normalized[0].correctOptionIndex, 0);
    assert.equal(normalized[0].difficulty, 'easy');
    assert.equal(normalized[1].marks, 2);
    assert.equal(normalized[1].topicName, 'Electrostatics');
  });
});
