export type InferredGender = "female" | "male" | "unknown";

const FEMALE_FIRST_NAMES = new Set([
  "ana", "anairis", "angie", "angelica", "andrea", "alejandra", "alicia", "amanda",
  "camila", "carla", "carmen", "claudia", "daniela", "diana", "elena", "elisa",
  "fernanda", "gabriela", "gloria", "guadalupe", "isabel", "jimena", "julia", "karla",
  "laura", "lucia", "luisa", "mariana", "maria", "marisol", "monica", "natalia",
  "olivia", "paola", "patricia", "regina", "rosa", "sofia", "valentina", "veronica",
]);

const MALE_FIRST_NAMES = new Set([
  "adrian", "alejandro", "andres", "antonio", "arturo", "carlos", "daniel", "david",
  "diego", "eduardo", "emilio", "enrique", "eric", "efrain", "fernando", "francisco",
  "gabriel", "guillermo", "hector", "hugo", "ivan", "javier", "jesus", "jorge", "jose",
  "juan", "luis", "manuel", "marco", "marcos", "miguel", "oscar", "pablo", "pedro",
  "rafael", "ricardo", "roberto", "santiago", "sergio", "victor",
]);

/**
 * Heurística local por primer nombre. No consulta servicios externos ni intenta
 * deducir género cuando el nombre no pertenece a una lista conocida.
 */
export function inferGenderFromName(name: string): InferredGender {
  const firstName = name
    .trim()
    .split(/\s+/)[0]
    ?.toLocaleLowerCase("es-MX")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z]/g, "");

  if (!firstName) return "unknown";
  if (FEMALE_FIRST_NAMES.has(firstName)) return "female";
  if (MALE_FIRST_NAMES.has(firstName)) return "male";
  return "unknown";
}
