import React, { useState } from 'react';
import { Check, Copy, Download, Share2, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { BrandMarkIcon } from './BrandLogo';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card' | 'pill';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  // Suppress floating/header install prompts when already running in standalone mode
  if (isInstalled && variant !== 'card') {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const guideModal = showGuide && (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bir-modal-in w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandMarkIcon size={44} />
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Install BIR App
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Android · iPhone / iPad · Desktop
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            aria-label="Close install instructions"
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-slate-700 dark:text-slate-200 space-y-2">
            <div className="font-semibold flex items-center gap-1.5 text-blue-900 dark:text-blue-300">
              <Share2 className="w-4 h-4" /> Install on iPhone / iPad (Safari)
            </div>
            <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
              <li>
                Tap the <strong>Share</strong> button in the Safari toolbar.
              </li>
              <li>
                Scroll down and tap <strong>Add to Home Screen</strong>.
              </li>
              <li>
                Tap <strong>Add</strong> to launch the app directly from your home screen.
              </li>
            </ol>
          </div>
        ) : (
          <div className="space-y-3 text-xs text-slate-700 dark:text-slate-200">
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-1.5">
              <div className="font-semibold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                <Smartphone className="w-4 h-4" /> Android (Chrome / Edge)
              </div>
              <p className="leading-relaxed">
                Open this app URL in mobile Chrome, tap the browser menu (<strong>⋮</strong>), and choose{' '}
                <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Desktop (Chrome / Edge)
              </div>
              <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                Open the app in a full browser tab (outside preview frames) and click the{' '}
                <strong>Install</strong> icon in the right side of the address bar.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={typeof window !== 'undefined' ? window.location.origin : '/'}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Open in Browser</span>
              </a>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'URL Copied' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-800 hover:bg-blue-900 text-white font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (variant === 'card') {
    return (
      <>
        <div className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 ${className}`}>
          <div className="flex items-center gap-3.5">
            <BrandMarkIcon size={42} />
            <div>
              <div className="font-display font-bold text-base">Install Mobile & Desktop App</div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isInstalled
                  ? 'Installed and running in standalone app mode.'
                  : 'Download as a fast, offline-ready app for Android, iOS, and Desktop.'}
              </p>
            </div>
          </div>
          {!isInstalled && (
            <button
              type="button"
              onClick={handleClick}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{isIOS ? 'Install on iOS' : 'Download / Install App'}</span>
            </button>
          )}
        </div>
        {guideModal}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm transition-colors ${className}`}
        aria-label="Install App"
      >
        <Download className="w-3.5 h-3.5" />
        <span className={variant === 'header' ? 'hidden sm:inline' : ''}>
          {isIOS ? 'Install' : 'Install App'}
        </span>
      </button>
      {guideModal}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Cached data is being used.</span>
    </div>
  );
};
