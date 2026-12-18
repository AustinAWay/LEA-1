import { describe, expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import type { ScriptCell } from "../run/scripts/script-cell.ts";
import {
  chaptersText,
  clock,
  ffMetadata,
  pauseAfter,
  planSegments,
  transcriptMarkdown,
  unitChapters,
} from "./segments.ts";

function cell(n: number, kind: ScriptCell["kind"], unit: number, term: string): ScriptCell {
  return {
    n,
    stem: `${String(n).padStart(3, "0")}-${term}`,
    id: term,
    kind,
    unit,
    unitTitle: `Unit title ${unit}`,
    lesson: "E",
    lessonTitle: "",
    lessonStatement: "",
    term,
    words: 10,
    converged: true,
    madeBy: "anthropic",
    checkedBy: "stand-in",
    rounds: 0,
    failed: [],
    escalation: null,
    gates: 1,
    judges: 1,
    definition: null,
  };
}

const cells = [
  cell(1, "topic", 1, "atom"),
  cell(2, "recap", 1, "Atoms"),
  cell(3, "topic", 2, "cell"),
];

describe("pauseAfter", () => {
  it("uses 0.8 s after a topic, 1.2 s after a recap, +1.5 s at a unit change, +2 s at the end", () => {
    expect(pauseAfter(cells[0] as ScriptCell, cells[1])).toBe(0.8);
    expect(pauseAfter(cells[1] as ScriptCell, cells[2])).toBe(2.7);
    expect(pauseAfter(cells[2] as ScriptCell, undefined)).toBe(2.8);
  });
});

describe("planSegments", () => {
  it("lays takes end to end with a 1 s lead-in", () => {
    const timed = planSegments(cells, () => 10);
    expect(timed.map((t) => [t.leadSec, t.pauseSec])).toEqual([
      [1, 0.8],
      [0, 2.7],
      [0, 2.8],
    ]);
    expect(timed.map((t) => t.segment.start)).toEqual([0, 11.8, 24.5]);
    expect(timed[1]?.segment.title).toBe("Recap: Atoms");
    expect(timed[2]?.segment.end).toBeCloseTo(37.3);
  });
});

describe("chapters", () => {
  const segments = planSegments(cells, () => 3700).map((t) => t.segment);
  const units = unitChapters(segments);

  it("groups segments into one chapter per unit", () => {
    expect(units.map((u) => [u.unit, u.start])).toEqual([
      [1, 0],
      [2, 7404.5],
    ]);
  });

  it("writes ffmetadata and a chapter list", () => {
    expect(ffMetadata("Course", units)).toContain("[CHAPTER]\nTIMEBASE=1/1000\nSTART=7404500\n");
    expect(chaptersText(units)).toBe(
      "0:00:00 Unit 1: Unit title 1\n2:03:24 Unit 2: Unit title 2\n",
    );
  });

  it("formats clock times like divmod", () => {
    expect(clock(149.16)).toBe("0:02:29");
    expect(clock(3600)).toBe("1:00:00");
  });

  it("labels the same unit and recap in the Spanish player, chapter list and transcript", () => {
    const recap = { ...cell(1, "recap", 1, "División"), unitTitle: "Fracciones" };
    withContentLanguage("es", () => {
      const items = planSegments([recap], () => 10).map((t) => t.segment);
      const chapters = unitChapters(items);
      expect(ffMetadata("Cálculo", chapters)).toContain("title=Unidad 1: Fracciones\n");
      expect(chaptersText(chapters)).toBe("0:00:00 Unidad 1: Fracciones\n");
      expect(transcriptMarkdown("Cálculo", items, () => "¿Cómo se divide?")).toBe(
        "# Cálculo (transcripción de la narración)\n\n## Unidad 1: Fracciones\n\n### 0:00:00 Repaso: División\n\n¿Cómo se divide?\n",
      );
    });
    expect(chaptersText(units)).toContain("0:00:00 Unit 1: Unit title 1");
  });
});

describe("transcriptMarkdown", () => {
  it("writes unit and script headings with start times", () => {
    const segments = planSegments(cells, () => 10).map((t) => t.segment);
    const md = transcriptMarkdown("Course", segments, (n) => `Script ${n}.\n`);
    expect(md.endsWith("Script 3.\n")).toBe(true);
    expect(md.trimEnd()).toBe(
      [
        "# Course (narration transcript)",
        "## Unit 1: Unit title 1",
        "### 0:00:00 atom",
        "Script 1.",
        "### 0:00:11 Recap: Atoms",
        "Script 2.",
        "## Unit 2: Unit title 2",
        "### 0:00:24 cell",
        "Script 3.",
      ].join("\n\n"),
    );
  });
});
