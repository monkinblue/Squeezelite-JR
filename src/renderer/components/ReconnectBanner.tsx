import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw, WifiOff, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ReconnectBanner: React.FC = () => {
  const { connection, demoMode, settings, connectLms, pushToast } = useApp();
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [waking, setWaking] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const showBanner =
    !demoMode &&
    Boolean(connection.reconnecting) &&
    (connection.status === 'error' ||
      connection.status === 'connecting' ||
      connection.status === 'discovering');

  useEffect(() => {
    if (!showBanner || !connection.nextRetryAt) {
      setSecondsLeft(0);
      return;
    }
    const updateCountdown = () => {
      const diff = Math.max(0, Math.ceil((connection.nextRetryAt! - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 500);
    return () => window.clearInterval(timer);
  }, [showBanner, connection.nextRetryAt]);

  if (!showBanner) {
    return null;
  }

  const hasWolMac = Boolean(settings.wol.macAddress.trim());
  const attempt = connection.reconnectAttempt ?? 1;

  const handleRetryNow = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await connectLms();
    } finally {
      setRetrying(false);
    }
  };

  const handleWakeServer = async () => {
    if (waking || !window.squeezeliteJr) return;
    setWaking(true);
    try {
      const res = await window.squeezeliteJr.wol.send();
      pushToast({
        tone: res.ok ? 'success' : 'error',
        title: res.ok ? 'Wake-on-LAN packet sent' : 'Wake-on-LAN failed',
        detail: res.ok
          ? `Waking ${res.macAddress} — auto-reconnecting shortly`
          : res.error,
      });
    } finally {
      setWaking(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/[0.11] px-4 py-2 text-xs text-amber-100"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {connection.status === 'connecting' || connection.status === 'discovering' ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-300" aria-hidden="true" />
        ) : (
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
        )}
        <p className="truncate">
          <span className="font-semibold text-amber-200">
            Reconnecting to Lyrion Music Server
          </span>
          {connection.host ? (
            <span className="ml-1 font-mono text-[11px] text-amber-200/80">
              ({connection.host}:{connection.httpPort})
            </span>
          ) : null}
          <span className="ml-1.5 text-amber-200/80">
            · Attempt #{attempt}
            {secondsLeft > 0 ? ` · Retrying in ${secondsLeft}s` : ''}
          </span>
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {hasWolMac ? (
          <button
            type="button"
            disabled={waking}
            onClick={() => void handleWakeServer()}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/20 px-3 py-1 text-[11px] font-semibold text-amber-100 transition hover:bg-amber-400/30 disabled:opacity-50 cursor-pointer"
          >
            {waking ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Zap className="h-3 w-3" aria-hidden="true" />
            )}
            Wake Server
          </button>
        ) : null}

        <button
          type="button"
          disabled={retrying}
          onClick={() => void handleRetryNow()}
          className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-bold text-black transition hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
          Retry Now
        </button>
      </div>
    </div>
  );
};

export default ReconnectBanner;
