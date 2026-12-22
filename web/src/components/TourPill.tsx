import React from "react";
import type { Tour } from "../types";
import { basename } from "../utils/fileTree";
import { MicroMarkdown } from "../utils/microMarkdown";
import { IconArrowLeft, IconArrowRight, IconClose } from "./Icons";

interface TourPillProps {
  tour: Tour;
  stepIdx: number;
  onStep: (nextIdx: number) => void;
  onExit: () => void;
}

/**
 * Fixed-size floating Tour stepper anchored at bottom-center of the code viewport.
 * Uniform width & height across all steps so Prev / Next / Close buttons stay at the
 * exact same coordinates on the right side (no collapse chevron, zero button jump).
 */
export const TourPill: React.FC<TourPillProps> = ({
  tour,
  stepIdx,
  onStep,
  onExit,
}) => {
  const total = tour.steps.length;
  const step = tour.steps[stepIdx];
  if (!step || total === 0) return null;

  const canPrev = stepIdx > 0;
  const canNext = stepIdx < total - 1;

  return (
    <div className="cm-tour-pill-anchor" role="region" aria-label={`代码导览 ${tour.label}`}>
      <div className="cm-tour-pill">
        <div className="cm-tour-pill-row">
          <div className="cm-tour-pill-info">
            <span
              className="cm-dot"
              style={{ backgroundColor: tour.color ?? "var(--cm-accent)" }}
            />
            <span className="cm-tour-counter cm-tabular">
              {stepIdx + 1}/{total}
            </span>
            <span className="cm-tour-label">{tour.label}</span>
            <span className="cm-tour-file cm-tabular">
              {basename(step.file_path)}:L{step.line}
            </span>
          </div>

          <div className="cm-tour-pill-controls">
            <button
              type="button"
              className="cm-tour-nav-btn"
              disabled={!canPrev}
              onClick={() => onStep(stepIdx - 1)}
              title="上一步 (←)"
              aria-label="导览上一步"
            >
              <IconArrowLeft size={13} />
            </button>
            <button
              type="button"
              className="cm-tour-nav-btn"
              disabled={!canNext}
              onClick={() => onStep(stepIdx + 1)}
              title="下一步 (→)"
              aria-label="导览下一步"
            >
              <IconArrowRight size={13} />
            </button>
            <button
              type="button"
              className="cm-tour-close-btn"
              onClick={onExit}
              title="退出导览 (Esc)"
              aria-label="退出导览"
            >
              <IconClose size={13} />
            </button>
          </div>
        </div>

        <div className="cm-tour-pill-note">
          {step.note ? <MicroMarkdown text={step.note} /> : <span className="cm-muted">—</span>}
        </div>
      </div>
    </div>
  );
};
