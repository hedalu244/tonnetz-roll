import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { RefObject } from 'react';
import type { SceneSize } from '../application/scene';

type ElementSize<T extends HTMLElement> = Readonly<{
  ref: RefObject<T | null>;
  size: SceneSize;
}>;

export function useElementSize<T extends HTMLElement>(): ElementSize<T> {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<SceneSize>({ width: 0, height: 0 });

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;

    const observer = new ResizeObserver(([entry]) => {
      if (entry === undefined) return;
      // 寸法が変わったのと同じフレームの描画に間に合わせる。
      flushSync(() => {
        setSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, size };
}
