# Producción de cursos

[Prueba sin claves](../../README.md#prueba-sin-claves) · [Diagrama de decisiones](decisions.svg) · [Opciones de la línea de comandos](../../scripts/pipeline/production/args.ts)

## Elige el punto de partida

| Entrada | Primer paso | Cuándo usarla |
| --- | --- | --- |
| `--goal "…"` | Definir el alcance. | Quieres que LAE busque fuentes y organice las lecciones. |
| `--produce --course ARCHIVO` | Preparar las instrucciones para los guiones. | Ya tienes un archivo con datos y fuentes. |
| `--produce --from DIRECTORIO` | Verificar los guiones de una ejecución anterior. | Quieres añadir la voz o cambiar los diagramas. |
| `--replay DIRECTORIO` | Verificar los archivos de una ejecución anterior. | Quieres repetir el proceso con los mismos datos. |

Los objetivos nuevos usan español por defecto. Si partes de un archivo de curso, indica `--language es`. Al reanudar o repetir una ejecución, LAE conserva el idioma original.

## Los tres videos de ejemplo

Ejecutamos LAE una vez por lección con `--goal`, `--session` y `--short-clips`. Con `--sources` indicamos dónde buscar las copias locales de las fuentes.

Cada guion breve sobre un concepto tiene tres párrafos. El primero enuncia la regla. Los dos siguientes explican un ejemplo y un contraejemplo. Solo cambia el detalle que determina la respuesta.

| Qué observar | Ejemplo | Contraejemplo |
| --- | --- | --- |
| [Oro puro](../../examples/atoms.vtt) · Observa cada átomo. | Los seis átomos son de oro, así que la muestra es de oro puro. | Cinco átomos son de oro y uno es de cobre. Con dos tipos de átomos, la muestra no puede ser de oro puro. |
| [Eco](../../examples/echolocation.vtt) · ¿Qué produjo el segundo sonido? | El sonido de una palmada rebota en una pared. Vuelves a oírlo como un eco. | Das otra palmada antes de que vuelva el sonido. Tus manos producen el segundo sonido. |
| [Caída de un bolígrafo](../../examples/orbit.vtt) · Observa la distancia al piso. | El bolígrafo y el piso caen juntos. La distancia se mantiene, así que el bolígrafo parece flotar. | El piso permanece quieto. La distancia disminuye y ves caer el bolígrafo. |

LAE comprueba ambos casos antes de escribir el guion. Al [revisar el guion](../../src/pipeline/judges/instruction-review.ts), verifica que la narración enuncie la regla y explique por qué cambia la respuesta.

### Prepara los guiones

El [archivo del curso](../../examples/course.json) reúne los datos de las tres ejecuciones. Con `--course`, LAE omite la investigación, la planificación del curso y la prueba con problemas nuevos.

1. Inicia otra sesión desde la raíz del repositorio.

   ```sh
   pnpm run pipeline --produce --language es --course examples/course.json \
     --session --short-clips --stop-after scripts --out .storage/guiones
   ```

2. Abre el primer archivo `*.request.json` del directorio `exchange/` de la sesión.
3. Prepara la respuesta con las instrucciones de `system` y el material de `user`.
4. Guarda la respuesta en el archivo que indica `responseFile`. Usa los campos de `responseFields`.
5. Repite los pasos 2 a 4 para cada solicitud.
6. Consulta los resultados en `06-screens.json`. Lee los guiones finales en `scripts/`.

En este modo, LAE espera las respuestas de la sesión. Un asistente de IA respondió las solicitudes de estos ejemplos. El [código de la sesión](../../scripts/pipeline/production/exchange.ts) comprueba la correspondencia entre cada solicitud y su respuesta.

### Añade la voz y los diagramas

El repositorio contiene los videos finales. Para crear otra versión, prepara los archivos de audio y las imágenes.

1. Guarda el audio y los tiempos de cada palabra en `.storage/tomas/`. Usa el nombre del guion sin la extensión `.txt`.

   Por ejemplo, para `001-atom.txt`, usa `001-atom.mp3` y `001-atom.words.json`. También puedes usar un archivo JSON de ElevenLabs con audio y tiempos.

2. Guarda `board.json` y sus imágenes en `.storage/arte/`. El [código de video](../../src/pipeline/video/motion/academic.ts) vincula cada escena con una palabra del guion.
3. Genera los videos y verifica los archivos.

   ```sh
   pnpm run pipeline --produce --language es --session --from .storage/guiones \
     --takes .storage/tomas --academic .storage/arte --out .storage/videos
   pnpm run pipeline --inspect .storage/videos --verify
   ```

4. Abre `clips.json` para localizar los archivos MP4 y sus subtítulos.

## Cómo verifica LAE un curso nuevo

El [código de producción](../../scripts/pipeline/production/produce.ts) controla el orden, las pruebas y el número de intentos. El modelo responde a cada solicitud por separado.

| Etapa | Control | Código |
| --- | --- | --- |
| Alcance | ¿Qué debe saber primero el estudiante? | [Requisitos](../../src/pipeline/goal/depth/run.ts) |
| Investigación | ¿La página contiene la cita? Por defecto, LAE exige tres editores válidos por dato. | [Fuentes](../../src/pipeline/goal/depth/admit.ts) · [Citas](../../scripts/pipeline/production/references.ts) |
| Guion | ¿El ejemplo muestra cómo aplicar la regla? La meta por tema es de 64 palabras y el límite es de 72. Un resumen en español puede tener 80 palabras si abarca al menos tres temas. | [Datos](../../scripts/pipeline/production/writer-inputs.ts) · [Instrucciones](../../prompts/writing) |
| Revisión | ¿El guion explica cada objetivo con datos correctos y pasos claros? | [Pruebas](../../src/pipeline/gates) · [Criterios](../../prompts/review) |
| Aplicación | ¿El guion permite resolver un problema que el redactor no vio? | [Casos nuevos](../../scripts/pipeline/production/transfer.ts) |
| Práctica | ¿La respuesta es correcta? LAE comprueba las preguntas con los datos de referencia y sin ellos. | [Preguntas](../../scripts/pipeline/production/questions.ts) |
| Voz | ¿El audio coincide con el texto y los tiempos de las palabras? | [Narración](../../scripts/pipeline/production/narrate.ts) |
| Video | ¿Los diagramas coinciden con el audio? ¿Cada video empieza en el segundo cero? | [Diagramas](../../src/pipeline/video/motion/director.ts) · [Videos](../../scripts/pipeline/production/clips.ts) |

El archivo `writing/inputs.json` identifica las instrucciones de cada guion y su suma de verificación. El [redactor](../../scripts/pipeline/production/scripts.ts) registra los intercambios en `06-exchanges.json`. Si una prueba detiene el proceso, busca el motivo en `production.json`.

## Opciones

| Opción | Efecto |
| --- | --- |
| `--prerequisites assume` | LAE supone que el estudiante ya conoce las bases. |
| `--max-atoms N` | Limita el número de ideas. LAE puede detenerse si el límite excluye una idea necesaria. |
| `--stop-after scripts` | Detiene el proceso antes de generar la voz. Omite `--questions` si usas esta opción. |
| `--questions` | Añade preguntas de práctica a un curso que empieza con `--goal`. |
| `--stop-after storyboard` | Genera imágenes de prueba antes de crear los videos. |
| `--style simple` | Usa plantillas de escenas. El estilo predeterminado para videos cortos usa diagramas. |
| `--continuous` | Crea un solo video con capítulos para un curso nuevo. |

## Voz

**Los servicios en línea pueden generar costos antes de la narración.** El límite de caracteres solo se aplica a la voz.

Para ElevenLabs, crea `~/.config/lea/elevenlabs.json` fuera del repositorio. Limita el acceso al archivo a tu cuenta. Sustituye `tu-clave` por tu clave de API.

```json
{"apiKey": "tu-clave", "maxCharacters": 2000}
```

Solo necesitas `apiKey`. LAE usa la voz masculina de Darian por defecto para el español en ElevenLabs. Usa `voiceId` para elegir otra voz.

Si no hay un perfil de ElevenLabs, LAE usa Cartesia. Define `CARTESIA_API_KEY` en `.env`. Usa `CARTESIA_VOICE_ID` para elegir la voz. Un perfil de Cartesia que indiques con `--voice` tiene prioridad.

No guardes claves ni directorios de ejecución en Git.

## Verifica un curso

Usa el directorio de salida del [ejemplo con servicios en línea](../../README.md#cómo-generar-un-curso).

```sh
pnpm run pipeline --inspect .storage/atomos --verify
pnpm run pipeline --inspect .storage/atomos --publishers
pnpm run pipeline --inspect .storage/atomos --at 6 --still .storage/fotograma.png
pnpm run pipeline --replay .storage/atomos --out .storage/copia
```

El tercer comando guarda el fotograma del segundo 6. El último usa las respuestas, la voz y los diagramas originales. Conserva el directorio completo para repetir el proceso.

| Archivo | Contenido |
| --- | --- |
| `clips.json` | Orden, nombres y duración de los videos |
| `lesson.sources.json` | Fuentes y tiempo de inicio de cada video en el curso |
| `lesson.questions.json` | Preguntas de práctica para el estudiante |
| `lesson.solutions.json` | Soluciones y tiempos desde el inicio de cada video |

Comparte solo el archivo de preguntas si quieres mantener las respuestas en privado.

## Herramientas opcionales

El motor de video predeterminado usa Node.js, FFmpeg y ffprobe. La animación de rieles requiere Python 3, Pycairo y NumPy. Esta opción solo admite cursos en inglés.

Para los ejercicios en HTML, instala Chromium con `pnpm exec playwright install chromium`. En Linux, el sistema necesita un directorio delegado de cgroup v2 con el controlador de memoria activo. Usa la ruta absoluta en `SOLUTION_CHECK_CGROUP`. LAE rechaza los ejercicios que no superan las pruebas de aislamiento.
