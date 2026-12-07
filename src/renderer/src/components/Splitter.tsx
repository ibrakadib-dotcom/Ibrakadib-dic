/**
 * Draggable divider that resizes a pane by updating a CSS variable on the
 * workspace. Works in both RTL and LTR (the drag direction follows the page).
 */
import { useEffect } from 'react';

export function Splitter({ cssVar, min, max, invert }: { cssVar: string; min: number; max: number; invert?: boolean }) {
  useEffect(() => {
    const saved = localStorage.getItem(`ui${cssVar}`);
    if (saved) document.documentElement.style.setProperty(cssVar, saved);
  }, [cssVar]);

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const rtl = document.documentElement.dir === 'rtl';
    const startX = e.clientX;
    const start = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(cssVar)) || 300;
    const move = (ev: PointerEvent) => {
      let dx = ev.clientX - startX;
      if (rtl) dx = -dx;
      if (invert) dx = -dx;
      const w = `${Math.max(min, Math.min(max, start + dx))}px`;
      document.documentElement.style.setProperty(cssVar, w);
      localStorage.setItem(`ui${cssVar}`, w);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return <div className="splitter" role="separator" aria-orientation="vertical" onPointerDown={onDown} />;
}
