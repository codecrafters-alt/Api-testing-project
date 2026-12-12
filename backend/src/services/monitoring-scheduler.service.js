import Monitor from "../model/monitor.model.js";
import { monitorService } from "./monitor.service.js";

export function createMonitoringScheduler({
  service = monitorService,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  onError = () => console.error("Scheduled monitor check failed"),
  now = () => Date.now(),
} = {}) {
  const timers = new Map();
  const running = new Map();
  let started = false;

  function clearScheduled(monitorId) {
    const timer = timers.get(String(monitorId));
    if (timer) clearTimer(timer);
    timers.delete(String(monitorId));
  }

  function scheduleMonitor(monitor, delayMs = 0) {
    const id = String(monitor?._id ?? monitor?.id ?? "");
    if (!id || !monitor.active || !started) return;

    clearScheduled(id);
    const timer = setTimer(() => {
      timers.delete(id);
      return runMonitor(id, monitor.intervalSeconds);
    }, Math.max(0, delayMs));
    timer?.unref?.();
    timers.set(id, timer);
  }

  async function runMonitor(id, intervalSeconds) {
    if (!started) return;
    if (running.has(id)) {
      scheduleMonitor({ _id: id, active: true, intervalSeconds }, intervalSeconds * 1000);
      return;
    }

    const controller = new AbortController();
    running.set(id, controller);
    const startedAt = now();
    try {
      await service.runCheck(id, { signal: controller.signal });
    } catch {
      onError();
    } finally {
      if (running.get(id) === controller) running.delete(id);
      if (started && !controller.signal.aborted && !timers.has(id)) {
        try {
          const monitor = await service.findActiveById(id);
          if (monitor) {
            const delay = Math.max(
              0,
              monitor.intervalSeconds * 1000 - (now() - startedAt),
            );
            scheduleMonitor(monitor, delay);
          }
        } catch {
          onError();
        }
      }
    }
  }

  return {
    async start() {
      if (started) return;
      started = true;
      try {
        const monitors = await service.findActive();
        for (const monitor of monitors) scheduleMonitor(monitor);
      } catch (error) {
        started = false;
        throw error;
      }
    },

    scheduleMonitor,

    unscheduleMonitor(monitorId) {
      const id = String(monitorId);
      clearScheduled(id);
      running.get(id)?.abort();
      running.delete(id);
    },

    stop() {
      started = false;
      for (const timer of timers.values()) clearTimer(timer);
      timers.clear();
      for (const controller of running.values()) controller.abort();
      running.clear();
    },

    getScheduledCount() {
      return timers.size;
    },

    getRunningCount() {
      return running.size;
    },
  };
}

export const monitoringScheduler = createMonitoringScheduler({
  service: monitorService,
});
