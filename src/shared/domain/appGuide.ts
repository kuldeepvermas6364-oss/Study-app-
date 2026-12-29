import type { AppViewRoute } from '../../components/layout/TopBar.tsx';
import type { StudentSectionId } from '../types/accessibility.ts';
import type { TestsDashboardTab } from '../../components/student/PracticeTestsSection.tsx';
import type { ProfileWorkspaceTab } from '../../components/student/StudentProfilePanel.tsx';

export const APP_GUIDE_STORAGE_KEY = 'vidyasetu_guide_seen_v1';
export const APP_GUIDE_GREETING_DELAY_MS = 1800;

export type AppGuideStepId =
  | 'welcome'
  | 'study_notes'
  | 'pyq_search'
  | 'audio_mode'
  | 'mock_tests'
  | 'ai_scanner'
  | 'planner_profile';

export type AppGuideIconKey =
  | 'hand'
  | 'book'
  | 'search'
  | 'headphones'
  | 'award'
  | 'sparkles'
  | 'calendar';

export type AppGuideAccent = 'blue' | 'indigo' | 'emerald' | 'amber' | 'teal' | 'rose' | 'slate';

export type AppGuideNavigationAction =
  | {
      kind: 'view';
      view: Extract<AppViewRoute, 'landing' | 'normal' | 'audio' | 'search' | 'pyq'>;
      label: string;
    }
  | {
      kind: 'workspace';
      mode: 'normal' | 'audio';
      section: StudentSectionId;
      practiceTab?: TestsDashboardTab;
      profileTab?: ProfileWorkspaceTab;
      label: string;
    };

export interface AppGuideStep {
  id: AppGuideStepId;
  icon: AppGuideIconKey;
  accent: AppGuideAccent;
  tabLabel: string;
  eyebrow: string;
  title: string;
  pitch: string;
  highlights: string[];
  bestFor: string;
  spokenText: string;
  action?: AppGuideNavigationAction;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const APP_GUIDE_WELCOME_PROMPT = {
  title: 'Namaste! VidyaSetu mein swagat hai',
  message:
    'Pehli baar aaye hain? Main aapko 1 minute mein dikha deta hoon ki yahan padhai ke kaun-kaun se khaas features hain.',
  primaryCta: 'Features Dekhein',
  dismissCta: 'Abhi Nahi',
} as const;

export const APP_GUIDE_STEPS: readonly AppGuideStep[] = [
  {
    id: 'welcome',
    icon: 'hand',
    accent: 'blue',
    tabLabel: 'Swagat',
    eyebrow: 'Shuruat',
    title: 'Aaiye, aapko apna study helper dikhata hoon',
    pitch:
      'Jaise kisi acchi kitab ki dukaan par koi samjha kar sahi kitab deta hai, waise hi VidyaSetu aapki Class 10 aur Class 12 board tayyari ko aasan banata hai.',
    highlights: [
      'UP Board, CBSE, BSEB aur MPBSE ke liye bilkul free resources',
      'Hindi, Hinglish aur English medium mein aasan navigation',
      'Mobile aur desktop dono par tez, saaf aur distraction-free design',
    ],
    bestFor: 'Class 10 & 12 ke sabhi board students',
    spokenText:
      'Namaste! VidyaSetu mein aapka swagat hai. Yahan Class 10 aur 12 ke UP Board, CBSE, BSEB aur MPBSE ke notes, previous year papers, mock tests aur audio learning sab kuch ek hi jagah milta hai.',
  },
  {
    id: 'study_notes',
    icon: 'book',
    accent: 'indigo',
    tabLabel: 'Notes & PDF',
    eyebrow: 'Sabse Zyada Pasand',
    title: 'Chapter Notes & Smart PDF Reader',
    pitch:
      'Sirf plain PDF nahi — yahan notes, model papers aur PDF files ko aaram se padhne ke liye marker highlight, page jump aur dark mode reader milta hai.',
    highlights: [
      'Subject aur chapter ke hisaab se saaf organized study material',
      'Built-in PDF Reader mein color highlighter aur smooth page turn',
      'Baar-baar kholne par fast loading aur offline-friendly access',
    ],
    bestFor: 'Daily revision aur exam ke pehle quick notes',
    spokenText:
      'Notes aur PDF section mein aapko chapter wise study material aur model papers milte hain. Built-in reader mein aap important lines highlight kar sakte hain aur aaram se padh sakte hain.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'study_material',
      label: 'Study Material Kholein',
    },
  },
  {
    id: 'pyq_search',
    icon: 'search',
    accent: 'amber',
    tabLabel: 'PYQ & Search',
    eyebrow: 'Exam Special',
    title: 'PYQ Bank & Smart Search',
    pitch:
      'Board exam mein kaun se sawaal baar-baar aate hain? Bas type karein jaise "UP Board 12 Hindi 2026" aur seedha sahi paper aur set nikaalein.',
    highlights: [
      'Previous Year Question Papers aur Model Papers saal ke hisaab se',
      'Hindi, English aur Hinglish teenon tarike se smart search',
      'Direct download aur clear summary table ke saath dedicated pages',
    ],
    bestFor: 'Paper pattern samajhne aur repeated questions pakadne ke liye',
    spokenText:
      'PYQ Bank aur Smart Search se aap pichle saalon ke question papers aur model papers turant dhoondh sakte hain. Hindi, Hinglish ya English kisi mein bhi search karein.',
    action: {
      kind: 'view',
      view: 'pyq',
      label: 'PYQ Bank Dekhein',
    },
  },
  {
    id: 'audio_mode',
    icon: 'headphones',
    accent: 'emerald',
    tabLabel: 'Audio Mode',
    eyebrow: 'Hands-Free Padhai',
    title: 'Audio Learning (Sun kar Yaad Karein)',
    pitch:
      'Aankhon ko aaram dena ho ya safar mein revision karna ho — chapters aur notes ko apni pasand ki speed par sun kar yaad karein.',
    highlights: [
      'Paragraph-by-paragraph playback, pause, resume aur speed control',
      'Voice command aur high-contrast accessible layout ka support',
      'Bina screen dekhe lambi revision sessions ke liye badhiya',
    ],
    bestFor: 'Revision, travel time aur visually impaired students',
    spokenText:
      'Audio Learning mode mein aap chapters aur notes ko sun kar yaad kar sakte hain. Ismein speed control, pause resume aur paragraph jump ki suvidha milti hai.',
    action: {
      kind: 'view',
      view: 'audio',
      label: 'Audio Mode Chalein',
    },
  },
  {
    id: 'mock_tests',
    icon: 'award',
    accent: 'teal',
    tabLabel: 'Mock Tests',
    eyebrow: 'Practice',
    title: 'Online Mock Tests & Instant Score',
    pitch:
      'Padhai asli tabhi pakki hoti hai jab aap khud test dein. Time ke saath mock test lagayein aur turant apna score aur sahi jawaab dekhein.',
    highlights: [
      'Timer-based practice tests bilkul exam jaisa anubhav dene ke liye',
      'Test khatam hote hi result aur weak topics ki samajh',
      'Bina kisi pressure ke jitni baar chahein practice karein',
    ],
    bestFor: 'Speed, confidence aur accuracy badhane ke liye',
    spokenText:
      'Online Mock Tests mein aap timer ke saath practice kar sakte hain aur turant apna score dekh sakte hain, jisse board exam ka dar kam hota hai.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'practice',
      practiceTab: 'available',
      label: 'Mock Test Shuru Karein',
    },
  },
  {
    id: 'ai_scanner',
    icon: 'sparkles',
    accent: 'rose',
    tabLabel: 'AI & Scanner',
    eyebrow: 'Smart Tools',
    title: 'Scan & Learn (OCR) + Vidya AI',
    pitch:
      'Kisi kitab ka sawaal atak gaya? Photo khinch kar Scan karein ya neeche right side wale Vidya AI button se aasan bhasha mein samjhein.',
    highlights: [
      'Textbook photo ya page se text nikaal kar padhne ka OCR tool',
      'English aur Hindi dono mein step-by-step doubt solving',
      'Har page se seedha khulne wala quick floating assistant',
    ],
    bestFor: 'Turant doubt clear karne aur mushkil topics samajhne ke liye',
    spokenText:
      'Scan and Learn aur Vidya AI se aap kisi bhi sawaal ki photo kheench kar ya type karke aasan bhasha mein samajh sakte hain.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'ai_teacher',
      label: 'Vidya AI Kholein',
    },
  },
  {
    id: 'planner_profile',
    icon: 'calendar',
    accent: 'slate',
    tabLabel: 'Planner & Profile',
    eyebrow: 'Aapka Space',
    title: 'Study Planner, Bookmarks & Profile',
    pitch:
      'Apne roz ke padhai goals set karein, important chapters bookmark karein, aur apni progress aur history ek hi profile mein dekhein.',
    highlights: [
      'Daily study planner aur revision schedule track karne ki suvidha',
      'Saved bookmarks, reading history aur personal dashboard',
      'Aasaan settings: Dark mode, text size aur high-contrast borders',
    ],
    bestFor: 'Lagatar consistency aur organized board tayyari',
    spokenText:
      'Study Planner aur Profile mein aap apna daily target, bookmarks, history aur accessibility settings manage kar sakte hain. Ab bejhijhak padhai shuru karein!',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'profile',
      profileTab: 'dashboard',
      label: 'Meri Profile Dekhein',
    },
  },
];

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasSeenAppGuide(storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(APP_GUIDE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markAppGuideSeen(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(APP_GUIDE_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota or private browsing errors gracefully.
  }
}

export function resetAppGuideSeen(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(APP_GUIDE_STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully.
  }
}

export interface GuideVisibilityInput {
  currentView: AppViewRoute;
  isExamRunning: boolean;
  alreadySeen: boolean;
  dismissedThisSession: boolean;
  guideOpen: boolean;
}

export function shouldShowGuideLauncher(
  currentView: AppViewRoute,
  isExamRunning: boolean
): boolean {
  if (isExamRunning) return false;
  if (currentView === 'admin' || currentView === 'admin-login') return false;
  return true;
}

export function shouldShowGuideGreeting(input: GuideVisibilityInput): boolean {
  if (input.currentView !== 'landing') return false;
  if (input.isExamRunning) return false;
  if (input.alreadySeen) return false;
  if (input.dismissedThisSession) return false;
  if (input.guideOpen) return false;
  return true;
}

export function clampGuideStepIndex(index: number, total: number = APP_GUIDE_STEPS.length): number {
  if (total <= 0) return 0;
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(total - 1, Math.floor(index)));
}

export function getNextGuideStepIndex(
  currentIndex: number,
  total: number = APP_GUIDE_STEPS.length
): number {
  return clampGuideStepIndex(currentIndex + 1, total);
}

export function getPrevGuideStepIndex(
  currentIndex: number,
  total: number = APP_GUIDE_STEPS.length
): number {
  return clampGuideStepIndex(currentIndex - 1, total);
}

export function getGuideStepById(id: AppGuideStepId): AppGuideStep | undefined {
  return APP_GUIDE_STEPS.find((step) => step.id === id);
}
