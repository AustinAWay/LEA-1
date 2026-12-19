# Course production

[Course example](../../README.md#try-it-without-credentials) · [Decision diagram](decisions.svg) · [Command options](../../scripts/pipeline/production/args.ts)

## Select the input

| Input | First step | When to use it |
| --- | --- | --- |
| `--goal "…"` | Define the scope. | You need LAE to find sources and plan the lessons. |
| `--produce --course FILE` | Prepare the script prompts. | You have a course file with facts and sources. |
| `--produce --from DIR` | Check the scripts from a previous run. | You have approved scripts and want to add a voice or change the diagrams. |
| `--replay DIR` | Check the files from a previous run. | You want to repeat a run with the same inputs. |

New goals use English. A replay keeps the original language.

## The three example videos

We ran LAE once per lesson with `--goal`, `--session` and `--short-clips`. We supplied local source pages with `--sources`.

Each short concept script has three paragraphs. The first states the rule. The next two explain an example and a non-example. One detail changes, so the same rule gives a different answer.

| What to check | Example | Non-example |
| --- | --- | --- |
| [Pure gold](../../examples/atoms.vtt) · Check each atom. | All six atoms are gold, so the sample is pure gold. | Five atoms are gold and one is copper. With two kinds of atoms, the sample cannot be pure gold. |
| [Echo](../../examples/echolocation.vtt) · What made the second sound? | The sound of one clap bounces off a wall. You hear it again as an echo. | You clap again before the sound returns. Your hands make the second sound. |
| [Falling pen](../../examples/orbit.vtt) · Watch the gap above the floor. | The pen and floor fall together. The gap stays the same, so the pen seems to float. | The floor stays still. The gap gets smaller, so you see the pen drop. |

LAE checks both cases before it writes the script. During [script review](../../src/pipeline/judges/instruction-review.ts), it checks that the narration states the rule and explains why the answer changes.

### Prepare the scripts

The [course file](../../examples/course.json) combines the inputs from all three runs. With `--course`, LAE skips research, course planning and the test with new problems.

1. Start a new session from the root of the repository.

   ```sh
   pnpm run pipeline --produce --course examples/course.json \
     --session --short-clips --stop-after scripts --out .storage/scripts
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
| Script | Does the example show how to apply the rule? A topic script has a target of 64 words and a limit of 72 words. | [Inputs](../../scripts/pipeline/production/writer-inputs.ts) · [Prompts](../../prompts/writing) |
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

Only `apiKey` is necessary. LAE uses this file for live gateway runs. Use `voiceId` to select a different voice.

For Cartesia, set `CARTESIA_API_KEY` in `.env`. Use `CARTESIA_VOICE_ID` to select a voice. LAE uses Cartesia if there is no ElevenLabs file. A Cartesia profile with `--voice` takes priority.

### Try narration without a paid voice account

To test the pipeline before you set up a voice, add `--voice system`. LAE then narrates with the voice that is built into your computer. You need no voice account or key, and narration costs nothing. The scripts and checks still use the AI gateway.

**This option is for testing only.** The built-in voices sound robotic, and on macOS the caption timings are estimates. Use [Kokoro](#narrate-for-free-with-kokoro), ElevenLabs or Cartesia for courses that you publish.

```sh
pnpm run pipeline --goal "..." --live --short-clips --voice system --out .storage/atoms
```

- **Windows** uses the Windows speech voices through Windows PowerShell. Windows reports where each word starts, so the captions match the speech.
- **macOS** uses `say`. LAE estimates the word timings from the length of each word.
- **Other systems** use the bundled eSpeak NG voice.

To choose a voice, set `SYSTEM_VOICE` in `.env` to its name, such as `Microsoft Zira Desktop` on Windows or `Samantha` on macOS. To list the Windows voices, run this command in PowerShell.

```powershell
Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices().VoiceInfo.Name
```

### Narrate for free with Kokoro

[Kokoro](https://github.com/thewh1teagle/kokoro-onnx) is a free neural voice that runs on an ordinary CPU and sounds natural enough to publish. Add `--voice kokoro` to use it. Like the built-in voice, it needs no voice account and narration costs nothing. The scripts and checks still use the AI gateway.

LAE does not install Kokoro. You install it once on your computer, with Python 3.10 or later.

1. Install the package. It takes about 150 MB.

   ```sh
   pip install kokoro-onnx
   ```

2. Download `kokoro-v1.0.onnx` (310 MB) and `voices-v1.0.bin` (27 MB) from the [model files release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) into `.storage/kokoro/` in this repository. For a smaller download, use `kokoro-v1.0.int8.onnx` (about 90 MB) and set `KOKORO_MODEL=kokoro-v1.0.int8.onnx`.
3. Run the pipeline.

   ```sh
   pnpm run pipeline --goal "..." --live --short-clips --voice kokoro --out .storage/atoms
   ```

Kokoro speaks each sentence separately, so LAE knows exactly where every sentence starts and places the words inside it by their length. If your model reports phoneme durations, LAE uses them to place each word exactly.

| Setting in `.env` | Effect |
| --- | --- |
| `KOKORO_VOICE` | The voice, such as `af_heart` (the default), `am_michael` or `bf_emma`. Voices that start with `b` speak British English. |
| `KOKORO_SPEED` | The speaking rate. `1` is the default and `0.9` is slower. |
| `KOKORO_DIR` | The folder with the model files, instead of `.storage/kokoro`. |
| `KOKORO_MODEL`, `KOKORO_VOICES` | Other file names for the model or the voices. |
| `KOKORO_PYTHON` | The Python that has `kokoro-onnx`, such as a virtual environment's `python`. The default is `python` on Windows and `python3` elsewhere. |

The Kokoro model and voices are released under the Apache 2.0 license, and `kokoro-onnx` under MIT.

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
