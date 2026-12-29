import type { AppViewRoute } from '../../components/layout/TopBar.tsx';
import type { TestsDashboardTab } from '../../components/student/PracticeTestsSection.tsx';
import type { ProfileWorkspaceTab } from '../../components/student/StudentProfilePanel.tsx';
import type { StudentSectionId } from '../types/accessibility.ts';

export const APP_GUIDE_STORAGE_KEY = 'vidyasetu_guide_seen_v1';
export const APP_GUIDE_GREETING_DELAY_MS = 1800;

export type AppGuideStepId =
  | 'search_bar'
  | 'normal_learning'
  | 'pyq_search'
  | 'ai_assistant'
  | 'scan_learn'
  | 'mock_tests'
  | 'track_progress'
  | 'study_menu'
  | 'profile_menu'
  | 'floating_ai';

export type AppGuideTargetId =
  | 'search-bar'
  | 'tile-normal'
  | 'tile-pyq'
  | 'tile-ai'
  | 'tile-scanner'
  | 'tile-tests'
  | 'tile-progress'
  | 'nav-study'
  | 'nav-profile'
  | 'floating-ai';

export type AppGuideIconKey =
  | 'search'
  | 'book'
  | 'file'
  | 'sparkles'
  | 'camera'
  | 'award'
  | 'chart'
  | 'menu'
  | 'user'
  | 'bot';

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
  targetId: AppGuideTargetId;
  /** Route that contains this spotlight target. Tour navigates here automatically. */
  route: 'landing' | 'any';
  icon: AppGuideIconKey;
  accent: AppGuideAccent;
  tabLabel: string;
  eyebrow: string;
  title: string;
  /** Short explanation of what this real button/card does. */
  whatItDoes: string;
  /** Practical step-by-step instructions for how to use it. */
  howToUse: string[];
  spokenText: string;
  action?: AppGuideNavigationAction;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const APP_GUIDE_WELCOME_PROMPT = {
  title: 'Namaste! Live Tour Karein?',
  message:
    'Main aapki screen par chalkar dikhata hoon — kaun sa button kya kaam karta hai aur kaise use karte hain.',
  primaryCta: 'Tour Shuru Karein',
  dismissCta: 'Abhi Nahi',
} as const;

export const APP_GUIDE_STEPS: readonly AppGuideStep[] = [
  {
    id: 'search_bar',
    targetId: 'search-bar',
    route: 'landing',
    icon: 'search',
    accent: 'blue',
    tabLabel: 'Search',
    eyebrow: 'Screen Guide · Search Bar',
    title: 'Smart Search Bar',
    whatItDoes:
      'Yahan se aap seedha koi bhi UP Board, CBSE, BSEB ya MPBSE ka PYQ, Model Paper aur Notes dhoondh sakte hain.',
    howToUse: [
      'Box par click karte hi trending papers dikhai denge.',
      'Hindi, Hinglish ya English mein likhein jaise "12 Hindi 2026" aur Search dabayein.',
    ],
    spokenText:
      'Ye upar wala Smart Search Bar hai. Is par click karte hi trending papers dikhte hain, aur aap Hindi ya English mein likhkar koi bhi paper turant khoj sakte hain.',
    action: {
      kind: 'view',
      view: 'search',
      label: 'Search Kholein',
    },
  },
  {
    id: 'normal_learning',
    targetId: 'tile-normal',
    route: 'landing',
    icon: 'book',
    accent: 'blue',
    tabLabel: 'Normal',
    eyebrow: 'Screen Guide · Padhai',
    title: 'Normal Learning (Notes & PDF)',
    whatItDoes:
      'Yahan sabhi Class 10 aur 12 ke subjects, chapter notes aur smart PDF reader ek saaf jagah milte hain.',
    howToUse: [
      'Is blue card par tap karein aur apna subject chunein.',
      'PDF kholkar highlighter marker se important lines mark karein.',
    ],
    spokenText:
      'Ye Normal Learning card hai. Yahan se aap apne subject ke chapter notes aur smart PDF reader khol sakte hain.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'study_material',
      label: 'Study Material',
    },
  },
  {
    id: 'pyq_search',
    targetId: 'tile-pyq',
    route: 'landing',
    icon: 'file',
    accent: 'indigo',
    tabLabel: 'PYQ',
    eyebrow: 'Screen Guide · Papers',
    title: 'PYQ & Paper Bank',
    whatItDoes:
      'Pichle saalon ke board question papers aur model papers year-wise dekhne aur download karne ke liye.',
    howToUse: [
      'Is purple card ko kholein aur Board, Class aur Year filter chunein.',
      'Paper ke andar direct PDF view aur download button milega.',
    ],
    spokenText:
      'Ye PYQ and Search card hai. Yahan se pichle saalon ke board question papers aur model papers saal ke hisaab se mil jaate hain.',
    action: {
      kind: 'view',
      view: 'pyq',
      label: 'PYQ Bank',
    },
  },
  {
    id: 'ai_assistant',
    targetId: 'tile-ai',
    route: 'landing',
    icon: 'sparkles',
    accent: 'emerald',
    tabLabel: 'AI Teacher',
    eyebrow: 'Screen Guide · Doubts',
    title: 'AI Study Assistant',
    whatItDoes:
      'Kisi mushkil sawaal ya topic ko step-by-step aasan Hindi ya English mein samajhne ke liye.',
    howToUse: [
      'Apna doubt type karein, bol kar puchhein ya copy/kitab ki photo jodein.',
      'Answer ko aap "Listen" button dabakar sun bhi sakte hain.',
    ],
    spokenText:
      'Ye AI Study Assistant hai. Yahan aap koi bhi sawaal likhkar, bolkar ya photo bhejkar aasan bhasha mein samajh sakte hain.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'ai_teacher',
      label: 'AI Kholein',
    },
  },
  {
    id: 'scan_learn',
    targetId: 'tile-scanner',
    route: 'landing',
    icon: 'camera',
    accent: 'amber',
    tabLabel: 'Scanner',
    eyebrow: 'Screen Guide · Camera',
    title: 'Scan & Learn (OCR)',
    whatItDoes:
      'Kitab ya notebook ke page ki photo kheench kar uska text nikaalne aur padhne ke liye.',
    howToUse: [
      'Camera ya gallery se clear photo select karein.',
      'Text extract hote hi use padhein, save karein ya AI se samjhein.',
    ],
    spokenText:
      'Ye Scan and Learn tool hai. Isse aap kitab ke page ki photo kheench kar text nikaal sakte hain aur turant padh sakte hain.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'scanner',
      label: 'Scanner Kholein',
    },
  },
  {
    id: 'mock_tests',
    targetId: 'tile-tests',
    route: 'landing',
    icon: 'award',
    accent: 'teal',
    tabLabel: 'Tests',
    eyebrow: 'Screen Guide · Practice',
    title: 'Online Mock Tests',
    whatItDoes:
      'Asli exam jaisi practice — timer ke saath questions solve karke apni tayyari jaanchein.',
    howToUse: [
      'Available test chunein aur Start Test dabayein.',
      'Submit karte hi instant score aur sahi answers dekhein.',
    ],
    spokenText:
      'Ye Mock Tests card hai. Yahan timer ke saath practice test dekar aap turant apna score check kar sakte hain.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'practice',
      practiceTab: 'available',
      label: 'Test Dekhein',
    },
  },
  {
    id: 'track_progress',
    targetId: 'tile-progress',
    route: 'landing',
    icon: 'chart',
    accent: 'rose',
    tabLabel: 'Progress',
    eyebrow: 'Screen Guide · Report',
    title: 'Track Progress',
    whatItDoes:
      'Aapne kitne mock tests diye, kis subject mein achha score hai aur kahan mehnat chahiye — sab yahan dikhta hai.',
    howToUse: [
      'Is pink card par click karke apna analytics report kholein.',
      'Weak topics dekhkar unka revision plan bana lein.',
    ],
    spokenText:
      'Ye Track Progress card hai. Yahan aap apni exam tayyari aur mock test scores ka poora record dekh sakte hain.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'practice',
      practiceTab: 'analytics',
      label: 'Analytics',
    },
  },
  {
    id: 'study_menu',
    targetId: 'nav-study',
    route: 'any',
    icon: 'menu',
    accent: 'indigo',
    tabLabel: 'Study Menu',
    eyebrow: 'Screen Guide · Bottom Menu',
    title: 'Study Menu (Notes, Audio & Planner)',
    whatItDoes:
      'Neeche is button mein Study Material, Audio Learning aur Daily Study Planner ek hi jagah milte hain.',
    howToUse: [
      'Kisi bhi page se neeche "Study" par tap karein.',
      'Khule hue menu se Study Material, PYQ Search ya Planner chunein.',
    ],
    spokenText:
      'Neeche wala ye Study button aapka shortcut menu hai. Ismein Study Material, Audio Mode aur Study Planner ek saath milte hain.',
    action: {
      kind: 'view',
      view: 'audio',
      label: 'Audio Mode',
    },
  },
  {
    id: 'profile_menu',
    targetId: 'nav-profile',
    route: 'any',
    icon: 'user',
    accent: 'slate',
    tabLabel: 'Profile',
    eyebrow: 'Screen Guide · Aapka Khata',
    title: 'Profile, Bookmarks & Settings',
    whatItDoes:
      'Aapka login dashboard, saved bookmarks, reading history, rewards aur accessibility settings yahan rehti hain.',
    howToUse: [
      'Neeche right corner mein "प्रोफाइल" par tap karein.',
      'Yahan se bookmarks, history aur dark mode / text size badal sakte hain.',
    ],
    spokenText:
      'Ye Profile button hai. Yahan se aap apne bookmarks, history, daily rewards aur display settings manage kar sakte hain.',
    action: {
      kind: 'workspace',
      mode: 'normal',
      section: 'profile',
      profileTab: 'dashboard',
      label: 'Profile Kholein',
    },
  },
  {
    id: 'floating_ai',
    targetId: 'floating-ai',
    route: 'any',
    icon: 'bot',
    accent: 'blue',
    tabLabel: 'Quick AI',
    eyebrow: 'Screen Guide · Har Page Par',
    title: 'Quick Floating Vidya AI',
    whatItDoes:
      'Yeh chhota button har page par aapke saath rehta hai — padhte-padhte bina page chhode doubt puchhne ke liye.',
    howToUse: [
      'Is gol sparkle button par tap karke instant chat panel kholein.',
      'Chahein to ise drag karke screen par kahin bhi rakh sakte hain.',
    ],
    spokenText:
      'Ye bottom-right wala Quick Vidya AI button hai. Padhte waqt bina page chhode turant doubt puchhne ke liye ise tap karein. Tour poora hua, shubh tayyari!',
  },
];

export interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface CoachmarkLayout {
  placement: 'above' | 'below' | 'center';
  top: number;
  left: number;
  width: number;
  /** X position of the pointer triangle relative to the card's left edge. */
  arrowLeft: number;
}

/**
 * Computes a collision-safe coachmark card position anchored above or below the
 * highlighted DOM element while avoiding the viewport edges and mobile bottom bar.
 */
export function computeCoachmarkLayout(
  targetRect: SpotlightRect | null,
  viewportWidth: number,
  viewportHeight: number,
  cardHeight = 250,
  bottomReserved = 82
): CoachmarkLayout {
  const sideMargin = 12;
  const topMargin = 12;
  const gap = 14;
  const maxCardWidth = 360;
  const width = Math.max(240, Math.min(maxCardWidth, viewportWidth - sideMargin * 2));

  if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) {
    return {
      placement: 'center',
      top: Math.max(topMargin, Math.round((viewportHeight - cardHeight) / 2)),
      left: Math.round((viewportWidth - width) / 2),
      width,
      arrowLeft: Math.round(width / 2),
    };
  }

  const targetCenterX = targetRect.left + targetRect.width / 2;
  const rawLeft = targetCenterX - width / 2;
  const left = Math.max(sideMargin, Math.min(viewportWidth - width - sideMargin, Math.round(rawLeft)));
  const arrowLeft = Math.max(20, Math.min(width - 20, Math.round(targetCenterX - left)));

  const spaceBelow = viewportHeight - bottomReserved - (targetRect.top + targetRect.height);
  const spaceAbove = targetRect.top - topMargin;

  let placement: 'above' | 'below';
  let top: number;

  if (spaceBelow >= cardHeight + gap || spaceBelow >= spaceAbove) {
    placement = 'below';
    const ideal = targetRect.top + targetRect.height + gap;
    const maxTop = viewportHeight - bottomReserved - cardHeight;
    top = Math.max(topMargin, Math.min(Math.max(topMargin, maxTop), Math.round(ideal)));
  } else {
    placement = 'above';
    const ideal = targetRect.top - cardHeight - gap;
    top = Math.max(topMargin, Math.round(ideal));
  }

  return { placement, top, left, width, arrowLeft };
}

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
  isExamRunning: boolean,
  alreadySeen: boolean = false
): boolean {
  if (alreadySeen) return false;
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
