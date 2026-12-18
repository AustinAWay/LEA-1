import { z } from "zod";
import { symbol } from "./diagram-symbol-schema.ts";
import { diagramType } from "./diagram-type.ts";
import { printable, text } from "./scene-text.ts";

const icon = z.enum([
  "brain",
  "neuron",
  "signal",
  "network",
  "book",
  "clock",
  "lens",
  "stack",
  "cube",
  "sun",
  "cloud",
  "drop",
  "leaf",
  "cell",
  "globe",
  "scale",
  "bars",
  "code",
  "array",
  "path",
  "arrow",
  "target",
  "mail",
  "filter",
  "error",
  "inbox",
  "train",
  "routes",
]);

const label = text(36);
export const labelKey = (value: string) => value.normalize().toLowerCase();
const title = text(56);
const subject = z.strictObject({ label, icon });
const side = subject.extend({ detail: text(72) });
const quantity = z.strictObject({ label, value: z.number().nonnegative().max(1e9) });
const group = z.strictObject({ label: text(24), total: z.int().min(1).max(1000) });
const stop = z.strictObject({
  at: z.int().min(0).max(9999),
  position: z.int().min(-9999).max(9999),
});
const step = z.strictObject({ expression: printable(48), reason: text(60) });

export const sceneSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("concept"), subject, detail: text(96) }),
  z.strictObject({ kind: z.literal("flow"), title, steps: z.array(subject).min(2).max(4) }),
  z.strictObject({ kind: z.literal("cycle"), title, steps: z.array(subject).min(3).max(4) }),
  z.strictObject({ kind: z.literal("compare"), title, left: side, right: side }),
  z.strictObject({
    kind: z.literal("quantities"),
    title,
    unit: text(16),
    items: z.array(quantity).min(2).max(4),
  }),
  z
    .strictObject({
      kind: z.literal("proportion"),
      title,
      part: z.number().int().min(0).max(100),
      total: z.number().int().min(1).max(100),
      partLabel: label,
      totalLabel: label,
    })
    .refine((data) => data.part <= data.total, "A subset cannot exceed the total"),
  z
    .strictObject({
      kind: z.literal("overlap"),
      title,
      left: group,
      right: group,
      shared: z.int().min(0).max(1000),
      sharedLabel: text(24),
    })
    .refine(
      (s) => s.shared <= Math.min(s.left.total, s.right.total),
      "A shared count cannot exceed either group",
    )
    .refine(
      (s) => labelKey(s.left.label) !== labelKey(s.right.label),
      "Give each group a distinct label",
    ),
  z
    .strictObject({
      kind: z.literal("journey"),
      title,
      readout: z.enum(["route", "distance", "displacement", "totals"]),
      timeLabel: text(24),
      distanceUnit: text(8),
      timeUnit: text(8),
      positionLabel: text(24),
      distanceLabel: text(24),
      displacementLabel: text(24),
      stops: z.array(stop).min(2).max(8),
    })
    .refine(
      (s) =>
        s.stops[0]?.at === 0 &&
        s.stops.every((p, i) => i === 0 || p.at > (s.stops[i - 1]?.at ?? 0)),
      "A journey starts at time zero with strictly increasing times",
    )
    .refine(
      (s) =>
        new Set([s.positionLabel, s.distanceLabel, s.displacementLabel].map(labelKey)).size === 3,
      "Label position, distance and displacement distinctly",
    ),
  z
    .strictObject({
      kind: z.literal("route"),
      title,
      actor: z.enum(["dolly", "train", "dot"]),
      readout: z.enum(["distance", "position", "both"]),
      unit: text(8),
      positionLabel: text(24),
      distanceLabel: text(24),
      points: z
        .array(
          z.strictObject({
            word: z.int().min(1).max(100000),
            position: z.int().min(-9999).max(9999),
          }),
        )
        .min(2)
        .max(6),
    })
    .refine(
      (s) => s.points.every((p, i) => i === 0 || p.word > (s.points[i - 1]?.word ?? 0)),
      "A route needs increasing spoken word cues",
    )
    .refine(
      (s) => labelKey(s.positionLabel) !== labelKey(s.distanceLabel),
      "Label distance and position distinctly",
    ),
  z.strictObject({ kind: z.literal("worked"), title, steps: z.array(step).min(2).max(4) }),
  z.strictObject({ kind: z.literal("retrieval"), question: text(100), answer: text(96) }),
]);

export const simpleScene = z.strictObject({
  kind: z.literal("simple"),
  text: text(1024),
  answer: text(1024).optional(),
});
const example = z
  .strictObject({
    items: z.array(text(20, "term")).min(1).max(3),
    shape: z.enum(["thought", "speech", "plain"]),
    action: z.enum(["swap", "mask", "reverse", "highlight"]).optional(),
  })
  .refine(
    (item) => (item.action !== "swap" && item.action !== "reverse") || item.items.length === 2,
    "Change the order of exactly two terms",
  );

const panels = z
  .array(
    z.strictObject({
      image: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}\.png$/u),
      heading: label.optional(),
      example: example.optional(),
      mark: z
        .strictObject({
          text: text(5, "term"),
          x: z.number().min(0.15).max(0.85),
          y: z.number().min(0.15).max(0.85),
        })
        .optional(),
    }),
  )
  .min(1)
  .max(2)
  .refine(
    (items) =>
      items.length === 1 ||
      items.every(
        (p) => (p.heading?.length ?? 0) <= 26 && (!p.example || p.example.shape === "plain"),
      ),
    "Comparisons use short headings and plain examples",
  );

export const academicScene = z.strictObject({
  kind: z.literal("academic"),
  board: panels,
  answer: panels.optional(),
});

const panel = z.strictObject({
  label: text(24),
  symbol: symbol.optional(),
  terms: z.array(text(22, "term")).min(1).max(3),
  joined: z.boolean().optional(),
  caption: text(52).optional(),
});
const diagram = z
  .strictObject({
    title: text(44),
    left: panel,
    right: panel.optional(),
    link: z.enum(["flow", "contrast"]).optional(),
  })
  .refine((b) => !!b.right === !!b.link, "A pair needs a relation and a single panel does not")
  .refine(
    (b) => [b.left, b.right].every((p) => !p || diagramType(p, !!b.right).size >= 30),
    "Shorten the display terms",
  );

const cue = z.int().min(1).max(100000);
const change = z.union([
  z.strictObject({ kind: z.literal("showRight"), word: cue }),
  z.strictObject({
    kind: z.enum(["underline", "highlight", "remove", "mask"]),
    word: cue,
    side: z.enum(["left", "right"]),
    item: z.int().min(1).max(3),
  }),
]);
export const diagramScene = z
  .strictObject({
    kind: z.literal("diagram"),
    board: diagram,
    answer: diagram.optional(),
    change: change.optional(),
  })
  .refine(({ board, answer, change }) => {
    if (!change) return true;
    if (answer) return false;
    if (change.kind === "showRight") return !!board.right;
    const target = board[change.side];
    return (
      !!target &&
      target.terms.length >= change.item &&
      (change.kind !== "remove" || target.terms.length > 1)
    );
  }, "Use one valid word cue per demonstration or a separate retrieval answer");

export const renderableScene = z.discriminatedUnion("kind", [
  ...sceneSchema.options,
  simpleScene,
  academicScene,
  diagramScene,
]);

export function isTopicLabel(scene: unknown, topic: unknown) {
  const result = simpleScene.safeParse(scene);
  return result.success && !result.data.answer && result.data.text === topic;
}

export type Scene = z.infer<typeof renderableScene>;
export type SceneIcon = z.infer<typeof icon>;

export interface SceneContext {
  changeSeconds?: number;
  artwork?: ReadonlyMap<string, string>;
  seconds?: number;
  topic?: string;
  routeStops?: readonly number[];
  revealAt?: number;
}
