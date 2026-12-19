# LAE · Learn Anything Efficiently

LAE makes a video course from a learning goal. Each topic has a separate video with narration, diagrams and captions.

This branch uses English. For courses in Spanish, use the [Spanish branch](https://github.com/AustinAWay/Speedrun/tree/spanish).

## Three short science lessons

Each video explains one idea in about 30 seconds. Select a picture to play the video. Select **CC** to read the captions.

| [Is it pure gold?][atom] | [Is the second sound an echo?][bat] | [Does the pen seem to float?][orbit] |
| :---: | :---: | :---: |
| [![A drawing shows six atoms. One copper atom replaces a gold atom.](examples/atoms.png)][atom] | [![The sound of a clap bounces off a wall and returns to the listener.](examples/echolocation.png)][bat] | [![The gap between the pen and the floor stays the same as both fall.](examples/orbit.png)][orbit] |
| [MP4](examples/atoms.mp4) · [CC](examples/atoms.vtt "English captions for pure gold") | [MP4](examples/echolocation.mp4) · [CC](examples/echolocation.vtt "English captions for echoes") | [MP4](examples/orbit.mp4) · [CC](examples/orbit.vtt "English captions for the falling pen") |

[atom]: https://cdn.jsdelivr.net/gh/AustinAWay/Speedrun@df749583c9f0c06c5aa430e4bbe663d7341bd386/examples/atoms.mp4
[bat]: https://cdn.jsdelivr.net/gh/AustinAWay/Speedrun@df749583c9f0c06c5aa430e4bbe663d7341bd386/examples/echolocation.mp4
[orbit]: https://cdn.jsdelivr.net/gh/AustinAWay/Speedrun@df749583c9f0c06c5aa430e4bbe663d7341bd386/examples/orbit.mp4

The [course file](examples/course.json) combines the facts and sources from all three lessons.

## How the pipeline works

In the first lesson, each dot in a drawing stands for one tiny atom. Check all six. If each atom is gold, the sample is pure gold. Replace one with a copper atom and the sample is no longer pure gold.

When you start with a goal, LAE follows this sequence.

1. LAE identifies the **skills** that the learner needs first. It saves the list in `01-prerequisites.json`.
2. It collects **sources** in `02-research.json` and checks each quotation against the source page.
3. LAE divides each topic into **facts**. The code calls each fact an *atom*. The file `03-atoms.json` contains these facts.
4. LAE puts the **lessons** in order in `course.json`. Basic skills come first.
5. The **writer** sets the objectives and saves each script in `scripts/`. For a short concept lesson, it states a rule and explains two cases that differ in one detail.
6. LAE checks the **script** for accuracy, clarity and coverage of the objectives. It saves the results in `06-screens.json`.
7. LAE tests the explanation with a **new problem**. It records the result in `06-transfer.json`.
8. LAE matches the diagrams and captions to the **narration**. The file `clips.json` gives the video sequence.

If a script fails a check, LAE corrects the first problem. It then repeats all the checks. If the script still fails after the last attempt, LAE stops before narration.

[![LAE checks each script before it makes a video. Select the diagram to see each decision.](docs/pipeline/overview.svg)](docs/pipeline/decisions.svg)

[Full diagram](docs/pipeline/decisions.svg) · [Steps and source code](docs/pipeline/README.md) · [Script prompts](prompts/writing) · [Review prompts](prompts/review)

## Try it without credentials

Use the course file to prepare three prompts. This command stops before the first request to an AI model.

1. Install the dependencies with Node.js 24 and pnpm 12.25.1. These commands use `nvm`.

   ```sh
   nvm install
   corepack enable
   pnpm install --frozen-lockfile
   ```

2. Prepare the prompts and check the files.

   ```sh
   pnpm run pipeline --produce --course examples/course.json --out .storage/demo
   pnpm run pipeline --inspect .storage/demo --verify
   ```

3. Open `writing/prompts/` in the run directory that the command shows.
4. Open the file that starts with `topic-001-` for the first lesson.

[See how we made the videos](docs/pipeline/README.md#the-three-example-videos) and how to make new versions from the course file.

## Generate a course

**Live runs use paid services.** To check the scripts before you pay for narration, replace `--questions` with `--stop-after scripts`.

To narrate without a paid voice account, skip step 3 and add `--voice kokoro` to the command in step 4. LAE then uses [Kokoro](docs/pipeline/README.md#narrate-for-free-with-kokoro), a free natural voice that you install once. To test quickly with no install, use `--voice system` for [your computer's built-in voice](docs/pipeline/README.md#try-narration-without-a-paid-voice-account).

1. Install FFmpeg and ffprobe.
2. Set `MODEL_DRIVER=gateway` and `AI_GATEWAY_API_KEY` in your local `.env` file.
3. [Set up narration](docs/pipeline/README.md#narration) with ElevenLabs or Cartesia.
4. Generate the videos and practice questions.

   ```sh
   pnpm run pipeline --goal "Tell whether a sample is pure gold by checking each atom in a drawing" \
     --live --short-clips --questions --out .storage/atoms
   ```

5. Check the files and show the questions.

   ```sh
   pnpm run pipeline --inspect .storage/atoms --verify --quiz
   ```

6. Play `clip-01.mp4` in the run directory. Use `clips.json` for the video sequence.

LAE makes one MP4 file and one VTT caption file for each topic and recap. Each video has a 35-second limit. For a single course video, replace `--short-clips` with `--continuous`.

## Check the installation

Run `pnpm check` to check the types, the code style and the offline tests.

[Run options](docs/pipeline/README.md#run-controls) · [Inspect or replay a run](docs/pipeline/README.md#inspect-or-replay-a-finished-run) · [Agent inputs and outputs](docs/pipeline/agents.md)

## License

The [MIT License](LICENSE) covers the original code, prompts, documentation and examples. See [NOTICE](NOTICE) for third-party material.
