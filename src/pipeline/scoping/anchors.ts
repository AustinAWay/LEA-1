import { PromptBlock, prompt } from "../atoms/prompt.ts";
import { inSpanish } from "../language.ts";
import type { SearchHit, WebSearch } from "../model/stand-ins/search.ts";
import { MAX_QUERY_LENGTH, searchQuery } from "../research/query.ts";

const ANCHOR_HITS = 3;
const ANCHOR_CHARACTERS = 2500;

export interface Anchor {
  readonly label: string;
  readonly title: string;
  readonly link: string;
  readonly text: string;
}

export const ANCHOR_PROBES = ["found", "none_found", "failed", "skipped"] as const;
export type AnchorProbe = (typeof ANCHOR_PROBES)[number];

const anchorLabel = (index: number) => `p${index + 1}`;

interface ProbeResult {
  readonly anchors: Anchor[];
  readonly probe: AnchorProbe;
}

export async function probeAnchors(
  goal: string,
  search?: WebSearch,
  subjects: readonly string[] = [],
): Promise<ProbeResult> {
  if (search === undefined) {
    console.warn("scoping: anchor probe skipped because this model driver has no search service");
    return { anchors: [], probe: "skipped" };
  }
  let hits: SearchHit[];
  try {
    const suffix = inSpanish()
      ? " programa oficial o temario del curso"
      : " official syllabus or course outline";
    const subject =
      goal.length + suffix.length > MAX_QUERY_LENGTH
        ? subjects.find((s) => s.trim() && searchQuery.safeParse(s + suffix).success)
        : goal;
    if (!subject) return { anchors: [], probe: "skipped" };
    hits = await search(subject + suffix);
  } catch (error) {
    console.warn("scoping: anchor probe failed", error);
    return { anchors: [], probe: "failed" };
  }
  const anchors = hits.slice(0, ANCHOR_HITS).map((hit, index) => ({
    label: anchorLabel(index),
    title: hit.title,
    link: hit.url,
    text: hit.text.slice(0, ANCHOR_CHARACTERS),
  }));
  return { anchors, probe: anchors.length > 0 ? "found" : "none_found" };
}

export function anchorsBlock(anchors: readonly Anchor[]) {
  if (anchors.length === 0) return prompt`No published outline was found.`;
  return PromptBlock.join(
    anchors.map(
      (a) => prompt`${PromptBlock.reference(a.label)}. ${a.title} (${a.link})
${a.text}`,
    ),
    "\n\n",
  );
}
