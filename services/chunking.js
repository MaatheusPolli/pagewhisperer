// Divide o texto em partes de até `max` caracteres sem perder conteúdo,
// preferindo cortar no fim de uma frase ou, na falta, entre palavras.
export function splitText(text, max) {
  const parts = [];
  let start = 0;
  while (text.length - start > max) {
    const window = text.slice(start, start + max);
    let cut = Math.max(...['. ', '! ', '? ', '\n'].map(mark => window.lastIndexOf(mark) + mark.length - 1)) + 1;
    if (cut < max / 2) cut = window.lastIndexOf(' ') + 1;
    if (cut < max / 2) cut = max;
    parts.push(text.slice(start, start + cut));
    start += cut;
  }
  parts.push(text.slice(start));
  return parts;
}
