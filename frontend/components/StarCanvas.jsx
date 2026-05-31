"use client";

import { useEffect, useRef } from "react";

export function StarCanvas({ count = 180, seed = 42 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      canvas.width  = window.innerWidth  * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width  = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      draw();
    };

    // Seeded pseudo-random so stars don't jump on re-renders
    let s = seed;
    const rand = () => { s = (s * 1664525 + 1013904223) & 0xffffffff; return (s >>> 0) / 0xffffffff; };

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      s = seed; // reset seed so stars are stable across resizes

      for (let i = 0; i < count; i++) {
        const x       = rand() * w;
        const y       = rand() * h;
        const radius  = rand() * 0.8 + 0.3;          // 0.3–1.1 px (after dpr)
        const opacity = rand() * 0.28 + 0.08;         // 0.08–0.36 — subtle

        ctx.beginPath();
        ctx.arc(x, y, radius * dpr, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${opacity})`;
        ctx.fill();
      }
    };

    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [count, seed]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 0,
        pointerEvents: "none",
      }}
    />
  );
}
