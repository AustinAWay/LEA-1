import type { AgentId } from "../agents.ts";
import { inSpanish } from "../language.ts";
import { isToolRequest, type ModelRunner } from "../model/types.ts";

const heading = "Lengua de enseñanza · español latinoamericano (es-419)";
const common = [
  heading,
  "Redacta el contenido didáctico directamente en español claro, con tuteo y vocabulario de uso amplio. Cuida las tildes, la ñ, la concordancia y los signos de apertura y cierre. Usa mayúscula inicial en los títulos.",
  "Conserva las claves, los identificadores, las opciones de esquema, las etiquetas técnicas, el código y las fórmulas. Las citas, los extractos de evidencia y los títulos bibliográficos deben quedar literalmente en el idioma de la fuente.",
].join("\n");

const assessment =
  "Redacta situaciones, consignas, respuestas, criterios y explicaciones en español. Evalúa el razonamiento en una situación nueva. Evita pistas gramaticales de género, número o longitud. Conserva las citas de apoyo exactas.";
const speech =
  "Escribe para el oído. Una idea por frase. Usa ejemplos cercanos que se entiendan en distintos países. Los ejemplos de estilo en inglés son referencias de estructura. Expresa los matices de las fuentes sin calcos ni siglas sin explicar. Respeta los límites de palabras, los párrafos, el marcador y el orden de las pistas y las respuestas.";
const review =
  "Aplica solo los criterios de esta revisión al español. Compara el sentido de cada afirmación con su fuente en el idioma original, incluidos los límites, la negación y la incertidumbre. Cita los fragmentos observados sin traducirlos.";
const motion =
  "Todo texto visible debe estar en español, salvo nombres propios, términos citados, símbolos, unidades y código. En la revisión pide reparar los rótulos que incumplan esta regla. Las palabras de anclaje deben coincidir con la narración. Conserva los valores enumerados del esquema.";

const roles: Partial<Record<AgentId, string>> = {
  classifier:
    "Registra el idioma real de la solicitud en requestLanguage, aunque sea distinto del español.",
  scoper:
    "El objetivo, el alcance, el público, los conocimientos previos y las preguntas se expresan en español.",
  topicMapper:
    "Usa nombres de temas breves y estables en español. Haz explícito cada requisito previo, incluso si pertenece a otra disciplina.",
  searcher:
    "Busca fuentes fiables en español e inglés. Incluye la terminología original de los estudios en las consultas cuando sea útil.",
  atomExtractor:
    "En statement usa únicamente las palabras del pasaje y su idioma original. Aísla una sola afirmación comprobable. No traduzcas ni alteres condiciones, sujetos, unidades o cantidades.",
  atomJudge:
    "Conserva el idioma y las palabras del pasaje al corregir un átomo. Compara el significado entre idiomas sin perder matices. Una cita sigue siendo literal.",
  kitBuilder:
    "Escoge nombres y formas de pronunciación naturales en español. No inventes sinónimos ni leas siglas inglesas innecesarias.",
  sealedSetWriter:
    assessment +
    " Selecciona una pregunta literal solo si la fuente ya está en español. A partir de otras fuentes crea una tarea nueva sin presentarla como cita.",
  scriptWriter: speech,
  surgicalEditor: speech,
  scriptAccuracyJudge: review,
  scriptJudge: review,
  questionWriter:
    assessment +
    " Cada opción debe entenderse sin leer las demás. Evita demostrativos sin referente, pistas por el nombre del concepto y sinónimos que delaten la clave. No conviertas una posibilidad en una garantía ni des por hecho un rendimiento perfecto. En preguntas de contraste, especifica qué condición cambia y qué se mantiene igual. Si hay que ordenar datos, da un orden inicial que obligue a cambiarlos.",
  questionSolver:
    "Razona y responde en español solo con la información permitida. Conserva los fragmentos de prueba literalmente.",
  freeResponseGrader:
    "Califica el significado de la respuesta en español. Acepta expresiones regionales equivalentes cuando respeten todos los criterios.",
};

export function instructionSystem(agent: AgentId, system: string, tool?: string) {
  if (!inSpanish() || system.startsWith(heading)) return system;
  const focus = tool === "plan_shots" || tool === "check_shots" ? motion : roles[agent];
  const instructions = system
    .replace(
      "When that is not English, the first question also says that courses are built in English for now. ",
      "",
    )
    .replace(
      "Write the question and the choices in the request language.",
      "Write the question and choices in Spanish.",
    )
    .replace("After this course I can ...", "Al terminar puedo ...")
    .replaceAll("in title case", "in Spanish sentence case")
    .replaceAll("spoken English", "spoken Spanish")
    .replaceAll("ordinary English", "ordinary Spanish");
  return [common, focus, instructions].filter(Boolean).join("\n\n");
}

export function instructionRunner(run: ModelRunner): ModelRunner {
  if (!inSpanish()) return run;
  return (request) => {
    const tool = isToolRequest(request) ? request.tool.name : undefined;
    return run({ ...request, system: instructionSystem(request.agent, request.system, tool) });
  };
}
