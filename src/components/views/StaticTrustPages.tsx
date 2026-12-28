import { ArrowLeft, CheckCircle2, Mail, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent, type MouseEvent } from 'react';
import { readSafeJsonResponse } from '../../shared/domain/jsonResponse.ts';
import { getRoutePath, isPlainLeftClick } from '../../shared/domain/seo.ts';
import { Button } from '../design-system/Button.tsx';

export type StaticTrustPageType = 'about' | 'contact' | 'privacy-policy' | 'disclaimer';

interface StaticTrustPagesProps {
  page: StaticTrustPageType;
  onNavigatePath: (path: string) => void;
}

interface ContactApiResponse {
  ok?: boolean;
  referenceId?: string;
  message?: string;
  error?: string;
}

export function StaticTrustPages({ page, onNavigatePath }: StaticTrustPagesProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('Question Paper Request');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<{ referenceId: string; message: string } | null>(
    null
  );

  const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>, path: string) => {
    if (!isPlainLeftClick(e)) return;
    e.preventDefault();
    onNavigatePath(path);
  };

  const handleContactSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, topic, message }),
      });
      const parsed = await readSafeJsonResponse<ContactApiResponse>(res);
      const data = parsed.data;
      if (!res.ok || !parsed.ok || !data?.ok) {
        throw new Error(data?.error || parsed.errorMessage || 'Unable to send message.');
      }
      setSubmitSuccess({
        referenceId: data.referenceId || 'Logged',
        message: data.message || 'Your message has been received.',
      });
      setName('');
      setEmail('');
      setMessage('');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to send your message.');
    } finally {
      setSubmitting(false);
    }
  };

  const navLinks: Array<{ type: StaticTrustPageType; label: string; path: string }> = [
    { type: 'about', label: 'About Us', path: getRoutePath('about') },
    { type: 'contact', label: 'Contact Us', path: getRoutePath('contact') },
    { type: 'privacy-policy', label: 'Privacy Policy', path: getRoutePath('privacy-policy') },
    { type: 'disclaimer', label: 'Disclaimer', path: getRoutePath('disclaimer') },
  ];

  return (
    <article className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6">
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400"
      >
        <div className="flex items-center gap-2">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="inline-flex items-center gap-1 font-medium hover:text-blue-700 dark:hover:text-blue-400 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Home</span>
          </a>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {navLinks.find((n) => n.type === page)?.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {navLinks.map((item) => (
            <a
              key={item.type}
              href={item.path}
              onClick={(e) => handleLinkClick(e, item.path)}
              aria-current={item.type === page ? 'page' : undefined}
              className={`hover:underline ${
                item.type === page
                  ? 'font-bold text-blue-700 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </a>
          ))}
        </div>
      </nav>

      {page === 'about' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
          <header className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
              About VidyaSetu
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Accessible, fast, and free Class 10 &amp; Class 12 board exam preparation for students across India.
            </p>
          </header>

          <section className="space-y-3 text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Our Mission
            </h2>
            <p>
              VidyaSetu is built to ensure every Class 10 and Class 12 student—whether studying in Hindi Medium or English Medium—can find authentic Previous Year Question Papers (PYQs), Model Papers, chapter-wise NCERT notes, and practice mock tests in seconds without paywalls or cluttered spam links.
            </p>
            <p>
              We focus on UP Board (UPMSP), CBSE, Bihar Board (BSEB), and Madhya Pradesh Board (MPBSE) curricula, organizing papers cleanly by subject, year, and paper code so students spend their time studying rather than searching.
            </p>
          </section>

          <section className="space-y-3 text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              What VidyaSetu Offers
            </h2>
            <ul className="space-y-2 list-disc pl-5">
              <li>Verified Previous Year Question Papers (2020–2026) with a fast mobile PDF viewer supporting pinch-zoom, annotations, night mode, and bookmarking.</li>
              <li>Latest Board Pattern Model Papers and VVI Most Important Questions tailored for High School (Class 10) and Intermediate (Class 12) exams.</li>
              <li>Smart Hindi, English, and Hinglish search built around real student queries and paper codes.</li>
              <li>Accessibility-first reading experience supporting adjustable text scale, high-contrast borders, screen readers, and audio read-aloud tools.</li>
            </ul>
          </section>

          <div className="pt-2 flex flex-wrap gap-3">
            <a
              href="/pyq/up-board-class-12-hindi-2026"
              onClick={(e) => handleLinkClick(e, '/pyq/up-board-class-12-hindi-2026')}
              className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
            >
              Browse Class 12 Hindi 2026 PYQ
            </a>
            <a
              href="/pyq/up-board-class-10-science-2026"
              onClick={(e) => handleLinkClick(e, '/pyq/up-board-class-10-science-2026')}
              className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
            >
              Browse Class 10 Science 2026 PYQ
            </a>
            <a
              href="/contact"
              onClick={(e) => handleLinkClick(e, '/contact')}
              className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
            >
              Contact Our Support Team
            </a>
          </div>
        </div>
      )}

      {page === 'contact' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
          <header className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
              Contact VidyaSetu
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Need a specific board question paper, want to report a broken PDF, or have a copyright/privacy question? Reach us directly below.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="space-y-4 text-sm text-slate-700 dark:text-slate-300">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                  <Mail className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <span>Direct Support Email</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  For academic requests, takedowns, or technical support:
                </p>
                <a
                  href="mailto:did78994@gmail.com"
                  className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline break-all"
                >
                  did78994@gmail.com
                </a>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                <p className="font-bold text-slate-900 dark:text-slate-100">Response Window</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Student paper requests and PDF error reports are normally reviewed within 24–48 business hours.
                </p>
              </div>
            </div>

            <form onSubmit={handleContactSubmit} className="md:col-span-2 space-y-4">
              {submitError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-900 dark:text-red-200"
                >
                  {submitError}
                </div>
              )}

              {submitSuccess && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">{submitSuccess.message}</p>
                    <p className="text-xs mt-0.5 font-mono">Reference: {submitSuccess.referenceId}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label
                    htmlFor="contact-name"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Your Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aarav Verma"
                    className="w-full min-h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="contact-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Email Address
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="contact-topic"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Topic
                </label>
                <select
                  id="contact-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full min-h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="Question Paper Request">Request a Question Paper / Model Paper</option>
                  <option value="PDF Error Report">Report a PDF Issue or Correction</option>
                  <option value="Copyright / DMCA Notice">Content Removal / Copyright Notice</option>
                  <option value="General Inquiry">General Feedback or Support</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="contact-message"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Message
                </label>
                <textarea
                  id="contact-message"
                  required
                  minLength={10}
                  maxLength={2000}
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Share the Board (UP Board/CBSE/BSEB/MPBSE), Class (10/12), Subject, Year, and details..."
                  className="w-full p-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <Button type="submit" variant="primary" disabled={submitting} className="min-h-11 px-6">
                {submitting ? 'Sending Message...' : 'Send Message'}
              </Button>
            </form>
          </div>
        </div>
      )}

      {page === 'privacy-policy' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6 text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
          <header className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
              Privacy Policy
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Last updated: December 2026 · Applicable to VidyaSetu Web Application
            </p>
          </header>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              1. Information We Collect
            </h2>
            <p>
              You can browse and read NCERT notes, UP Board, CBSE, BSEB, and MPBSE previous year papers, and model papers without creating an account. When you voluntarily sign in with Firebase Authentication (to download PDFs, track test progress, save study plans, or bookmark chapters), we store only your display name, email address, selected class/board preferences, and study progress in Cloud Firestore.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              2. Browser Storage &amp; Accessibility Preferences
            </h2>
            <p>
              We use browser <code>localStorage</code> to remember your light/dark theme, font size, high-contrast border setting, and offline study cache so the site loads rapidly on mobile networks without repeated server queries.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              3. Cookies &amp; Third-Party Advertising (Adsterra &amp; Partners)
            </h2>
            <p>
              To keep all UP Board, CBSE, BSEB, and MPBSE study materials free for students, VidyaSetu partners with <strong>Adsterra and third-party ad networks</strong>. These third-party ad partners may use cookies, web beacons, or IP addresses to serve relevant ads to visitors, limit repetitive impressions, and measure ad delivery performance. We do not share your account password or private learning notes with advertising networks, and you can manage or disable cookies anytime through your web browser settings.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              4. Student Data Security &amp; Deletion Requests
            </h2>
            <p>
              We never sell student contact details or personal study records to third parties. If you wish to delete your account data or update any stored record, email us at{' '}
              <a href="mailto:did78994@gmail.com" className="text-blue-700 dark:text-blue-400 underline">
                did78994@gmail.com
              </a>{' '}
              or submit a request via the{' '}
              <a
                href="/contact"
                onClick={(e) => handleLinkClick(e, '/contact')}
                className="text-blue-700 dark:text-blue-400 underline"
              >
                Contact Us
              </a>{' '}
              page.
            </p>
          </section>
        </div>
      )}

      {page === 'disclaimer' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6 text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
          <header className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-5">
            <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400 text-xs font-bold uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Educational Platform Notice</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
              Disclaimer
            </h1>
          </header>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Independent Educational Portal
            </h2>
            <p>
              VidyaSetu is an independent educational study resource designed to assist Class 10 and Class 12 students with board exam preparation. VidyaSetu is <strong>not</strong> an official website of, nor affiliated with, the Uttar Pradesh Madhyamik Shiksha Parishad (UPMSP), Central Board of Secondary Education (CBSE), Bihar School Examination Board (BSEB), Madhya Pradesh Board of Secondary Education (MPBSE), or NCERT.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Accuracy of Question Papers &amp; Model Papers
            </h2>
            <p>
              All Previous Year Question Papers (PYQs), Model Papers, VVI Questions, and Study Notes are published strictly for educational practice and reference. Students are advised to verify official exam dates, syllabus updates, and circulars directly on official board websites such as <code>upmsp.edu.in</code> or <code>cbse.gov.in</code>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Third-Party Advertising &amp; External Links
            </h2>
            <p>
              VidyaSetu displays advertisements served by Adsterra and third-party ad networks to support free student access. Third-party ad partners may use cookies, web beacons, or IP addresses to deliver relevant ads to visitors. VidyaSetu does not endorse external advertised products or websites, and clicking third-party links is governed by the respective advertiser&apos;s privacy practices.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Copyright &amp; Content Corrections
            </h2>
            <p>
              If any document, question paper PDF, or note requires attribution correction or removal, please reach out immediately via our{' '}
              <a
                href="/contact"
                onClick={(e) => handleLinkClick(e, '/contact')}
                className="text-blue-700 dark:text-blue-400 underline"
              >
                Contact Us
              </a>{' '}
              page or email{' '}
              <a href="mailto:did78994@gmail.com" className="text-blue-700 dark:text-blue-400 underline">
                did78994@gmail.com
              </a>{' '}
              for prompt review.
            </p>
          </section>
        </div>
      )}
    </article>
  );
}
