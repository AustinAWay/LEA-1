import { expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import { splitPassages, unreadableReason } from "./clean.ts";

it("counts sentence and English shares over body words, including the exact cutoffs", () => {
  const line = (english: number, other: number) =>
    ("the ".repeat(english) + "river ".repeat(other)).trim();
  const body = line(0, 100);
  const page = (first: number) => `# ${line(0, 200)}\n${line(first, 100 - first)}.”\n${body}`;
  expect(unreadableReason(page(30))).toBeNull();
  expect(unreadableReason(page(29))).toBe("not in English");
  expect(unreadableReason(`${page(30)} more`)).toBe("mostly not sentences");
  expect(unreadableReason(`# ${body}\n${line(149, 0)}.`)).toBe("only 149 words of text");
});

it("admits Spanish and English sources for Spanish courses with the same page quality bar", () => {
  const spanish = "«¿Cómo cambió el cultivo del maíz en las tierras de la región?»";
  const page = Array(15).fill(spanish).join("\n");
  expect(unreadableReason(page)).not.toBeNull();
  withContentLanguage("es", () => {
    expect(unreadableReason(page)).toBeNull();
    expect(
      unreadableReason(
        "La fotosíntesis transforma la energía de la luz en energía química. ".repeat(15),
      ),
    ).toBeNull();
    expect(
      unreadableReason("La fotosintesi trasforma la luce del sole in energia chimica. ".repeat(16)),
    ).not.toBeNull();
    expect(
      unreadableReason("The people of the region grew maize near the river. ".repeat(16)),
    ).toBeNull();
    expect(
      unreadableReason(
        "Les habitants de la région ont cultivé la terre près de la rivière. ".repeat(12),
      ),
    ).not.toBeNull();
    expect(unreadableReason(spanish)).toMatch(/only .* words/);
    expect(unreadableReason("Los cultivos de la región\n".repeat(40))).toBe("mostly not sentences");
  });
  expect(unreadableReason(page)).not.toBeNull();
});

it("keeps closing Spanish quotation marks with their sentences in long passages", () => {
  const sentence = "«¿Qué aprendieron los niños sobre el maíz de la región?»";
  const page = Array(42).fill(sentence).join(" ");
  const passages = withContentLanguage("es", () => splitPassages(page));
  expect(passages.length).toBeGreaterThan(1);
  expect(passages.every((p) => p.text.startsWith("«") && p.text.endsWith("»"))).toBe(true);
  expect(passages.map((p) => p.text).join(" ")).toBe(page);
});

it("packs short lines up to 200 words and resets suspect flags on the next heading", () => {
  const line = "The café’s cooks prepare well-known dishes for the local market.";
  const full = Array(20).fill(line).join("\n");
  const input = [
    full,
    "Only five short words here.",
    "# Other\u200b",
    full,
    line,
    "# Plain",
    line,
  ].join("\n");
  expect(splitPassages(input)).toEqual([
    { heading: null, text: full, suspect: false },
    { heading: "Other", text: full, suspect: true },
    { heading: "Other", text: line, suspect: true },
    { heading: "Plain", text: line, suspect: false },
  ]);
});

it("keeps a 400-word paragraph intact and splits a longer one at sentence boundaries", () => {
  const sentence = "The crops of the region changed over time in Europe.";
  const chunk = sentence.repeat(20);
  const body = chunk.repeat(2);
  const retained = "Six words follow the long line.";
  expect(splitPassages(body).map((p) => p.text)).toEqual([body]);
  expect(splitPassages(`${body}${sentence}\n${retained}`).map((p) => p.text)).toEqual([
    chunk,
    chunk,
    `${sentence}\n${retained}`,
  ]);
});
