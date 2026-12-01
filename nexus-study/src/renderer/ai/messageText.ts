// Troceado del texto de un modelo en piezas que React pinta como elementos normales.
//
// Nunca se convierte en HTML: este renderer puede pedir acciones al sistema, así que un modelo que
// devolviera marcado no debe poder inyectar nada. Por eso aquí solo se reconocen tres cosas que
// casi todos los modelos usan y que se leen mucho peor en crudo: bloques de código con triple
// acento grave, código en línea y negrita.
//
// Sin dependencias a propósito: así puede comprobarse con Node directamente.

export type MessageBlock = { type: 'text'; text: string } | { type: 'code'; lang: string; code: string };
export type InlinePart = { type: 'text' | 'code' | 'strong'; text: string };

const FENCE = '```';
/** Lo que puede ir tras la apertura de un bloque como nombre de lenguaje: «ts», «c++», «objective-c»… */
const LANG = /^[\w+#.-]*$/;

export function splitBlocks(source: string): MessageBlock[] {
  const parts = source.split(FENCE);
  const blocks: MessageBlock[] = [];
  parts.forEach((part, index) => {
    // Las piezas pares quedan fuera de cualquier bloque; las impares, dentro. Si la última impar no
    // tiene cierre es que la respuesta aún está llegando, y se pinta como código desde ya.
    if (index % 2 === 0) {
      const text = part.replace(/^\n+|\s+$/g, '');
      if (text) blocks.push({ type: 'text', text });
      return;
    }
    const newline = part.indexOf('\n');
    const firstLine = (newline === -1 ? part : part.slice(0, newline)).trim();
    const closed = index < parts.length - 1;
    if (newline === -1 && closed) {
      // ```así``` en una sola línea: no hay lenguaje, todo es código.
      blocks.push({ type: 'code', lang: '', code: part });
    } else if (LANG.test(firstLine)) {
      blocks.push({ type: 'code', lang: firstLine, code: newline === -1 ? '' : part.slice(newline + 1).replace(/\n$/, '') });
    } else {
      blocks.push({ type: 'code', lang: '', code: part.replace(/^\n|\n$/g, '') });
    }
  });
  return blocks;
}

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/;

export function splitInline(text: string): InlinePart[] {
  // Con un grupo de captura, split deja el texto normal en las posiciones pares y lo reconocido en
  // las impares, así que no hace falta volver a mirar qué era cada pieza.
  return text
    .split(INLINE)
    .map((piece, index): InlinePart => {
      if (index % 2 === 0) return { type: 'text', text: piece };
      return piece.startsWith('`') ? { type: 'code', text: piece.slice(1, -1) } : { type: 'strong', text: piece.slice(2, -2) };
    })
    .filter((part) => part.text !== '');
}
