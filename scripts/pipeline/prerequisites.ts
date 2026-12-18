import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  type PrerequisiteMode,
  prerequisiteMode,
} from "../../src/pipeline/goal/depth/prerequisites.ts";
import { readJsonFile } from "../../src/pipeline/run/json-file.ts";

const metadata = z.object({
  prerequisites: prerequisiteMode.default("assume"),
  language: z.enum(["en", "es"]).optional(),
  driver: z.string().optional(),
});

export function recordingSettings(recordings: string | null) {
  if (!recordings) return null;
  const path = join(recordings, "recording.json");
  return metadata.parse(existsSync(path) ? readJsonFile(path) : {});
}

export function prerequisitePolicy(
  explicit: string | undefined,
  saved: ReturnType<typeof recordingSettings>,
): PrerequisiteMode {
  if (explicit !== undefined) {
    const mode = prerequisiteMode.safeParse(explicit);
    if (!mode.success) throw new Error("--prerequisites expects teach or assume");
    return mode.data;
  }
  return saved?.prerequisites ?? "teach";
}
