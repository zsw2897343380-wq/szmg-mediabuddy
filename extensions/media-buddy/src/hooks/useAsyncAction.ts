import { useCallback, useState } from "react";

/**
 * 写操作（提交、审批、重试等）的 busy 状态封装。
 * 错误处理仍由调用方决定，便于展示在页面或抽屉内部。
 */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false);

  const run = useCallback(async <T>(task: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    try {
      return await task();
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, run };
}
