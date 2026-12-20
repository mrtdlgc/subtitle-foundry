import type { EditorialSource } from '../../types/editorial.js';
import { parseSrt } from './srt.js';

export interface EditorialPass {
  from: number;
  to: number;
}

// Bound both output size and the number of source cues assigned to a pass.
export function editorialPasses(data: EditorialSource): EditorialPass[] {
  const passes: EditorialPass[] = [];
  let start = 0;
  while (start < data.anchors.length) {
    let end = start,
      characters = 0,
      origins = new Set<string>();
    while (end < data.anchors.length) {
      const anchor = data.anchors[end];
      if (
        end > start &&
        (end - start >= 1200 ||
          characters + anchor.text.length > 5000 ||
          (!origins.has(anchor.origin) && origins.size >= 100))
      )
        break;
      characters += anchor.text.length;
      origins.add(anchor.origin);
      end++;
    }
    // Prefer a source cue boundary, retaining a hard upper bound for unusually
    // long monologues. Native word anchors remain valid split points.
    if (end < data.anchors.length) {
      const minimum = start + Math.floor((end - start) * 0.75);
      for (let split = end; split > minimum; split--) {
        if (data.anchors[split - 1].origin !== data.anchors[split].origin) {
          end = split;
          break;
        }
      }
    }
    passes.push({ from: start + 1, to: end });
    start = end;
  }
  return passes;
}

export function editorialPassSource(data: EditorialSource, pass: EditorialPass): EditorialSource {
  const anchors = data.anchors.slice(pass.from - 1, pass.to).map((a, i) => ({ ...a, id: i + 1 }));
  return {
    ...data,
    anchors,
    audioEvents: data.audioEvents.filter(
      (e) => e.end >= anchors[0].start && e.start <= anchors.at(-1)!.end,
    ),
  };
}

// Look up a few distinctive repeated phrases in earlier, validated translations.
export function sectionReference(
  data: EditorialSource,
  pass: EditorialPass,
  sourceCues: ReturnType<typeof parseSrt>,
  translated: { parts: { from: number; to: number; text: string }[] }[],
) {
  const first = data.anchors[pass.from - 1],
    last = data.anchors[pass.to - 1];
  const before = sourceCues.filter((cue) => cue.end <= first.start).slice(-12);
  const after = sourceCues.filter((cue) => cue.start >= last.end).slice(0, 12);
  const recent = translated.slice(-12).flatMap((cue) => cue.parts.map((part) => part.text));
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const phrases = (text: string) => {
    const tokens = words(text);
    return new Set(tokens.slice(2).map((_, i) => tokens.slice(i, i + 3).join(' ')));
  };
  const wanted = phrases(
    data.anchors
      .slice(pass.from - 1, pass.to)
      .map((a) => a.text)
      .join(' '),
  );
  const matches = translated
    .slice(0, -12)
    .flatMap((cue) => cue.parts)
    .map((part) => {
      const original = data.anchors
        .slice(part.from - 1, part.to)
        .map((a) => a.text)
        .join(' ');
      const score = [...phrases(original)].filter((phrase) => wanted.has(phrase)).length;
      return { score, source: original.slice(0, 220), target: part.text.slice(0, 220) };
    })
    .filter((match) => match.score >= 2)
    .sort((a, b) => b.score - a.score);
  return {
    before: before
      .map((cue) => cue.text)
      .join('\n')
      .slice(-1500),
    after: after
      .map((cue) => cue.text)
      .join('\n')
      .slice(0, 1500),
    previousTranslation: recent.join('\n').slice(-1500),
    repeatedLines: matches.slice(0, 3).map(({ source, target }) => ({ source, target })),
  };
}

export function filmContext(source: string): string {
  return parseSrt(source)
    .map((cue) => cue.text)
    .join('\n');
}

export function restoreEditorialAnchorIds(candidate: string, pass: EditorialPass): any[] {
  const parsed = JSON.parse(candidate);
  return parsed.cues.map((cue: any) => ({
    ...cue,
    parts: cue.parts.map((part: any) => ({
      ...part,
      from: part.from + pass.from - 1,
      to: part.to + pass.from - 1,
    })),
  }));
}
