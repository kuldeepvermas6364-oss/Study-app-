import {
  BookOpen,
  Calendar,
  CheckSquare,
  Contact,
  Database,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FormInput,
  Flame,
  KeyRound,
  Mail,
  MapPin,
  MessageSquare,
  MousePointerClick,
  Presentation,
  StickyNote,
  Video,
} from 'lucide-react';
import type {
  IntegrationConnectionStatus,
  IntegrationHealthStatus,
  IntegrationId,
} from '../../../shared/types/integrations.ts';

export function IntegrationIcon({
  id,
  className = 'w-5 h-5',
}: {
  id: IntegrationId;
  className?: string;
}) {
  switch (id) {
    case 'firebase':
      return <Flame className={className} aria-hidden="true" />;
    case 'cloud_sql':
      return <Database className={className} aria-hidden="true" />;
    case 'oauth':
      return <KeyRound className={className} aria-hidden="true" />;
    case 'google_drive':
      return <FolderOpen className={className} aria-hidden="true" />;
    case 'google_picker':
      return <MousePointerClick className={className} aria-hidden="true" />;
    case 'google_docs':
      return <FileText className={className} aria-hidden="true" />;
    case 'google_sheets':
      return <FileSpreadsheet className={className} aria-hidden="true" />;
    case 'google_slides':
      return <Presentation className={className} aria-hidden="true" />;
    case 'google_keep':
      return <StickyNote className={className} aria-hidden="true" />;
    case 'google_tasks':
      return <CheckSquare className={className} aria-hidden="true" />;
    case 'gmail':
      return <Mail className={className} aria-hidden="true" />;
    case 'google_chat':
      return <MessageSquare className={className} aria-hidden="true" />;
    case 'google_meet':
      return <Video className={className} aria-hidden="true" />;
    case 'contacts':
      return <Contact className={className} aria-hidden="true" />;
    case 'google_classroom':
      return <BookOpen className={className} aria-hidden="true" />;
    case 'google_forms':
      return <FormInput className={className} aria-hidden="true" />;
    case 'google_calendar':
      return <Calendar className={className} aria-hidden="true" />;
    case 'google_maps':
      return <MapPin className={className} aria-hidden="true" />;
  }
}

export function getConnectionStatusMeta(status: IntegrationConnectionStatus): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'actively_used':
      return {
        label: 'Actively Used',
        classes: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'connected':
      return {
        label: 'Connected',
        classes: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'authorized':
      return {
        label: 'Authorized',
        classes: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
      };
    case 'configured':
      return {
        label: 'Configured',
        classes: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
      };
    case 'available':
      return {
        label: 'Available',
        classes: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      };
    case 'error':
      return {
        label: 'Error',
        classes: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
      };
    case 'disabled':
      return {
        label: 'Disabled',
        classes: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:border-slate-800',
      };
  }
}

export function getHealthStatusMeta(status: IntegrationHealthStatus): {
  label: string;
  dotColor: string;
  textColor: string;
} {
  switch (status) {
    case 'healthy':
      return {
        label: 'Healthy',
        dotColor: 'bg-emerald-500',
        textColor: 'text-emerald-700 dark:text-emerald-400',
      };
    case 'connected':
      return {
        label: 'Ready / Connected',
        dotColor: 'bg-blue-500',
        textColor: 'text-blue-700 dark:text-blue-400',
      };
    case 'requires_authorization':
      return {
        label: 'Needs Auth',
        dotColor: 'bg-amber-500',
        textColor: 'text-amber-700 dark:text-amber-400',
      };
    case 'warning':
      return {
        label: 'Warning',
        dotColor: 'bg-amber-500',
        textColor: 'text-amber-700 dark:text-amber-400',
      };
    case 'error':
      return {
        label: 'Error',
        dotColor: 'bg-red-500',
        textColor: 'text-red-700 dark:text-red-400',
      };
    case 'disabled':
      return {
        label: 'Disabled',
        dotColor: 'bg-slate-400',
        textColor: 'text-slate-500 dark:text-slate-400',
      };
  }
}
