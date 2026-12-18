import { renderAcademic } from "./academic-render.ts";
import { renderDiagram } from "./diagram.ts";
import { illustrate, recallArt } from "./illustration.ts";
import { journey } from "./journey.ts";
import { fitText, writeText } from "./layout.ts";
import {
  at,
  coral,
  disc,
  ease,
  fade,
  frame,
  gold,
  ink,
  line,
  mint,
  paper,
  phase,
  shape,
  white,
} from "./motion-theme.ts";
import { overlap } from "./overlap.ts";
import { proportion } from "./proportion.ts";
import { route } from "./route.ts";
import { quantities, worked } from "./scene-data.ts";
import { cycle, flow } from "./scene-path.ts";
import { labelKey, renderableScene, type Scene, type SceneContext } from "./scene-schema.ts";

function eyebrow(title: string, topic: string | undefined) {
  const caption = topic?.trim();
  return caption && caption.length <= 64 && labelKey(caption) !== labelKey(title) ? caption : "";
}

function heading(title: string, topic: string | undefined) {
  const caption = eyebrow(title, topic);
  const text = fitText(title, 1140, caption ? 111 : 127, 62);
  return (
    (caption ? writeText(fitText(caption, 993, 29, 23), 640, 40, "#425573") : "") +
    writeText(text, 640, caption ? 116 : 99, ink)
  );
}

function underline(x: number, y: number, width: number, color: string) {
  const brush = `M0 0Q${width * 0.4} -7 ${width} -3l-4 10Q${width * 0.4} 6 1 13Z`;
  return at(x, y, shape(brush, color));
}

function concept(
  scene: Extract<Scene, { kind: "concept" }>,
  time: number,
  topic: string | undefined,
) {
  const { subject, detail } = scene;
  const caption = eyebrow(subject.label, topic);
  const title = fitText(subject.label, 580, 200, 82);
  const explanation = fitText(detail, 574, 238, 38, false);
  const height = title.height + 52 + explanation.height;
  const top = (720 - height + (caption ? 60 : 0)) / 2;
  const start = top + title.height;
  const emphasis = ease(time, 0, 0.37);
  const plate = at(
    954,
    360,
    disc(0, 0, 288, "#ffe6ad") +
      `<circle r="${263 + 6 * emphasis}" fill="none" stroke="${ink}" opacity=".46" stroke-width="3" stroke-dasharray="0.5 17"/>`,
  );
  const intro = caption
    ? line(`M74 ${top - 39}h34`, coral, 10) +
      writeText(fitText(caption, 504, 55, 24), 132, top - 39, ink, "start")
    : "";
  return (
    plate +
    illustrate(subject.icon, time, 954, 360, 469 + 29 * emphasis) +
    intro +
    writeText(title, 72, top + title.height / 2, ink, "start") +
    underline(74, start + 14, title.width * (0.16 + 0.84 * emphasis), coral) +
    writeText(
      explanation,
      74,
      start + 52 + explanation.height / 2 + 15 * (1 - emphasis),
      ink,
      "start",
    )
  );
}

function compare(scene: Extract<Scene, { kind: "compare" }>, time: number) {
  const emphasis = ease(time, 0.35, 0.61);
  const split = 676 - 72 * emphasis;
  const side = (item: typeof scene.left, x: number, i: number, color: string) => {
    const active = i === 0 ? 1 - emphasis : emphasis;
    const t = phase(2 * time - i);
    const label = fitText(item.label, 501, 100, 44);
    const detail = fitText(item.detail, 502, 132, 31, false);
    const shown = i === 0 ? 1 : 0.42 + 0.58 * active;
    return (
      fade(active, disc(x, 301, 123, white)) +
      fade(shown, illustrate(item.icon, t, x, 301, 204 + 35 * active)) +
      writeText(label, x, 465, ink) +
      fade(active, underline(x - label.width / 2, 528, label.width, color)) +
      fade(i === 0 ? 1 : emphasis, writeText(detail, x, 607, ink))
    );
  };
  return (
    shape(`M${split + 39} 0H1280V720H${split - 39}Z`, "#d5f6ed") +
    side(scene.left, 320, 0, coral) +
    side(scene.right, 960, 1, mint)
  );
}

function retrieval(scene: Extract<Scene, { kind: "retrieval" }>, time: number, revealAt: number) {
  const elapsed = revealAt ? phase(time, 0, revealAt) : 1;
  const show = revealAt < 1 && time >= revealAt;
  const reveal = revealAt === 0 ? 1 : show ? ease(time, revealAt, Math.min(1, revealAt + 0.12)) : 0;
  const prepare = revealAt === 0 ? 1 : revealAt === 1 ? 0 : ease(elapsed, 0.84, 1);
  const question = fitText(scene.question, 672, 268, 58);
  const answer = fitText(scene.answer, 674, 221, 45);
  const y = 360 - ((answer.height + 54) * prepare) / 2;
  const track = `<circle r="205" fill="none" stroke="${mint}" stroke-width="7" stroke-dasharray="${Math.PI * 410 * elapsed} 1290" transform="rotate(-90)"/>`;
  return (
    at(267, 360, disc(0, 0, 206, "#233e60") + track) +
    recallArt(elapsed, reveal) +
    writeText(question, 531, y, paper, "start") +
    (show
      ? fade(
          0.24 + 0.76 * reveal,
          writeText(answer, 531, 360 + (question.height + 54) / 2, gold, "start"),
        )
      : "")
  );
}

function simple(scene: Extract<Scene, { kind: "simple" }>, time: number, context: SceneContext) {
  const reveal = phase(context.revealAt ?? 0.58);
  const question = scene.answer !== undefined && (time < reveal || reveal === 1);
  const focus = question ? scene.text : (scene.answer ?? scene.text);
  const caption = scene.answer ? "" : eyebrow(focus, context.topic);
  const label = caption && !labelKey(focus).includes(labelKey(caption));
  const text = fitText(focus, 1000, 272, 68);
  const start = scene.answer && !question ? reveal : 0;
  const extent = 30 + 108 * ease(time, start, start + 0.1);
  const center = label ? 390 : 350;
  const y = center - text.height / 2 - 38;
  return frame(
    question ? ink : paper,
    (label ? writeText(fitText(caption, 980, 52, 30), 640, y - 51, ink) : "") +
      line(`M${640 - extent / 2} ${y}h${extent}`, question ? mint : coral, 8) +
      writeText(text, 640, center, question ? paper : ink),
  );
}

export function renderScene(scene: Scene, progress: number, context: SceneContext): string {
  if (!Number.isFinite(progress) || !Number.isFinite(context.revealAt ?? 0)) {
    throw new RangeError("renderScene requires finite progress and revealAt");
  }
  const data = renderableScene.parse(scene);
  const time = phase(progress);
  const title = "title" in data ? heading(data.title, context.topic) : "";
  switch (data.kind) {
    case "diagram":
      return renderDiagram(data, time, context);
    case "academic":
      return renderAcademic(data, time, context);
    case "simple":
      return simple(data, time, context);
    case "concept":
      return frame(paper, concept(data, time, context.topic));
    case "flow":
      return frame(paper, title + flow(data.steps, time));
    case "cycle":
      return frame(ink, cycle(data, time));
    case "compare":
      return frame("#ffedc1", compare(data, time) + title);
    case "quantities":
      return frame(paper, title + quantities(data, time));
    case "proportion":
      return frame(paper, title + proportion(data, time));
    case "overlap":
      return frame(paper, title + overlap(data, time));
    case "route":
      if (!context.routeStops) throw new Error("A route scene needs word timings");
      return frame(paper, title + route(data, time, context.routeStops));
    case "journey":
      return frame(paper, title + journey(data, time));
    case "worked":
      return frame(paper, title + worked(data, time));
    case "retrieval":
      return frame(ink, retrieval(data, time, phase(context.revealAt ?? 0.58)));
  }
}
