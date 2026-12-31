export const ALL_KEYS = [
  "C major", "G major", "D major", "A major", "E major", "B major",
  "F# major", "Db major", "Ab major", "Eb major", "Bb major", "F major",
  "A minor", "E minor", "B minor", "F# minor", "C# minor", "G# minor",
  "Eb minor", "Bb minor", "F minor", "C minor", "G minor", "D minor",
] as const;

export const QUICK_PROMPTS = [
  {
    label: "Función de acordes",
    prompt: "Explícame en lenguaje sencillo la función armónica de cada acorde en este fragmento.",
  },
  {
    label: "Aplicar en progresión nueva",
    prompt: "¿Qué recurso armónico interesante usa este fragmento y cómo podría aplicarlo en una progresión nueva?",
  },
  {
    label: "Revisar dudosos y notas",
    prompt: "¿Qué compases de este fragmento tienen detección dudosa y qué notas reales se detectaron?",
  },
] as const;
