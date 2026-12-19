import { useCallback, useEffect, useState } from 'react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getFileLink } from '../../lib/files';

GlobalWorkerOptions.workerSrc = workerUrl;

export type UsePdfResult = {
  doc: PDFDocumentProxy | null;
  numPages: number;
  loading: boolean;
  error: Error | null;
  retry: () => void;
};

/** Loads a score PDF through a signed link. `retry` reloads after an error. */
export function usePdf(fileId: string): UsePdfResult {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    // pdf.js 6 frees a document (and cancels a load in progress) through its loading task.
    let task: PDFDocumentLoadingTask | null = null;

    setDoc(null);
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const url = await getFileLink(fileId);
        if (cancelled) {
          return;
        }
        task = getDocument({ url });
        const pdf = await task.promise;
        if (cancelled) {
          return;
        }
        setDoc(pdf);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err : new Error(String(err)));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (task) {
        void task.destroy();
      }
    };
  }, [fileId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { doc, numPages: doc?.numPages ?? 0, loading, error, retry };
}
