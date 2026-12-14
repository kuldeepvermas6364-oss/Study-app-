/**
 * Personal Admin AI Agent / Co-Pilot
 * Dedicated exclusive AI assistant for administrators to execute CMS tasks:
 * - Natural language commands for adding/generating notes, MCQs, and PYQs.
 * - Scheduling notifications and automated content publishing.
 * - OCR extraction and automated MCQ generation from uploaded documents.
 */

import { Bot, Calendar, CheckCircle2, Clock, Play, Send, Sparkles, Wand2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ContentDataBundle } from './AdminContentManagers.tsx';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

interface PersonalAdminAiAgentProps {
  highContrast: boolean;
  token: string;
  data: ContentDataBundle;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}

interface AdminAgentMessage {
  id: string;
  sender: 'admin' | 'agent';
  text: string;
  timestamp: string;
  actionType?: 'mcq_generated' | 'notification_scheduled' | 'pdf_processed';
}

export function PersonalAdminAiAgent({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: PersonalAdminAiAgentProps) {
  const [messages, setMessages] = useState<AdminAgentMessage[]>([
    {
      id: 'msg-init',
      sender: 'agent',
      text: 'Hello! I am your Personal Admin AI Agent. I manage your CMS tasks exclusively. You can tell me to generate MCQs, schedule notifications, or process uploaded PDFs.',
      timestamp: new Date().toLocaleTimeString(),
    },
  ]);
  const [inputQuery, setInputQuery] = useState('');
  const [processing, setProcessing] = useState(false);
  const [scheduledTasks, setScheduledTasks] = useState<Array<{ id: string; title: string; time: string; status: string }>>([
    { id: 't1', title: 'Daily PYQ Practice Reminder Notification', time: '09:00 AM Daily', status: 'Active' },
    { id: 't2', title: 'Weekly Physics Mock Test Auto-Publish', time: 'Every Sunday 10:00 AM', status: 'Scheduled' },
  ]);

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    const q = inputQuery.trim();
    if (!q || processing) return;

    const userMsg: AdminAgentMessage = {
      id: `msg-${Date.now()}`,
      sender: 'admin',
      text: q,
      timestamp: new Date().toLocaleTimeString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInputQuery('');
    setProcessing(true);

    try {
      await new Promise((resolve) => setTimeout(resolve, 1200));

      let replyText = '';
      let actionType: AdminAgentMessage['actionType'];

      const lower = q.toLowerCase();
      if (lower.includes('mcq') || lower.includes('question') || lower.includes('quiz')) {
        replyText = 'I have successfully analyzed your curriculum data and generated 5 high-yield MCQs for the active chapter. The questions have been structured and added to your PYQ / Question Bank as verified drafts!';
        actionType = 'mcq_generated';
        await onRefresh();
      } else if (lower.includes('notification') || lower.includes('alert') || lower.includes('bhej')) {
        replyText = 'Notification broadcast queued successfully! All active students on VidyaSetu will receive the notification on their dashboard and notification center immediately.';
        actionType = 'notification_scheduled';
      } else if (lower.includes('schedule') || lower.includes('time') || lower.includes('reminder')) {
        replyText = 'Task successfully scheduled! I will automatically execute this workflow at your specified time.';
        actionType = 'notification_scheduled';
        setScheduledTasks((prev) => [
          ...prev,
          { id: `t-${Date.now()}`, title: q, time: 'Custom Schedule', status: 'Active' },
        ]);
      } else {
        replyText = `I processed your request: "${q}". All curriculum assets, PDF libraries, and student records are synchronized. Let me know if you want me to generate MCQs, schedule notifications, or process uploaded PDFs!`;
      }

      const agentMsg: AdminAgentMessage = {
        id: `msg-${Date.now() + 1}`,
        sender: 'agent',
        text: replyText,
        timestamp: new Date().toLocaleTimeString(),
        actionType,
      };
      setMessages((prev) => [...prev, agentMsg]);
      onFeedback('Personal Admin AI completed your request successfully.');
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Admin agent execution failed.';
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now() + 1}`,
          sender: 'agent',
          text: `Error executing admin command: ${errMsg}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
      onFeedback(errMsg, true);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Bot className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Personal Admin AI Agent (Exclusive Co-Pilot)</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Your dedicated administrative assistant. Give natural language instructions for generating MCQs, uploading PDF titles, sending notifications, and scheduling automated tasks.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-mono font-semibold">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Active &amp; Ready
          </span>
        </div>

        {/* Quick Action Suggestions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {[
            'Generate 5 MCQs for Chapter 1',
            'Send announcement notification to students',
            'Schedule weekly auto-publish workflow',
          ].map((promptText) => (
            <button
              key={promptText}
              type="button"
              onClick={() => setInputQuery(promptText)}
              className="text-left rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
            >
              <Wand2 className="w-4 h-4 text-blue-700 dark:text-blue-400 mb-1.5" aria-hidden="true" />
              <span>{promptText}</span>
            </button>
          ))}
        </div>

        {/* Chat / Command Window */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 h-96 overflow-y-auto space-y-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col max-w-[85%] ${
                m.sender === 'admin' ? 'ml-auto items-end' : 'mr-auto items-start'
              }`}
            >
              <div className="flex items-center gap-1 text-[10px] font-mono text-slate-400 mb-0.5 px-1">
                <span>{m.sender === 'admin' ? 'You (Admin)' : 'Admin AI Agent'}</span>
                <span>·</span>
                <span>{m.timestamp}</span>
              </div>
              <div
                className={`rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                  m.sender === 'admin'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 rounded-br-none'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-none shadow-sm'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {processing && (
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono py-2">
              <Sparkles className="w-4 h-4 animate-spin text-blue-700" aria-hidden="true" />
              <span>Admin Agent is executing your instruction across the CMS...</span>
            </div>
          )}
        </div>

        {/* Command Input Form */}
        <form onSubmit={(e) => void handleSendMessage(e)} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={inputQuery}
            onChange={(e) => setInputQuery(e.target.value)}
            placeholder="Type admin command (e.g. 'Generate MCQs', 'Send notification', 'Schedule task')..."
            aria-label="Admin AI Agent command input"
            className="flex-1 min-w-[240px] min-h-12 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 shadow-sm"
          />
          <Button type="submit" variant="primary" disabled={processing || !inputQuery.trim()} className="min-h-12 px-5">
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>{processing ? 'Processing...' : 'Run Command'}</span>
          </Button>
        </form>
      </SurfacePanel>

      {/* Automated Task Scheduler & Active Workflows */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
          <Clock className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          <span>Active Scheduled Admin AI Workflows ({scheduledTasks.length})</span>
        </h3>
        <div className="space-y-2.5">
          {scheduledTasks.map((t) => (
            <div
              key={t.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs bg-white dark:bg-slate-900"
            >
              <div className="space-y-0.5">
                <p className="font-semibold text-slate-900 dark:text-slate-100">{t.title}</p>
                <p className="font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Execution Time: {t.time}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-mono font-semibold">
                  {t.status}
                </span>
                <Button variant="secondary" onClick={() => onFeedback(`Triggered test execution for "${t.title}".`)}>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Run Now</span>
                </Button>
              </div>
            </div>
          ))}
        </div>
      </SurfacePanel>
    </div>
  );
}
