// Portadas de muestra (solo visuales): los eventos no guardan imagen en la API.
// Se elige por palabras clave del título; si ninguna coincide, por un hash del
// título, así cada evento muestra siempre la misma. Fotos de Unsplash en public/portadas.
const REGLAS: [RegExp, string][] = [
  [/rock|metal|punk|guitarra/, 'rock'],
  [/teatro|obra|drama|opera|musical/, 'teatro'],
  [/stand ?up|comedia|humor|karaoke|poesia|monologo/, 'microfono'],
  [/futbol|partido|clasico|wilstermann|aurora|bolivar|strongest|copa|liga/, 'futbol'],
  [/danza|ballet|baile|folklore|folclore|carnaval|entrada|caporal|morenada|break/, 'danza'],
  [/conferencia|charla|congreso|taller|seminario|foro|hackathon|summit/, 'conferencia'],
  [/festival|feria|fest/, 'festival'],
  [/concierto|musica|banda|orquesta|sinfonica|tour|gira|cantante|dj|fiesta/, 'concierto'],
];

const TODAS = ['concierto', 'rock', 'teatro', 'microfono', 'futbol', 'festival', 'danza', 'conferencia', 'generico'];

export function portadaDe(titulo: string): string {
  const texto = titulo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const regla = REGLAS.find(([patron]) => patron.test(texto));
  if (regla) return `/portadas/${regla[1]}.jpg`;
  let h = 0;
  for (const c of titulo) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `/portadas/${TODAS[h % TODAS.length]}.jpg`;
}
