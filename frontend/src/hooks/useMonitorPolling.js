import { useCallback, useEffect, useRef, useState } from "react";

const MAX_BACKOFF_MS = 5 * 60 * 1000;

function readRetryAfterMs(error) {
  const headers = error?.response?.headers;
  const value = headers?.get?.("retry-after") ?? headers?.["retry-after"];
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return Math.max(1000, seconds * 1000);
  }

  const retryAt = Date.parse(value);
  return Number.isNaN(retryAt) ? null : Math.max(1000, retryAt - Date.now());
}

export default function useMonitorPolling({
  enabled = true,
  autoRefresh = true,
  intervalMs = 30000,
  queryKey = "default",
  fetcher,
}) {
  const [snapshot, setSnapshot] = useState({
    data: null,
    dataKey: null,
    error: "",
    errorKey: null,
    lastUpdated: null,
  });
  const [loading, setLoading] = useState(Boolean(enabled));

  const fetcherRef = useRef(fetcher);
  const activeRef = useRef(false);
  const generationRef = useRef(0);
  const requestRef = useRef(null);
  const controllerRef = useRef(null);
  const timerRef = useRef(null);
  const initialTimerRef = useRef(null);
  const scheduleRef = useRef(null);
  const backoffCountRef = useRef(0);
  const blockedUntilRef = useRef(0);

  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  const refresh = useCallback(
    async ({ silent = false } = {}) => {
      if (typeof fetcherRef.current !== "function") {
        return;
      }

      if (Date.now() < blockedUntilRef.current) {
        scheduleRef.current?.(blockedUntilRef.current - Date.now());
        return;
      }

      if (requestRef.current) {
        return requestRef.current.promise;
      }

      if (timerRef.current !== null) {
        globalThis.clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      const controller = new AbortController();
      const generation = generationRef.current;
      controllerRef.current = controller;
      if (!silent) {
        setLoading(true);
      }

      const promise = (async () => {
        try {
          const nextData = await fetcherRef.current({ signal: controller.signal });
          if (!activeRef.current || generation !== generationRef.current) {
            return;
          }

          backoffCountRef.current = 0;
          blockedUntilRef.current = 0;
          setSnapshot((current) => ({
            ...current,
            data: nextData,
            dataKey: queryKey,
            error: "",
            errorKey: null,
            lastUpdated: new Date(),
          }));
        } catch (requestError) {
          if (
            controller.signal.aborted ||
            !activeRef.current ||
            generation !== generationRef.current
          ) {
            return;
          }

          controller.abort();
          const isRateLimited = requestError?.response?.status === 429;
          let retryDelay = intervalMs;
          if (isRateLimited) {
            backoffCountRef.current += 1;
            retryDelay =
              readRetryAfterMs(requestError) ??
              Math.min(
                intervalMs * 2 ** (backoffCountRef.current - 1),
                MAX_BACKOFF_MS,
              );
            blockedUntilRef.current = Date.now() + retryDelay;
          }

          const serverMessage =
            requestError?.response?.data?.message ||
            requestError?.message ||
            "Unable to refresh monitor data.";
          const errorMessage = isRateLimited
            ? `${serverMessage}. Retrying in ${Math.ceil(retryDelay / 1000)} seconds.`
            : serverMessage;

          setSnapshot((current) => ({
            ...current,
            error: errorMessage,
            errorKey: queryKey,
          }));
        } finally {
          if (requestRef.current?.controller === controller) {
            requestRef.current = null;
            controllerRef.current = null;
            if (activeRef.current && generation === generationRef.current) {
              setLoading(false);
              if (autoRefresh) {
                scheduleRef.current?.(
                  Math.max(intervalMs, blockedUntilRef.current - Date.now()),
                );
              }
            }
          }
        }
      })();

      requestRef.current = { controller, promise };
      return promise;
    },
    [autoRefresh, intervalMs, queryKey],
  );

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    activeRef.current = true;

    if (!enabled) {
      return () => {
        activeRef.current = false;
        generationRef.current += 1;
      };
    }

    const clearTimer = () => {
      if (timerRef.current !== null) {
        globalThis.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const schedule = (delay) => {
      clearTimer();
      if (
        !activeRef.current ||
        !autoRefresh ||
        (typeof document !== "undefined" &&
          document.visibilityState === "hidden")
      ) {
        return;
      }
      timerRef.current = globalThis.setTimeout(() => {
        timerRef.current = null;
        void refresh({ silent: true });
      }, delay);
    };
    scheduleRef.current = schedule;

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        clearTimer();
      } else if (!requestRef.current) {
        schedule(0);
      }
    };

    initialTimerRef.current = globalThis.setTimeout(() => {
      initialTimerRef.current = null;
      if (activeRef.current && generationRef.current === generation) {
        void refresh();
      }
    }, 0);
    if (autoRefresh && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    return () => {
      activeRef.current = false;
      generationRef.current += 1;
      clearTimer();
      if (initialTimerRef.current !== null) {
        globalThis.clearTimeout(initialTimerRef.current);
        initialTimerRef.current = null;
      }
      scheduleRef.current = null;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      controllerRef.current?.abort();
      requestRef.current = null;
      controllerRef.current = null;
    };
  }, [autoRefresh, enabled, intervalMs, queryKey, refresh]);

  const hasCurrentData = snapshot.dataKey === queryKey;
  return {
    data: hasCurrentData ? snapshot.data : null,
    loading: enabled && (loading || !hasCurrentData),
    error: snapshot.errorKey === queryKey ? snapshot.error : "",
    lastUpdated: hasCurrentData ? snapshot.lastUpdated : null,
    refresh,
  };
}
