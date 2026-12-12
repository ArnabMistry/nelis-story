"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import type { LetterAccent, LetterSection } from "@/config/anniversaryLetter";

interface ParticleTextRevealProps {
  section: LetterSection;
  revealed: boolean;
  reducedMotion: boolean;
  registerNode: (sectionId: string, node: HTMLElement | null) => void;
}

const ACCENT_CLASS: Record<LetterAccent["tone"], string> = {
  rose: "text-[#D88A9B]",
  crimson: "text-[#B21F3B]",
  subtle: "text-[#D88A9B]/75",
};

function renderTextWithAccent(text: string, accent?: LetterAccent) {
  if (!accent) return text;
  const idx = text.lastIndexOf(accent.text);
  if (idx === -1) return text;

  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + accent.text.length);
  const after = text.slice(idx + accent.text.length);

  return (
    <>
      {before}
      <span className={ACCENT_CLASS[accent.tone]}>{match}</span>
      {after}
    </>
  );
}

/**
 * Renders an anniversary letter section in crisp, selectable Cormorant Garamond HTML.
 * Kept hidden (opacity 0) in layout before its cursive strokes are traced by the 8 writing heads,
 * then settles gently into full visibility as the luminous ink fades.
 */
export function ParticleTextReveal({
  section,
  revealed,
  reducedMotion,
  registerNode,
}: ParticleTextRevealProps) {
  const elRef = useRef<HTMLElement | null>(null);
  const animatedRef = useRef(false);

  const setNodeRef = (node: HTMLElement | null) => {
    elRef.current = node;
    registerNode(section.id, node);
  };

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    if (revealed && !animatedRef.current) {
      animatedRef.current = true;
      gsap.killTweensOf(el);
      gsap.fromTo(
        el,
        { opacity: 0.001 },
        {
          opacity: 1,
          duration: reducedMotion ? 0.55 : section.kind === "title" ? 0.72 : 0.56,
          ease: "power2.out",
        }
      );
    } else if (!revealed) {
      animatedRef.current = false;
      gsap.set(el, { opacity: 0 });
    }
  }, [revealed, reducedMotion, section.kind]);

  if (section.kind === "title") {
    return (
      <h1
        ref={setNodeRef}
        data-section-id={section.id}
        className="letter-title-typography m-0 opacity-0"
      >
        {renderTextWithAccent(section.text, section.accent)}
      </h1>
    );
  }

  if (section.kind === "salutation") {
    return (
      <p
        ref={setNodeRef}
        data-section-id={section.id}
        className="letter-salutation-typography m-0 mt-1 opacity-0 sm:mt-1.5"
      >
        {renderTextWithAccent(section.text, section.accent)}
      </p>
    );
  }

  if (section.kind === "opening") {
    return (
      <p
        ref={setNodeRef}
        data-section-id={section.id}
        className="letter-body-typography m-0 mt-6 mb-7 opacity-0 sm:mt-7 sm:mb-8"
      >
        {renderTextWithAccent(section.text, section.accent)}
      </p>
    );
  }

  if (section.kind === "signoff") {
    return (
      <footer
        ref={setNodeRef}
        data-section-id={section.id}
        className="letter-signoff-typography mt-10 flex flex-col items-start gap-1.5 pt-2 opacity-0 sm:mt-12"
      >
        <span className="font-medium italic text-[#F5EDE4]">
          {section.text}
        </span>
        {section.secondaryText && (
          <span className="italic text-[#D88A9B]">
            {section.secondaryText}
          </span>
        )}
      </footer>
    );
  }

  return (
    <p
      ref={setNodeRef}
      data-section-id={section.id}
      className="letter-body-typography m-0 mb-5 opacity-0 sm:mb-6"
    >
      {renderTextWithAccent(section.text, section.accent)}
    </p>
  );
}
