import { inSpanish } from "../language.ts";
import type { Segment } from "./segments.ts";

export interface VideoStyle {
  font: string;
  boldFont: string;
  label: string;
}

export const DEFAULT_FONT = "/System/Library/Fonts/Supplemental/Arial.ttf";
export const DEFAULT_BOLD_FONT = "/System/Library/Fonts/Supplemental/Arial Bold.ttf";
export const BACKGROUND = "0x14161A";
export const FRAME_SIZE = "1280x720";

type TextFileWriter = (name: string, text: string) => string;

export const ffQuote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

export function drawtextFilters(
  segments: readonly Segment[],
  style: VideoStyle,
  writeText: TextFileWriter,
): string {
  const font = ffQuote(style.font);
  const bold = ffQuote(style.boldFont);
  const total = segments.length;
  const unitLabel = inSpanish() ? "Unidad" : "Unit";
  const filters: string[] = [];
  segments.forEach((s, k) => {
    const enable = `between(t\\,${s.start.toFixed(2)}\\,${s.end.toFixed(2)})`;
    const unit = ffQuote(writeText(`u${k}`, `${unitLabel} ${s.unit}  ·  ${s.unitTitle}`));
    const title = ffQuote(writeText(`t${k}`, s.title));
    const count = ffQuote(writeText(`n${k}`, `${s.n} / ${total}`));
    filters.push(
      `drawtext=fontfile=${font}:textfile=${unit}:fontcolor=0x8A93A6:fontsize=30:x=80:y=80:enable='${enable}'`,
      `drawtext=fontfile=${bold}:textfile=${title}:fontcolor=0xF2EFE8:fontsize=64:x=80:y=(h-text_h)/2:enable='${enable}'`,
      `drawtext=fontfile=${font}:textfile=${count}:fontcolor=0x5C6475:fontsize=26:x=80:y=h-110:enable='${enable}'`,
    );
  });
  const label = ffQuote(writeText("label", style.label));
  filters.push(
    `drawtext=fontfile=${font}:textfile=${label}:fontcolor=0x5C6475:fontsize=26:x=w-text_w-80:y=h-110`,
  );
  return filters.join(",");
}
