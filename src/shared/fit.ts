/**
 * Fit-to-box decisions. Pure: the Figma side measures, this side decides.
 */

export type AutoResize = 'NONE' | 'WIDTH_AND_HEIGHT' | 'HEIGHT' | 'TRUNCATE';

export interface Box {
  width: number;
  height: number;
  lines: number;
}

export interface FitDecision {
  fits: boolean;
  reason?: string;
}

/** Auto-width text may grow by this share of its width (and at least MIN_WIDTH_SLACK px). */
export const WIDTH_TOLERANCE = 0.05;
export const MIN_WIDTH_SLACK = 2;
/** Font size may go down by at most this share. */
export const MAX_SHRINK = 0.1;
/** Sub-pixel noise from text layout is not a misfit. */
const EPSILON = 0.5;

const px = (n: number) => `${Math.round(n * 10) / 10}px`;
const lines = (n: number) => `${n} line${n === 1 ? '' : 's'}`;

/**
 * NONE / TRUNCATE (fixed box): the text must stay inside the box height and use no
 * more lines than the original. HEIGHT (fixed width, height grows): no more lines
 * than the original, or the box grows. WIDTH_AND_HEIGHT (auto width): the new width
 * may exceed the original by the tolerance.
 */
export function decideFit(
  mode: AutoResize,
  original: Box,
  candidate: Box,
  widthTolerance = WIDTH_TOLERANCE,
): FitDecision {
  switch (mode) {
    case 'NONE':
    case 'TRUNCATE':
      if (candidate.height > original.height + EPSILON) {
        return { fits: false, reason: `needs ${px(candidate.height)} of height, the box has ${px(original.height)}` };
      }
      if (candidate.lines > original.lines) {
        return { fits: false, reason: `${lines(candidate.lines)}, the original has ${original.lines}` };
      }
      return { fits: true };
    case 'HEIGHT':
      if (candidate.lines > original.lines) {
        return { fits: false, reason: `wraps to ${lines(candidate.lines)}, the original has ${original.lines}` };
      }
      return { fits: true };
    case 'WIDTH_AND_HEIGHT': {
      const allowed = original.width + Math.max(MIN_WIDTH_SLACK, original.width * widthTolerance);
      if (candidate.width > allowed + EPSILON) {
        return { fits: false, reason: `${px(candidate.width)} wide, the original is ${px(original.width)}` };
      }
      return { fits: true };
    }
  }
}

/** Lines of text in a box of this height; never less than one. */
export function lineCount(height: number, lineHeightPx: number): number {
  if (!(lineHeightPx > 0)) return 1;
  return Math.max(1, Math.round(height / lineHeightPx));
}

/**
 * Smaller font sizes to try, largest first, on a half-pixel grid, never below
 * fontSize * (1 - maxShrink).
 */
export function shrinkSteps(fontSize: number, maxShrink = MAX_SHRINK): number[] {
  const floor = fontSize * (1 - maxShrink);
  const steps: number[] = [];
  for (let s = Math.ceil(fontSize * 2 - 1) / 2; s >= floor - 1e-9; s -= 0.5) {
    if (s < fontSize && s > 0) steps.push(Math.round(s * 2) / 2);
  }
  return steps;
}

export type FitStatus = 'fit' | 'shrunk' | 'failed';

export interface FitOutcome {
  status: FitStatus;
  /** The size to keep: the original for fit and failed, the smaller one for shrunk. */
  fontSize: number;
  reason?: string;
  /** Every size measured, in order. */
  tried: number[];
}

/**
 * Measure at the original size; if it does not fit, step the font size down by
 * up to maxShrink. The caller applies the outcome.
 */
export async function fitText(opts: {
  mode: AutoResize;
  original: Box;
  fontSize: number;
  measure: (fontSize: number) => Box | Promise<Box>;
  widthTolerance?: number;
  maxShrink?: number;
}): Promise<FitOutcome> {
  const { mode, original, fontSize, measure } = opts;
  const tried = [fontSize];
  const first = decideFit(mode, original, await measure(fontSize), opts.widthTolerance);
  if (first.fits) return { status: 'fit', fontSize, tried };

  let last = first;
  for (const size of shrinkSteps(fontSize, opts.maxShrink)) {
    tried.push(size);
    last = decideFit(mode, original, await measure(size), opts.widthTolerance);
    if (last.fits) return { status: 'shrunk', fontSize: size, tried };
  }
  const smallest = tried[tried.length - 1];
  const reason =
    smallest === fontSize ? first.reason : `${last.reason}, even at ${smallest}px (from ${fontSize}px)`;
  return { status: 'failed', fontSize, reason, tried };
}
