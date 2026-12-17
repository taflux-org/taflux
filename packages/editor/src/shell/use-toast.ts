import { useCallback, useState } from "react";

export interface Toast {
  message: string;
  isError: boolean;
}

const TOAST_DURATION_MS = 3200;

/** The short status line at the bottom of the page, gone after 3.2 s. */
export function useToast(): {
  toast: Toast | null;
  showToast: (message: string, isError?: boolean) => void;
  showError: (message: string) => void;
} {
  const [toast, setToast] = useState<Toast | null>(null);
  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    window.setTimeout(() => setToast(null), TOAST_DURATION_MS);
  }, []);
  const showError = useCallback((message: string) => showToast(message, true), [showToast]);
  return { toast, showToast, showError };
}
