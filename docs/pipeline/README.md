# Course production

[Course example](../../README.md#try-it-without-credentials) · [Decision diagram](decisions.svg) · [Command options](../../scripts/pipeline/production/args.ts)

## Select the input

| Input | First step | When to use it |
| --- | --- | --- |
| `--goal "…"` | Define the scope. | You need LAE to find sources and plan the lessons. |
| `--produce --course FILE` | Prepare the script prompts. | You have a course file with facts and examples. |
| `--produce --from DIR` | Check the scripts from a previous run. | You have approved scripts and want to add a voice or change the diagrams. |
| `--replay DIR` | Check the files from a previous run. | You want to repeat a run with the same inputs. |

New goals use Spanish. Add `--language en` for English. A replay keeps the original language.

## The three example videos

The [course file](../../examples/course.json) contains one unit with three lessons. Each lesson has one topic. A topic specifies the facts, the example, a common error and the source.

| Lesson | What changes | What stays the same |
| --- | --- | --- |
| [Hydrogen](../../examples/atoms.vtt) | The electron leaves the atom. | The nucleus still has one proton. |
| [Echolocation](../../examples/echolocation.vtt) | The moth moves closer. The echo returns sooner. | Sound travels at the same speed. |
| [Free fall](../../examples/orbit.vtt) | The astronaut releases the pen. | The pen and the floor fall at almost the same rate. |

These videos use a course file. With this input, LAE skips the search for sources and the test with new problems. The video files include English narration and captions.

### Prepare the scripts

1. Start a session from the root of the repository.

   ```sh
   pnpm run pipeline --produce --course examples/course.json \
     --session --stop-after scripts --out .storage/scripts
   ```

2. Open the first `*.request.json` file in the `exchange/` directory of the run.
3. Use the instructions in `system` and the material in `user` to prepare the answer.
4. Save the answer in the file that `responseFile` specifies. Use the fields in `responseFields`.
5. Repeat steps 2 through 4 for each new request.
6. Check `06-screens.json` for the results. Read the approved text in `scripts/`.

In session mode, LAE waits for each answer. An AI assistant supplied the answers for these examples. The [session code](../../scripts/pipeline/production/exchange.ts) checks that each answer matches its request.

### Add the voice and diagrams

The repository contains the final videos. To make new versions, supply your own audio and diagrams.

1. Put the audio and word times for each script in `.storage/takes/`. Use the name of the script without `.txt`.

   For example, use `001-atom.mp3` and `001-atom.words.json` for `001-atom.txt`. LAE also accepts an ElevenLabs JSON file with audio and word times.

2. Put `board.json` and its images in `.storage/art/`. The [renderer](../../src/pipeline/video/motion/academic.ts) starts each scene at a word in the script.
3. Make the videos from the approved scripts.

   ```sh
   pnpm run pipeline --produce --session --from .storage/scripts \
     --takes .storage/takes --academic .storage/art --out .storage/videos
   pnpm run pipeline --inspect .storage/videos --verify
   ```

4. Open `clips.json` to find each MP4 file and its captions.

## How LAE checks a new goal

The [production code](../../scripts/pipeline/production/produce.ts) controls the steps, the checks and the number of attempts. A model supplies answers to individual requests.

| Step | Check | Code |
| --- | --- | --- |
| Scope | Which skills must the learner know first? | [Prerequisites](../../src/pipeline/goal/depth/run.ts) |
| Research | Does the source page contain the quotation? By default, LAE requires three eligible publishers. | [Evidence](../../src/pipeline/goal/depth/admit.ts) · [Quotations](../../scripts/pipeline/production/references.ts) |
| Script | Does the example show how to apply the rule? A topic script has a target of 64 words and a limit of 72 words. A Spanish recap can have 80 words if it covers at least three topics. | [Inputs](../../scripts/pipeline/production/writer-inputs.ts) · [Prompts](../../prompts/writing) |
| Review | Does the script teach each objective? Are the facts correct? Can the learner follow each step? | [Code checks](../../src/pipeline/gates) · [Model checks](../../prompts/review) |
| Test | Can a learner use the script to solve a problem that the writer did not see? | [New problems](../../scripts/pipeline/production/transfer.ts) |
| Practice | Does each question have a correct answer? LAE checks the questions with and without the source facts. | [Questions](../../scripts/pipeline/production/questions.ts) |
| Voice | Does the audio match the approved text and word times? | [Narration](../../scripts/pipeline/production/narrate.ts) |
| Video | Do the diagrams match the narration? Does each video start at zero? | [Diagrams](../../src/pipeline/video/motion/director.ts) · [Videos](../../scripts/pipeline/production/clips.ts) |

For each script, `writing/inputs.json` identifies the prompt and its checksum. The [writer](../../scripts/pipeline/production/scripts.ts) records each exchange in `06-exchanges.json`. If a check stops a run, read the reason in `production.json`.

## Run controls

| Option | Effect |
| --- | --- |
| `--prerequisites assume` | LAE assumes that the learner knows the basic skills. |
| `--max-atoms N` | Sets the maximum number of facts. LAE can stop if this limit excludes a necessary fact. |
| `--stop-after scripts` | Stops before narration. Omit `--questions` for this option. |
| `--questions` | Adds practice questions to a run that starts with `--goal`. |
| `--stop-after storyboard` | Makes sample frames for inspection before LAE makes the videos. |
| `--style simple` | Uses scene templates. The default style for short videos uses diagrams. |
| `--continuous` | Makes one video with chapters for a new run. |

## Narration

**Live runs can cost money before narration starts.** The character limit applies only to speech.

For ElevenLabs, create `~/.config/lea/elevenlabs.json` outside the repository. Give only your account access to this file. Replace `your-key` with your API key.

```json
{"apiKey": "your-key", "maxCharacters": 2000}
```

Only `apiKey` is necessary. LAE uses this file for live gateway runs. The default Spanish voice is Darian. Use `voiceId` to select a different voice.

For Cartesia, set `CARTESIA_API_KEY` in `.env`. Use `CARTESIA_VOICE_ID` to select a voice. LAE uses Cartesia if there is no ElevenLabs file. A Cartesia profile with `--voice` takes priority.

Keep keys and run directories out of Git.

## Inspect or replay a finished run

Use the output directory from the [live example](../../README.md#generate-a-course).

```sh
pnpm run pipeline --inspect .storage/atoms --verify
pnpm run pipeline --inspect .storage/atoms --publishers
pnpm run pipeline --inspect .storage/atoms --at 6 --still .storage/frame.png
pnpm run pipeline --replay .storage/atoms --out .storage/rebuilt
```

The third command saves the frame at 6 seconds. The last command uses the original answers, narration and diagrams. Keep the complete run directory for a replay.

| File | Contents |
| --- | --- |
| `clips.json` | Video sequence, file names and times |
| `lesson.sources.json` | Source facts and the start time of each video in the course |
| `lesson.questions.json` | Practice questions for learners |
| `lesson.solutions.json` | Answers and times relative to the start of each video |

Share only the questions file with learners if you want to keep the answers private.

## Optional tools

For the rail animation, install Python 3, Pycairo and NumPy. The default renderer uses Node.js, FFmpeg and ffprobe.

For HTML exercises, install Chromium with `pnpm exec playwright install chromium`. The Linux runner needs a delegated cgroup v2 directory with the memory controller. Set `SOLUTION_CHECK_CGROUP` to its absolute path. LAE rejects an exercise if the isolated checks fail.
