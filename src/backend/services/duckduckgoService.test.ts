import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAdminMcqSearchQuery,
  normalizeGeneratedMcqItems,
} from './adminMcqGenerator.ts';
import {
  decodeHtmlEntities,
  extractDuckDuckGoTargetUrl,
  formatDuckDuckGoGroundingBlock,
  getDuckDuckGoStatus,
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
    assert.ok(formatDuckDuckGoGroundingBlock(res.effectiveQuery, res.results).includes('[Web 1]'));

    const status = getDuckDuckGoStatus(true);
    assert.equal(status.configured, true);
    assert.equal(status.enabled, true);
    assert.equal(status.requiresApiKey, false);

    const conn = await testDuckDuckGoConnection(mockFetch);
    assert.equal(conn.ok, true);
    assert.equal(conn.sampleTitle, "Gauss's law");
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
