import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import styles from './PdfCanvas.module.css';

export type PdfSize = { width: number; height: number };

interface PdfCanvasProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
  onSize?: (size: PdfSize) => void;
  /** Inverts the page and the annotation overlay together (for reading in the dark). */
  inverted?: boolean;
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

export function PdfCanvas({ doc, pageNumber, zoom, onSize, inverted = false, children, ref }: PdfCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onSizeRef = useRef(onSize);
  const [containerWidth, setContainerWidth] = useState<number>(0);

  useEffect(() => {
    onSizeRef.current = onSize;
  }, [onSize]);

  // Track the container width (fit-to-width basis)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const update = () => setContainerWidth(container.clientWidth);
    const observer = new ResizeObserver(update);
    observer.observe(container);
    update();

    return () => observer.disconnect();
  }, []);

  // Render the current page
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || containerWidth === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    let task: { cancel: () => void } | null = null;

    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        const dpr = window.devicePixelRatio || 1;
        const cssWidth = containerWidth * zoom;
        const unit = page.getViewport({ scale: 1 });
        const cssScale = cssWidth / unit.width;
        const cssViewport = page.getViewport({ scale: cssScale });
        const viewport = page.getViewport({ scale: cssScale * dpr });

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${cssViewport.width}px`;
        canvas.style.height = `${cssViewport.height}px`;

        const renderTask = page.render({ canvasContext: ctx, canvas, viewport });
        task = renderTask;
        await renderTask.promise;

        if (!cancelled) {
          onSizeRef.current?.({ width: cssViewport.width, height: cssViewport.height });
        }
      } catch {
        // Cancelled renders (or a failed render) leave the previous canvas in place
      }
    })();

    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, zoom, containerWidth]);

  const pageClass = inverted ? `${styles.page} ${styles.inverted}` : styles.page;

  return (
    <div ref={containerRef} className={styles.container}>
      <div ref={ref} className={pageClass}>
        <canvas ref={canvasRef} className={styles.canvas} />
        <div className={styles.overlay}>{children}</div>
      </div>
    </div>
  );
}
