import React from 'react';
import { Bell, CheckCheck, X } from 'lucide-react';
import { NotificationItem } from '../types';

interface NotificationsDrawerProps {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onMarkAllRead: () => void;
  onNavigateTab: (tab: string) => void;
}

export function NotificationsDrawer({
  open,
  notifications,
  onClose,
  onMarkAllRead,
  onNavigateTab,
}: NotificationsDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
      <div className="bir-drawer-in w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-blue-800 dark:text-blue-400" />
            <h2 className="font-display font-bold text-base">Notifications</h2>
          </div>
          <div className="flex items-center gap-2">
            {notifications.some((n) => n.is_read === 0) && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close notifications"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {notifications.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No notifications yet. Booking updates, payment confirmations, and announcements will appear here in real time.
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  onNavigateTab(n.link_tab || 'bookings');
                  onClose();
                }}
                className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                  n.is_read === 0 ? 'bg-blue-50/60 dark:bg-blue-950/20' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-slate-900 dark:text-white">{n.title}</span>
                  <span className="text-[11px] text-slate-400 font-mono-num shrink-0">
                    {new Date(n.created_at).toLocaleDateString('en-IN')}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{n.body}</p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
