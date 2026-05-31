"use client";

import dynamic from "next/dynamic";
import { motion, AnimatePresence } from "framer-motion";
import { useRef, useState } from "react";

const LandingHero = dynamic(() => import("@/components/landing/LandingHero"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-black" />,
});

const FEATURES = [
  "LangGraph runtime",
  "Telegram channel",
  "2 built-in templates",
  "Live monitoring",
];

export function LandingPage({ onEnter }) {
  const mouseRef = useRef({ x: 0, y: 0 });
  const [exiting, setExiting] = useState(false);

  const handleMouseMove = (e) => {
    mouseRef.current = {
      x:  (e.clientX / window.innerWidth  - 0.5) * 2,
      y:  (e.clientY / window.innerHeight - 0.5) * 2,
    };
  };

  const handleEnter = () => {
    setExiting(true);
    setTimeout(onEnter, 580);
  };

  return (
    <AnimatePresence>
      {!exiting && (
        <motion.div
          className="relative h-screen w-full overflow-hidden bg-black"
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.55, ease: [0.4, 0, 0.2, 1] } }}
          onMouseMove={handleMouseMove}
        >
          {/* ── 3D Canvas ─────────────────────────────────────────── */}
          <div className="absolute inset-0">
            <LandingHero mouseRef={mouseRef} />
          </div>

          {/* ── Readability gradients ──────────────────────────────── */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(105deg, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.62) 40%, rgba(0,0,0,0.18) 68%, transparent 100%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-36"
            style={{ background: "linear-gradient(to top, rgba(0,0,0,0.65), transparent)" }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-24"
            style={{ background: "linear-gradient(to bottom, rgba(0,0,0,0.55), transparent)" }}
          />

          {/* ── Topbar ────────────────────────────────────────────── */}
          <motion.header
            className="absolute left-0 right-0 top-0 flex items-center justify-between px-8 py-5"
            initial={{ opacity: 0, y: -14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: "easeOut" }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-7 w-7 items-center justify-center rounded-lg text-sm font-bold text-white"
                style={{ background: "#00d4ff", boxShadow: "0 0 14px rgba(0,212,255,0.6)" }}
              >
                N
              </span>
              <span className="text-[15px] font-semibold tracking-tight text-white">
                Nexus Flow AI
              </span>
            </div>

            <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 backdrop-blur-md">
              <span
                className="h-1.5 w-1.5 rounded-full bg-[#22c55e]"
                style={{ boxShadow: "0 0 6px #22c55e" }}
              />
              <span className="text-[12px] font-medium text-white/55">Runs locally · No login required</span>
            </div>
          </motion.header>

          {/* ── Hero text ─────────────────────────────────────────── */}
          <div className="absolute inset-0 flex items-center px-8 tab:px-14 laptop:px-20">
            <div className="max-w-[560px]">

              {/* Badge */}
              <motion.div
                className="mb-6 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 backdrop-blur-sm"
                style={{
                  borderColor: "rgba(0,212,255,0.25)",
                  background: "rgba(0,212,255,0.07)",
                }}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.18, ease: "easeOut" }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#00d4ff]"
                  style={{ boxShadow: "0 0 8px #00d4ff" }}
                />
                <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-[#00d4ff]">
                  AI Agent Orchestration Platform
                </span>
              </motion.div>

              {/* Headline line 1 */}
              <div className="overflow-hidden">
                <motion.h1
                  className="text-[clamp(2.8rem,5.8vw,4.4rem)] font-bold leading-[1.07] tracking-[-0.028em] text-white"
                  initial={{ opacity: 0, y: 44 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.72, delay: 0.32, ease: [0.16, 1, 0.3, 1] }}
                >
                  Build intelligent
                </motion.h1>
              </div>

              {/* Headline line 2 – gradient */}
              <div className="mb-6 overflow-hidden">
                <motion.h1
                  className="text-[clamp(2.8rem,5.8vw,4.4rem)] font-bold leading-[1.1] tracking-[-0.028em]"
                  style={{
                    background: "linear-gradient(130deg, #00d4ff 0%, #818cf8 52%, #a855f7 100%)",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                    backgroundClip: "text",
                  }}
                  initial={{ opacity: 0, y: 44 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.72, delay: 0.46, ease: [0.16, 1, 0.3, 1] }}
                >
                  agent workflows
                </motion.h1>
              </div>

              {/* Subtitle */}
              <motion.p
                className="mb-9 text-[clamp(1rem,1.35vw,1.12rem)] leading-[1.72] text-white/50"
                initial={{ opacity: 0, y: 22 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.6, ease: "easeOut" }}
              >
                Visually connect multiple AI agents into powerful pipelines.
                Monitor live runs, track tokens, test agents — all from a single canvas.
              </motion.p>

              {/* CTA */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.76, ease: "easeOut" }}
              >
                <button
                  onClick={handleEnter}
                  className="group relative overflow-hidden rounded-xl px-7 py-3.5 text-[15px] font-semibold text-white transition-all duration-200"
                  style={{
                    background: "linear-gradient(135deg, #00d4ff 0%, #0ea5e9 100%)",
                    boxShadow: "0 0 32px rgba(0,212,255,0.45), 0 4px 14px rgba(0,0,0,0.4)",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.boxShadow = "0 0 48px rgba(0,212,255,0.65), 0 4px 20px rgba(0,0,0,0.5)";
                    e.currentTarget.style.transform = "translateY(-1px)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.boxShadow = "0 0 32px rgba(0,212,255,0.45), 0 4px 14px rgba(0,0,0,0.4)";
                    e.currentTarget.style.transform = "translateY(0)";
                  }}
                  type="button"
                >
                  <span className="relative z-10 flex items-center gap-2.5">
                    Launch Platform
                    <svg fill="none" height="16" viewBox="0 0 16 16" width="16">
                      <path
                        d="M3 8h10M9 4l4 4-4 4"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="1.8"
                      />
                    </svg>
                  </span>
                  {/* shimmer sweep */}
                  <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/15 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                </button>
              </motion.div>

              {/* Feature pills */}
              <motion.div
                className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-2"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.7, delay: 0.95 }}
              >
                {FEATURES.map((f, i) => (
                  <span key={f} className="flex items-center gap-2 text-[12px] text-white/70">
                    {i > 0 && <span className="text-white/40">·</span>}
                    {f}
                  </span>
                ))}
              </motion.div>
            </div>
          </div>

        </motion.div>
      )}
    </AnimatePresence>
  );
}
