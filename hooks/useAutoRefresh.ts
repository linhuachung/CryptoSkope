import { useEffect, useRef, useState } from 'react';

const MAX_BACKOFF_MS = 5 * 60_000; // cap at 5 minutes

export function useAutoRefresh<T>(
  fetchData: () => Promise<T>,
  interval: number = 60_000
) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const isFetchingRef = useRef(false);
  const consecutiveErrorsRef = useRef(0);

  useEffect(() => {
    let mounted = true;
    let timeoutId: NodeJS.Timeout;

    const fetchAndUpdate = async () => {
      if (isFetchingRef.current) return; // skip if already in-flight
      isFetchingRef.current = true;
      try {
        setLoading(true);
        const result = await fetchData();
        if (mounted) {
          setData(result);
          setError(null);
          consecutiveErrorsRef.current = 0;
        }
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err : new Error('An error occurred'));
          consecutiveErrorsRef.current += 1;
        }
      } finally {
        isFetchingRef.current = false;
        if (mounted) setLoading(false);
      }
    };

    const scheduleNext = () => {
      // Exponential backoff on errors, capped at MAX_BACKOFF_MS
      const delay = consecutiveErrorsRef.current > 0
        ? Math.min(interval * 2 ** consecutiveErrorsRef.current, MAX_BACKOFF_MS)
        : interval;

      timeoutId = setTimeout(async () => {
        await fetchAndUpdate();
        if (mounted) scheduleNext();
      }, delay);
    };

    // Initial fetch, then schedule repeating
    fetchAndUpdate().then(() => {
      if (mounted) scheduleNext();
    });

    return () => {
      mounted = false;
      clearTimeout(timeoutId);
    };
  }, [fetchData, interval]);

  return { data, loading, error };
}
