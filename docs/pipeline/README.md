# Course production

[Full decision flow](decisions.svg) · [CLI](../../scripts/pipeline/production/args.ts) · [Run the example](../../README.md#try-it-without-credentials)

## How a lesson is made

| Step | What LEA checks | Code |
| --- | --- | --- |
| Scope | Split the goal into teachable skills. Trace missing foundations and order their dependencies. | [Goal](../../src/pipeline/goal/depth/run.ts) |
| Research | Verify quotes against the retrieved pages. Require three eligible publishers by default. Keep assessment cases hidden from the writer. | [Sources](../../scripts/pipeline/production/references.ts) |
| Script | Select objectives, check a worked example and plan the explanation. A topic aims for 64 words with a 72-word ceiling. Spanish recaps that cover three or more members can use up to 80 words. | [Inputs](../../scripts/pipeline/production/writer-inputs.ts) · [Prompts](../../src/pipeline/prompts) |
| Review | Run deterministic checks and model reviews. Repair the first blocking issue and restart at coverage. Hold unresolved scripts. | [Checks](../../src/pipeline/gates) · [Writer](../../scripts/pipeline/production/scripts.ts) |
| Transfer | Test new cases against the approved scripts. With `--questions`, check practice items with and without the source facts. | [Transfer](../../scripts/pipeline/production/transfer.ts) · [Practice](../../scripts/pipeline/production/questions.ts) |
| Narration | Match the approved text, word timings and audio. | [Voice](../../scripts/pipeline/production/narrate.ts) |
| Video | Review each diagram, time the reveals and render each script from frame zero. | [Motion](../../src/pipeline/video/motion/director.ts) · [Clips](../../scripts/pipeline/production/clips.ts) |

The [production runner](../../scripts/pipeline/production/produce.ts) controls the sequence, retries and files. Models supply structured answers. Session mode exchanges requests and replies through files. Inspect `writing/inputs.json` and `writing/prompts/` for the inputs to a specific run.

The [writer](../../prompts/writing) and [reviewers](../../prompts/review) run from this checkout. Each manifest records the template revision and a separate hash for each prepared request. Replay requires matching inputs.

## Run controls

| Option | Effect |
| --- | --- |
| `--prerequisites assume` | Skip expansion when the learner already knows the foundations. |
| `--max-atoms N` | Bound the scope. A missing required foundation can block the course. |
| `--stop-after storyboard` | Inspect proof frames before encoding. |
| `--takes DIR` | Supply each approved script’s timestamped ElevenLabs JSON or MP3 and word timings. |
| `--style simple` | Use the built-in scene templates. Academic diagrams are the default. |
| `--continuous` | Produce one chaptered movie for a new run. |

## Optional code exercises

For HTML exercises, install Chromium with `pnpm exec playwright install chromium`. The Linux runner requires a delegated cgroup v2 directory with the memory controller enabled. Set `SOLUTION_CHECK_CGROUP` to its absolute path. Exercises that cannot pass isolated checks are rejected.

## Narration

For live ElevenLabs narration, create `~/.config/lea/elevenlabs.json` outside the checkout. Restrict access to your account. Only `apiKey` is required.

```json
{"apiKey": "your-key", "maxCharacters": 2000}
```

The CLI uses this profile automatically for live gateway runs. Spanish narration defaults to Darian, the male voice in the Atoms demo. Set `voiceId` to choose a different speaker. The character limit applies to narration only. Research and writing can incur costs first.

With no profile, the CLI uses Cartesia. Set `CARTESIA_API_KEY` in `.env`. Set `CARTESIA_VOICE_ID` to choose a different speaker. A Cartesia profile passed with `--voice` takes priority. Supplied audio and offline replay skip live narration.

## Inspect or replay a finished run

```sh
pnpm run pipeline --inspect .storage/atoms --verify
pnpm run pipeline --inspect .storage/atoms --publishers
pnpm run pipeline --inspect .storage/atoms --at 6 --still .storage/frame.png
pnpm run pipeline --replay .storage/atoms --out .storage/rebuilt
```

Replay uses stored responses, narration and the recorded presentation. Keep the entire original run. A blocked run records its stage and reason in `production.json`.

`clips.json` lists the playback order. `lesson.sources.json` uses course time and records each clip’s offset. Practice links in `lesson.solutions.json` use the individual video’s clock. Share `lesson.questions.json` separately to keep answers hidden.
