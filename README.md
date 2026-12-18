# LAE · Learn Anything Efficiently

LAE makes a video course from a learning goal. Each topic has a separate video with narration, diagrams and captions.

This branch uses Spanish for new goals. The three example videos use English. See the [English branch](https://github.com/AustinAWay/LEA-1/tree/main) for English courses.

## Watch the lessons

Each lesson takes about 30 seconds. Select a picture to play it. Select **CC** to read the captions.

| [How an atom gets a charge][atom] | [How a bat finds a moth][bat] | [Why objects float in orbit][orbit] |
| :---: | :---: | :---: |
| [![An electron leaves a hydrogen atom. Play the 29-second video.](examples/atoms.png)][atom] | [![A bat receives an echo from a moth. Play the 30-second video.](examples/echolocation.png)][bat] | [![An astronaut releases a pen. Play the 30-second video.](examples/orbit.png)][orbit] |
| [MP4](examples/atoms.mp4) · [CC](examples/atoms.vtt "English captions for the hydrogen lesson") | [MP4](examples/echolocation.mp4) · [CC](examples/echolocation.vtt "English captions for the echolocation lesson") | [MP4](examples/orbit.mp4) · [CC](examples/orbit.vtt "English captions for the free fall lesson") |

[atom]: https://cdn.jsdelivr.net/gh/AustinAWay/LEA-1@5d222d3a84d8e9f3503df0f22a42892b393978f3/examples/atoms.mp4
[bat]: https://cdn.jsdelivr.net/gh/AustinAWay/LEA-1@5d222d3a84d8e9f3503df0f22a42892b393978f3/examples/echolocation.mp4
[orbit]: https://cdn.jsdelivr.net/gh/AustinAWay/LEA-1@5d222d3a84d8e9f3503df0f22a42892b393978f3/examples/orbit.mp4

The [course file](examples/course.json) contains the facts, examples and sources for all three lessons.

## How the pipeline works

For the hydrogen lesson, the learner must explain how a neutral atom gets a positive charge. The lesson shows the two opposite charges first. Then the electron leaves. The number of protons stays the same.

When you start with a goal, LAE follows this sequence.

1. LAE identifies the **skills** that the learner needs first. It saves the list in `01-prerequisites.json`.
2. It collects **sources** in `02-research.json` and checks each quotation against the source page.
3. LAE divides each topic into **facts**. The code calls each fact an *atom*. The file `03-atoms.json` contains these facts.
4. LAE puts the **lessons** in order in `course.json`. Basic skills come first.
5. The **writer** sets the objectives, selects an example and saves the script in `scripts/`.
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
4. Read `topic-001-SCI-1_atom-w72.md` for the first video.

[See how we made the videos](docs/pipeline/README.md#the-three-example-videos) with these prompts, a voice track and diagrams.

## Generate a course

**Live runs use paid services.** To check the scripts before you pay for narration, replace `--questions` with `--stop-after scripts`.

1. Install FFmpeg and ffprobe.
2. Set `MODEL_DRIVER=gateway` and `AI_GATEWAY_API_KEY` in your local `.env` file.
3. [Set up narration](docs/pipeline/README.md#narration) with ElevenLabs or Cartesia.
4. Generate the videos and practice questions.

   ```sh
   pnpm run pipeline --goal "Por qué un átomo de hidrógeno neutro adquiere una carga positiva" \
     --live --questions --out .storage/atoms
   ```

5. Check the files and show the questions.

   ```sh
   pnpm run pipeline --inspect .storage/atoms --verify --quiz
   ```

6. Play `clip-01.mp4` in the run directory. Use `clips.json` for the video sequence.

LAE makes one MP4 file and one VTT caption file for each topic and recap. Each video has a 35-second limit. Use `--continuous` for a single course video.

## Check the installation

Run `pnpm check` to check the types, the code style and the offline tests.

[Run options](docs/pipeline/README.md#run-controls) · [Inspect or replay a run](docs/pipeline/README.md#inspect-or-replay-a-finished-run) · [Agent inputs and outputs](docs/pipeline/agents.md)
