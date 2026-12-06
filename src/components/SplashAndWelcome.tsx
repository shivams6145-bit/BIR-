import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Globe2, ShieldCheck, Sun, Moon, Users, Tractor, Wrench } from 'lucide-react';
import { BrandMarkIcon, HorizontalLogo } from './BrandLogo';
import { SUPPORTED_LANGUAGES, t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';

interface SplashProps {
  onDone: () => void;
}

export function SplashScreen({ onDone }: SplashProps) {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const timer = setTimeout(onDone, prefersReduced ? 100 : 320);
    return () => clearTimeout(timer);
  }, [onDone, prefersReduced]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: prefersReduced ? 0.01 : 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0B132B] text-white px-6 overflow-hidden"
    >
      {/* Lightweight static radial Electric Blue aura (zero GPU filter animation) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(37, 99, 235, 0.32) 0%, rgba(11, 19, 43, 0.96) 58%, #070C1D 100%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center text-center max-w-md">
        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { scale: 0.78, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          transition={{ duration: prefersReduced ? 0.01 : 0.42, ease: [0.16, 1, 0.3, 1] }}
          className="p-3.5 rounded-3xl bg-white/10 border border-blue-400/30 shadow-2xl mb-6"
        >
          <BrandMarkIcon size={80} />
        </motion.div>

        <motion.h1
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReduced ? 0.01 : 0.36, delay: prefersReduced ? 0 : 0.14, ease: [0.16, 1, 0.3, 1] }}
          className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white"
        >
          BIR
        </motion.h1>

        <motion.p
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReduced ? 0.01 : 0.34, delay: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="mt-2.5 text-sm sm:text-base text-blue-200 font-medium tracking-wide"
        >
          One App. Everything You Need.
        </motion.p>

        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scaleX: 0.4 }}
          animate={{ opacity: 1, scaleX: 1 }}
          transition={{ duration: prefersReduced ? 0.01 : 0.45, delay: prefersReduced ? 0 : 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="mt-6 h-1 w-24 rounded-full bg-gradient-to-r from-blue-600 via-blue-400 to-white origin-center"
        />

        <button
          type="button"
          onClick={onDone}
          className="bir-press mt-7 min-h-[42px] px-5 py-2 rounded-xl bg-white/10 hover:bg-blue-600/40 border border-white/15 text-xs font-semibold tracking-wide text-blue-100"
        >
          Continue
        </button>
      </div>
    </motion.div>
  );
}

interface WelcomeModalProps {
  open: boolean;
  lang: string;
  theme: 'light' | 'dark';
  onChangeLang: (code: string) => void;
  onToggleTheme: () => void;
  onExplore: () => void;
  onOpenAuth: (mode: 'login' | 'register', role?: 'customer' | 'worker' | 'machine_owner') => void;
}

export function WelcomeScreenModal({
  open,
  lang,
  theme,
  onChangeLang,
  onToggleTheme,
  onExplore,
  onOpenAuth,
}: WelcomeModalProps) {
  const [selectedLang, setSelectedLang] = useState(lang);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-white dark:bg-[#0B132B] text-slate-900 dark:text-slate-100 bir-animate-in">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-10 min-h-screen flex flex-col justify-between gap-8">
        <div className="flex items-center justify-between gap-4">
          <HorizontalLogo />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              className="bir-press min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle Light or Dark Theme"
            >
              {theme === 'dark' ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-blue-600" />}
            </button>
            <button
              type="button"
              onClick={onExplore}
              className="bir-press min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-900"
            >
              Skip
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
              <ShieldCheck className="w-4 h-4" />
              <span>Verified Rural &amp; Urban Service Network</span>
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-balance">
              {t('welcomeTitle', selectedLang)}
            </h2>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              {t('welcomeSubtitle', selectedLang)}
            </p>

            <div className="grid sm:grid-cols-3 gap-3 pt-2">
              <button
                type="button"
                onClick={() => onOpenAuth('register', 'customer')}
                className="bir-press bir-card-hover text-left p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-blue-600"
              >
                <Users className="w-5 h-5 text-blue-600 dark:text-blue-400 mb-2" />
                <div className="font-semibold text-sm">Customer</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Book workers &amp; machines</div>
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('register', 'worker')}
                className="bir-press bir-card-hover text-left p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-blue-600"
              >
                <Wrench className="w-5 h-5 text-blue-600 dark:text-blue-400 mb-2" />
                <div className="font-semibold text-sm">Service Worker</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Receive jobs &amp; earn</div>
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('register', 'machine_owner')}
                className="bir-press bir-card-hover text-left p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-blue-600"
              >
                <Tractor className="w-5 h-5 text-blue-600 dark:text-blue-400 mb-2" />
                <div className="font-semibold text-sm">Machine Owner</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Rent Tractor, JCB &amp; more</div>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onExplore}
                className="bir-press min-h-[48px] px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm inline-flex items-center gap-2 shadow-sm"
              >
                <span>{t('continueExplore', selectedLang)}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="bir-press min-h-[48px] px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-900 font-semibold text-sm"
              >
                {t('signIn', selectedLang)}
              </button>
              <PWAInstallButton variant="pill" className="min-h-[48px] px-5 py-3 text-sm" />
            </div>
          </div>

          <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5">
            <div className="flex items-center gap-2 mb-3">
              <Globe2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display font-bold text-base">{t('chooseLanguage', selectedLang)}</h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2 max-h-[320px] overflow-y-auto pr-1">
              {SUPPORTED_LANGUAGES.map((l) => {
                const active = selectedLang === l.code;
                return (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => {
                      setSelectedLang(l.code);
                      onChangeLang(l.code);
                    }}
                    className={`bir-press min-h-[44px] px-3 py-2 rounded-xl border text-left ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-blue-500 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="text-sm font-semibold leading-tight">{l.nativeName}</div>
                    <div className={`text-[11px] ${active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                      {l.name}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>BIR · {t('tagline', selectedLang)}</span>
          <span>Android · iOS · Web Platform</span>
        </div>
      </div>
    </div>
  );
}
