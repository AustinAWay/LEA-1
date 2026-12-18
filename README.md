# LAE · Learn Anything Efficiently

LAE crea cursos en español. Cada tema tiene un video con narración, diagramas y subtítulos.

Para crear cursos en inglés, usa la [rama principal](https://github.com/AustinAWay/Speedrun/tree/main).

## Tres lecciones breves de ciencias

Cada video explica una idea en unos 30 segundos. Selecciona una imagen para ver el video. Selecciona **CC** para leer los subtítulos.

| [El tamaño de un átomo][atomo] | [Cómo se forma un eco][eco] | [Un bolígrafo en órbita][orbita] |
| :---: | :---: | :---: |
| [![Una ampliación muestra los átomos de una hoja de papel de aluminio.](examples/atoms.png)][atomo] | [![El sonido que emite el murciélago rebota en la polilla y vuelve al murciélago.](examples/echolocation.png)][eco] | [![Un bolígrafo y el piso de una nave caen juntos.](examples/orbit.png)][orbita] |
| [MP4](examples/atoms.mp4) · [CC](examples/atoms.vtt "Subtítulos en español sobre los átomos") | [MP4](examples/echolocation.mp4) · [CC](examples/echolocation.vtt "Subtítulos en español sobre el eco") | [MP4](examples/orbit.mp4) · [CC](examples/orbit.vtt "Subtítulos en español sobre el bolígrafo en órbita") |

[atomo]: https://cdn.jsdelivr.net/gh/AustinAWay/Speedrun@a9617c9fe1164dcfc4ee7137ad9deadfa6e72db3/examples/atoms.mp4
[eco]: https://cdn.jsdelivr.net/gh/AustinAWay/Speedrun@a9617c9fe1164dcfc4ee7137ad9deadfa6e72db3/examples/echolocation.mp4
[orbita]: https://cdn.jsdelivr.net/gh/AustinAWay/Speedrun@a9617c9fe1164dcfc4ee7137ad9deadfa6e72db3/examples/orbit.mp4

El [archivo del curso](examples/course.json) contiene los conceptos, los ejemplos y las fuentes de las tres lecciones.

## Cómo funciona LAE

La primera lección muestra el tamaño de un átomo. De lado, una hoja de papel de aluminio parece una línea. Entre las dos caras de la hoja caben miles de átomos, uno sobre otro.

Cuando indicas un objetivo, LAE sigue estos pasos.

1. Identifica los **conocimientos previos** que necesita el estudiante. Guarda la lista en `01-prerequisites.json`.
2. Registra las **fuentes** en `02-research.json`. Compara cada cita con el texto original.
3. Divide cada tema en **ideas básicas**. En el código, cada idea se llama `atom`. El archivo `03-atoms.json` contiene estas ideas.
4. Ordena las **lecciones** en `course.json`. Los conceptos básicos van primero.
5. Define los objetivos, elige un ejemplo y prepara un **guion** por tema. Guarda los guiones en `scripts/`.
6. **Revisa el guion**. Comprueba la exactitud de los datos, la claridad y la explicación de cada objetivo. Guarda los resultados en `06-screens.json`.
7. Comprueba si la explicación permite resolver un **problema nuevo**. Registra el resultado en `06-transfer.json`.
8. Sincroniza los diagramas y los subtítulos con la **narración**. El archivo `clips.json` indica el orden de los videos.

Si el guion falla una prueba, LAE corrige el primer error y repite todas las pruebas. Si el error persiste tras el último intento, LAE se detiene antes de generar el audio.

[![Desde el objetivo hasta el video. Selecciona el diagrama para ver cada decisión.](docs/pipeline/overview.svg)](docs/pipeline/decisions.svg)

[Diagrama completo](docs/pipeline/decisions.svg) · [Pasos y código](docs/pipeline/README.md) · [Instrucciones de redacción](prompts/writing) · [Criterios de revisión](prompts/review)

## Prueba sin claves

Usa el archivo del curso para preparar las instrucciones de los tres guiones. Esta prueba termina antes de la primera solicitud a un modelo de IA.

1. Instala las dependencias con Node.js 24 y pnpm 12.25.1. Estos comandos usan `nvm`.

   ```sh
   nvm install
   corepack enable
   pnpm install --frozen-lockfile
   ```

2. Prepara las instrucciones en español y verifica los archivos.

   ```sh
   pnpm run pipeline --produce --language es --course examples/course.json --out .storage/ejemplo
   pnpm run pipeline --inspect .storage/ejemplo --verify
   ```

3. Abre `writing/prompts/` en el directorio que indica el comando.
4. Lee `topic-001-SCI-1_atom-w72.md` para ver las instrucciones de la primera lección.

[Consulta cómo generamos los tres videos](docs/pipeline/README.md#los-tres-videos-de-ejemplo) a partir de estas instrucciones.

## Cómo generar un curso

**Los servicios en línea tienen un costo.** Para revisar los guiones antes de pagar por la voz, sustituye `--questions` por `--stop-after scripts`.

1. Instala FFmpeg y ffprobe.
2. Define `MODEL_DRIVER=gateway` y `AI_GATEWAY_API_KEY` en el archivo local `.env`.
3. [Configura la voz](docs/pipeline/README.md#voz) con ElevenLabs o Cartesia.
4. Genera los videos y las preguntas de práctica.

   ```sh
   pnpm run pipeline --language es --goal "El tamaño de un átomo en comparación con el grosor del papel de aluminio" \
     --live --questions --out .storage/atomos
   ```

5. Verifica los archivos y consulta las preguntas.

   ```sh
   pnpm run pipeline --inspect .storage/atomos --verify --quiz
   ```

6. Abre `clip-01.mp4` en el directorio del curso. Consulta `clips.json` para ver la secuencia.

LAE genera un archivo MP4 y un archivo de subtítulos VTT por cada tema y resumen. Cada video tiene un límite de 35 segundos. Para generar un solo video del curso, usa `--continuous`.

## Verifica la instalación

Ejecuta `pnpm check` para comprobar los tipos, revisar el estilo del código y ejecutar las pruebas locales.

[Opciones](docs/pipeline/README.md#opciones) · [Verificación y reproducción](docs/pipeline/README.md#verifica-un-curso) · [Entradas y salidas de los agentes](docs/pipeline/agents.md)
