import type { TimerPort } from '../../ports';

export function createBrowserTimerPort(): TimerPort {
  return {
    every(intervalMs, callback) {
      const timer = window.setInterval(callback, intervalMs);
      return () => window.clearInterval(timer);
    },
    after(delayMs, callback) {
      const timer = window.setTimeout(callback, delayMs);
      return () => window.clearTimeout(timer);
    },
    onFrame(callback) {
      let active = true;
      let frame = 0;
      const run = () => {
        if (!active) return;
        callback();
        if (active) frame = window.requestAnimationFrame(run);
      };
      frame = window.requestAnimationFrame(run);
      return () => {
        if (!active) return;
        active = false;
        window.cancelAnimationFrame(frame);
      };
    },
  };
}
