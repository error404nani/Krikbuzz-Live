import { useCallback, useEffect, useState } from 'react';
import type { BallEvent } from '../types';

async function dispatchOsNotification(title: string, options: NotificationOptions) {
  // Prefer ServiceWorkerRegistration.showNotification() for maximum Chrome/Edge/Android PWA compatibility
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch (err) {
    console.warn('[WicketAlerts] SW showNotification failed, falling back:', err);
  }

  try {
    const n = new Notification(title, options);
    n.onerror = (e) => console.warn('[WicketAlerts] Notification error:', e);
    return true;
  } catch (err) {
    console.warn('[WicketAlerts] Notification constructor failed:', err);
    return false;
  }
}

export function useWicketNotifications() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (!supported) return false;
    try {
      return (
        localStorage.getItem('krikbuzz_wicket_alerts') === 'true' &&
        Notification.permission === 'granted'
      );
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (supported && Notification.permission !== 'granted' && enabled) {
      setEnabled(false);
    }
  }, [supported, enabled]);

  const toggle = useCallback(async () => {
    if (!supported) return;
    if (enabled) {
      setEnabled(false);
      try {
        localStorage.setItem('krikbuzz_wicket_alerts', 'false');
      } catch {}
      return;
    }
    const perm =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    const ok = perm === 'granted';
    setEnabled(ok);
    try {
      localStorage.setItem('krikbuzz_wicket_alerts', String(ok));
    } catch {}

    // Fire an immediate confirmation notification so the user knows alerts work
    if (ok) {
      await dispatchOsNotification('Krikbuzz Live — Wicket Alerts On', {
        body: 'You will get a live alert whenever a wicket falls!',
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: 'krikbuzz-alerts-enabled',
      });
    } else if (perm === 'denied') {
      alert('Notifications are blocked in your browser site settings for localhost. Click the tune/lock icon in the address bar and set Notifications to Allow.');
    }
  }, [supported, enabled]);

  const notifyWicket = useCallback(
    (ball: BallEvent) => {
      if (!supported || !enabled || Notification.permission !== 'granted') return;
      void dispatchOsNotification(`WICKET! ${ball.dismissedBatter || ball.batsman} is out`, {
        body: `${ball.wicketType || 'Out'} b ${ball.bowler} • Over ${ball.over - 1}.${ball.ballInOver}`,
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: `wicket-${ball.seq}`,
        requireInteraction: false,
      });
    },
    [supported, enabled]
  );

  return { supported, enabled, toggle, notifyWicket };
}
