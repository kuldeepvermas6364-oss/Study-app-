import {
  Bookmark,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  KeyRound,
  LogIn,
  LogOut,
  Plus,
  Save,
  Square,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  createStudentStudyPlan,
  deleteStudentBookmark,
  deleteStudentStudyPlan,
  fetchPublicAppSettings,
  fetchStudentBookmarks,
  fetchStudentProgress,
  fetchStudentStudyPlans,
  fetchStudentTestAttempts,
  updateStudentProfile,
  updateStudentStudyPlan,
} from '../../services/apiClient.ts';
import type {
  ClassLevel,
  LearningMode,
  StudentBookmark,
  StudentProgressRecord,
  StudyPlanItem,
  TestAttempt,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

type AuthFormMode = 'login' | 'register' | 'reset';

export function StudentProfilePanel({
  highContrast,
  currentMode,
  selectedClass,
  selectedBoardId,
  selectedStreamId,
  onSyncClass,
  onSyncBoard,
  onSyncStream,
  onAnnounce,
}: {
  highContrast: boolean;
  currentMode: LearningMode;
  selectedClass: ClassLevel;
  selectedBoardId: string;
  selectedStreamId: string;
  onSyncClass: (lvl: ClassLevel) => void;
  onSyncBoard: (boardId: string) => void;
  onSyncStream: (streamId: string) => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}) {
  const {
    user,
    authBusy,
    studentProfile,
    studentError,
    signInWithGoogle,
    loginWithEmail,
    registerStudentWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    logout,
    getFreshToken,
    setStudentProfile,
  } = useAuth();

  const [authTab, setAuthTab] = useState<AuthFormMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selfRegAllowed, setSelfRegAllowed] = useState(true);

  const [progress, setProgress] = useState<StudentProgressRecord[]>([]);
  const [bookmarks, setBookmarks] = useState<StudentBookmark[]>([]);
  const [studyPlans, setStudyPlans] = useState<StudyPlanItem[]>([]);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);

  const [planTitle, setPlanTitle] = useState('');
  const [planDate, setPlanDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchPublicAppSettings()
      .then((res) => setSelfRegAllowed(res.settings.allowStudentSelfRegistration))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    if (!user) {
      setProgress([]);
      setBookmarks([]);
      setStudyPlans([]);
      setAttempts([]);
      return;
    }
    getFreshToken()
      .then((token) =>
        token
          ? Promise.all([
              fetchStudentProgress(token),
              fetchStudentBookmarks(token),
              fetchStudentStudyPlans(token),
              fetchStudentTestAttempts(token),
            ])
          : null
      )
      .then((res) => {
        if (!active || !res) return;
        setProgress(res[0].progress);
        setBookmarks(res[1].bookmarks);
        setStudyPlans(res[2].plans);
        setAttempts(res[3].attempts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, getFreshToken]);

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await signInWithGoogle('student');
      onAnnounce('Signed in to your unified student profile.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to sign in.');
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (authTab === 'login') {
        await loginWithEmail(email, password, 'student');
        onAnnounce('Signed in to your student account.', 'navigation');
      } else if (authTab === 'register') {
        if (!selfRegAllowed) {
          setErrorMessage('New student self-registration is currently disabled by administrator.');
          return;
        }
        await registerStudentWithEmail({
          fullName,
          email,
          password,
          classLevel: selectedClass,
          boardId: selectedBoardId,
          streamId: selectedStreamId,
          preferredMode: currentMode,
        });
        setStatusMessage('Student account created! Check your email inbox for verification link.');
        onAnnounce('Student account created and signed in.', 'navigation');
      } else {
        await sendPasswordReset(email);
        setStatusMessage('Password reset email sent. Check your inbox and spam folder.');
        onAnnounce('Password reset email sent.', 'navigation');
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleSavePreferences = async () => {
    const token = await getFreshToken();
    if (!token) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await updateStudentProfile(token, {
        preferredMode: currentMode,
        classLevel: selectedClass,
        boardId: selectedBoardId,
        streamId: selectedStreamId,
      });
      setStudentProfile(res.profile);
      setStatusMessage('Saved class, board, stream, and mode preference to your cloud account.');
      onAnnounce('Student profile preferences saved.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddStudyPlan = async (e: FormEvent) => {
    e.preventDefault();
    if (planTitle.trim().length < 2) return;
    const token = await getFreshToken();
    if (!token) return;
    try {
      const res = await createStudentStudyPlan(token, {
        title: planTitle.trim(),
        targetDate: planDate,
        preferredMode: currentMode,
      });
      setStudyPlans((prev) => [res.plan, ...prev]);
      setPlanTitle('');
      setPlanDate('');
      onAnnounce('Added item to your study plan.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to add study plan item.');
    }
  };

  const handleTogglePlan = async (plan: StudyPlanItem) => {
    const token = await getFreshToken();
    if (!token) return;
    try {
      const res = await updateStudentStudyPlan(token, plan.id, !plan.completed);
      setStudyPlans((prev) => prev.map((p) => (p.id === plan.id ? res.plan : p)));
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update study plan.');
    }
  };

  const handleDeletePlan = async (id: string) => {
    const token = await getFreshToken();
    if (!token) return;
    try {
      await deleteStudentStudyPlan(token, id);
      setStudyPlans((prev) => prev.filter((p) => p.id !== id));
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete study plan.');
    }
  };

  const handleRemoveBookmark = async (id: string) => {
    const token = await getFreshToken();
    if (!token) return;
    try {
      await deleteStudentBookmark(token, id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove bookmark.');
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <User className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Unified Student Account Profile
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                One shared student account across Normal Mode and Audio Mode (Class 10 &amp; Class 12).
              </p>
            </div>
          </div>

          {user && (
            <Button variant="secondary" onClick={() => void logout()} disabled={authBusy}>
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign Out</span>
            </Button>
          )}
        </div>

        {(studentError || errorMessage) && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200"
          >
            {errorMessage ?? studentError}
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200"
          >
            {statusMessage}
          </div>
        )}

        {!user ? (
          <div className="space-y-5">
            <div
              role="tablist"
              aria-label="Student authentication options"
              className="inline-flex flex-wrap rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-1 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'login'}
                onClick={() => {
                  setAuthTab('login');
                  setErrorMessage(null);
                  setStatusMessage(null);
                }}
                className={`min-h-11 px-3.5 py-2 rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                  authTab === 'login'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Student Login</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'register'}
                onClick={() => {
                  setAuthTab('register');
                  setErrorMessage(null);
                  setStatusMessage(null);
                }}
                className={`min-h-11 px-3.5 py-2 rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                  authTab === 'register'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Create Student Account</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'reset'}
                onClick={() => {
                  setAuthTab('reset');
                  setErrorMessage(null);
                  setStatusMessage(null);
                }}
                className={`min-h-11 px-3.5 py-2 rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                  authTab === 'reset'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset Password</span>
              </button>
            </div>

            <form onSubmit={(e) => void handleAuthSubmit(e)} className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl">
              {authTab === 'register' && (
                <div className="md:col-span-2 space-y-1">
                  <label htmlFor="student-fullname" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Student Full Name
                  </label>
                  <input
                    id="student-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Ananya Sharma"
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className={`${authTab === 'reset' ? 'md:col-span-2' : ''} space-y-1`}>
                <label htmlFor="student-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email Address
                </label>
                <input
                  id="student-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@example.com"
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              {authTab !== 'reset' && (
                <div className="space-y-1">
                  <label htmlFor="student-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  <input
                    id="student-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="md:col-span-2 flex flex-wrap items-center gap-3 pt-1">
                <Button type="submit" variant="primary" disabled={authBusy}>
                  {authTab === 'login' ? (
                    <>
                      <LogIn className="w-4 h-4" aria-hidden="true" />
                      <span>{authBusy ? 'Signing In...' : 'Sign In with Email'}</span>
                    </>
                  ) : authTab === 'register' ? (
                    <>
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                      <span>{authBusy ? 'Creating Account...' : 'Create Student Account'}</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                      <span>{authBusy ? 'Sending...' : 'Send Password Reset Email'}</span>
                    </>
                  )}
                </Button>

                <Button type="button" variant="secondary" onClick={() => void handleGoogleSignIn()} disabled={authBusy}>
                  <span>Continue with Google</span>
                </Button>
              </div>
            </form>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Student accounts sync your Class 10 / Class 12 selection, bookmarks, study plan, and practice test scores. Admin accounts are never registered publicly.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {!user.emailVerified && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                <span>Your email is not verified yet. Verify your inbox to secure your account.</span>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void resendVerificationEmail()
                      .then(() => setStatusMessage('Verification email sent.'))
                      .catch((e: unknown) => setErrorMessage(e instanceof Error ? e.message : 'Unable to send email.'))
                  }
                >
                  Resend Verification Email
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Student Name</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {studentProfile?.fullName ?? user.displayName ?? 'Student'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Account Email</p>
                <p className="font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                  {user.email}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Synced Selection</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Class {studentProfile?.classLevel ?? selectedClass} · {studentProfile?.preferredMode ?? currentMode} mode
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" onClick={() => void handleSavePreferences()} disabled={saving}>
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{saving ? 'Saving...' : 'Save Current Class & Mode to Profile'}</span>
              </Button>
              {studentProfile && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    onSyncClass(studentProfile.classLevel);
                    onSyncBoard(studentProfile.boardId);
                    onSyncStream(studentProfile.streamId);
                    onAnnounce('Loaded cloud profile settings.', 'navigation');
                  }}
                >
                  Load Saved Cloud Settings
                </Button>
              )}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Synced Progress Records: {progress.length} chapter entries · {bookmarks.length} bookmarks · {attempts.length} test attempts
              </p>
            </div>
          </div>
        )}
      </SurfacePanel>

      {user && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Bookmarks */}
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Saved Bookmarks ({bookmarks.length})
              </h3>
            </div>
            {bookmarks.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bookmark any study note or previous year question to access it quickly across Normal and Audio modes.
              </p>
            ) : (
              <ul className="space-y-2">
                {bookmarks.map((bm) => (
                  <li
                    key={bm.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{bm.title}</p>
                      <p className="text-slate-500 dark:text-slate-400 uppercase">{bm.resourceType}</p>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => void handleRemoveBookmark(bm.id)}
                      aria-label={`Remove bookmark ${bm.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </SurfacePanel>

          {/* Study Plan */}
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Personal Study Plan ({studyPlans.length})
              </h3>
            </div>

            <form onSubmit={(e) => void handleAddStudyPlan(e)} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={planTitle}
                onChange={(e) => setPlanTitle(e.target.value)}
                placeholder="e.g. Revise Electrostatics Ch 1"
                aria-label="Study goal title"
                className="flex-1 min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="date"
                value={planDate}
                onChange={(e) => setPlanDate(e.target.value)}
                aria-label="Target study date"
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <Button type="submit" variant="primary">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add Goal</span>
              </Button>
            </form>

            {studyPlans.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add study targets for your upcoming chapters or board revision schedule.
              </p>
            ) : (
              <ul className="space-y-2">
                {studyPlans.map((plan) => (
                  <li
                    key={plan.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => void handleTogglePlan(plan)}
                      className="flex items-center gap-2 text-left cursor-pointer"
                    >
                      {plan.completed ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className={plan.completed ? 'line-through text-slate-400' : 'font-medium text-slate-900 dark:text-slate-100'}>
                        {plan.title}
                        {plan.targetDate ? ` (${plan.targetDate})` : ''}
                      </span>
                    </button>
                    <Button
                      variant="secondary"
                      onClick={() => void handleDeletePlan(plan.id)}
                      aria-label={`Delete study goal ${plan.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            {attempts.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                  <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Recent Practice Scores</span>
                </p>
                {attempts.slice(0, 4).map((att) => (
                  <div key={att.id} className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span className="truncate">{att.testTitle}</span>
                    <span className="font-mono font-semibold">{att.score}/{att.totalMarks} ({att.percentage}%)</span>
                  </div>
                ))}
              </div>
            )}
          </SurfacePanel>
        </div>
      )}
    </div>
  );
}
