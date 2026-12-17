import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { getErrorMessage } from "@/services/http/errors";

export interface RefreshOptions {
  /** true 时不切换 loading 状态，适合后台轮询。 */
  silent?: boolean;
}

export interface UseAsyncDataOptions<T> {
  enabled?: boolean;
  initialData?: T | null;
  onSuccess?: (data: T) => void;
  onError?: (message: string, error: unknown) => void;
}

export interface UseAsyncDataResult<T> {
  data: T | null;
  loading: boolean;
  error: string;
  refresh: (options?: RefreshOptions) => Promise<T | null>;
  setData: Dispatch<SetStateAction<T | null>>;
  clearError: () => void;
}

/**
 * 通用读请求 Hook：
 * - 通过 key 驱动重新请求，避免把对象依赖直接放进 useEffect
 * - 内置请求序号，丢弃过期响应，防止竞态覆盖
 * - refresh({ silent: true }) 用于轮询等静默刷新场景
 */
export function useAsyncData<T>(
  loader: () => Promise<T>,
  key: string,
  options: UseAsyncDataOptions<T> = {},
): UseAsyncDataResult<T> {
  const { enabled = true, initialData = null, onSuccess, onError } = options;
  const initialDataRef = useRef<T | null>(initialData);
  const loaderRef = useRef(loader);
  const callbacksRef = useRef({ onSuccess, onError });
  const requestSeqRef = useRef(0);

  loaderRef.current = loader;
  callbacksRef.current = { onSuccess, onError };

  const [data, setData] = useState<T | null>(initialDataRef.current);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");

  const refresh = useCallback(async (refreshOptions?: RefreshOptions): Promise<T | null> => {
    const requestId = ++requestSeqRef.current;
    const silent = refreshOptions?.silent ?? false;
    if (!silent) {
      setLoading(true);
      setError("");
    }

    try {
      const result = await loaderRef.current();
      if (requestId !== requestSeqRef.current) return null;
      setData(result);
      setError("");
      callbacksRef.current.onSuccess?.(result);
      return result;
    } catch (err) {
      if (requestId !== requestSeqRef.current) return null;
      const message = getErrorMessage(err);
      setError(message);
      callbacksRef.current.onError?.(message, err);
      return null;
    } finally {
      if (requestId === requestSeqRef.current && !silent) {
        setLoading(false);
      }
    }
  }, []);

  const clearError = useCallback(() => setError(""), []);

  useEffect(() => {
    if (!enabled) {
      requestSeqRef.current += 1;
      setData(initialDataRef.current);
      setLoading(false);
      setError("");
      return;
    }

    void refresh();
    return () => {
      requestSeqRef.current += 1;
    };
  }, [enabled, key, refresh]);

  return { data, loading, error, refresh, setData, clearError };
}
