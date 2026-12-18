# LEA · Español

Teach a topic in Spanish with short, individually playable videos. LEA teaches prerequisites first, checks claims against sources and makes a **separate video for each topic and recap**. Each clip targets 30 seconds and includes timed captions.

[![Course production from prerequisites through script review to separate videos](docs/pipeline/overview.svg)](docs/pipeline/decisions.svg)

[Full decision flow](docs/pipeline/decisions.svg) · [Prompts and checks](docs/pipeline/README.md) · [Agent inputs and outputs](docs/pipeline/agents.md)

This branch generates Spanish lessons. The [English release](https://github.com/AustinAWay/LEA-1/tree/main) lives on `main`.

## Try it without credentials

Use Node.js 24 and pnpm 12.25.1. This example prepares three writing prompts for a sample lesson on distance and displacement. It stops before any model calls or rendering.

```sh
nvm install
corepack enable
pnpm install --frozen-lockfile
pnpm run pipeline --produce --course scripts/pipeline/fixtures/rail-course.json --out .storage/demo
pnpm run pipeline --inspect .storage/demo --verify
```

Open `.storage/demo/runs/run-*/writing/prompts/` to read the inputs.

## Generate a course

New goals default to Spanish. Use `--language en` for an English goal. Replays keep their recorded language. Live runs use paid services. Install FFmpeg and set `MODEL_DRIVER=gateway` and `AI_GATEWAY_API_KEY` in a local `.env`. Configure a [private voice profile](docs/pipeline/README.md#narration) for ElevenLabs or set `CARTESIA_API_KEY` for Cartesia.

```sh
pnpm run pipeline --goal "Cómo se identifica un elemento por sus protones" \
  --live --questions --out .storage/atoms
pnpm run pipeline --inspect .storage/atoms --verify --quiz
```

Open the run directory printed by the CLI. Play `clip-01.mp4` with `clip-01.vtt`. Follow `clips.json` for the rest. Each clip has a 35-second limit, including pauses.

Use `--stop-after scripts` to review the writing before narration, `--continuous` for a single movie or `--help` for every option.

## Verify

Run `pnpm check` for strict TypeScript, lint and the offline test suite. Video rendering requires FFmpeg and ffprobe on your PATH. For the optional rail animation, install Python 3, Pycairo and NumPy. The standard academic renderer uses Node.js and FFmpeg.

Keep private keys and generated runs outside Git. Review the source material, audio and images before publishing a lesson.
