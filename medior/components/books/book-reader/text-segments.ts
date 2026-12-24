export interface TextSegment {
  node: Text;
  start: number;
}

const findPoint = (segments: TextSegment[], offset: number) => {
  const { node, start } = segments.findLast((segment) => segment.start <= offset) ?? segments[0];

  return { node, offset: Math.max(0, Math.min(node.length, offset - start)) };
};

const getCharacterRect = (node: Text, from: number): DOMRect | null => {
  const range = node.ownerDocument.createRange();

  for (let index = from; index < node.length; index++) {
    range.setStart(node, index);
    range.setEnd(node, index + 1);

    const rect = [...range.getClientRects()].find(({ height, width }) => height > 0 && width > 0);
    if (rect) return rect;
  }

  return null;
};

const listNodeRects = (node: Text) => {
  const range = node.ownerDocument.createRange();
  range.selectNodeContents(node);

  return [...range.getClientRects()].filter(({ height, width }) => height > 0 && width > 0);
};

export const findTextOffset = (segments: TextSegment[], isReached: (rect: DOMRect) => boolean) => {
  for (const { node, start } of segments) {
    if (!listNodeRects(node).some(isReached)) continue;

    let first = 0;
    let last = node.length - 1;

    while (first < last) {
      const middle = Math.floor((first + last) / 2);
      const rect = getCharacterRect(node, middle);

      if (!rect || isReached(rect)) last = middle;
      else first = middle + 1;
    }

    return start + first;
  }

  return getTextLength(segments);
};

export const getTextElement = (segments: TextSegment[], offset: number) =>
  segments.length ? findPoint(segments, offset).node.parentElement : null;

export const getTextLength = (segments: TextSegment[]) => {
  const last = segments.at(-1);

  return last ? last.start + last.node.length : 0;
};

export const getTextOffset = (segments: TextSegment[], node: Node, offset: number) => {
  const segment = segments.find((candidate) => candidate.node === node);
  if (segment) return segment.start + offset;

  const point = node.ownerDocument.createRange();
  point.setStart(node, offset);

  return (
    segments.find((candidate) => point.comparePoint(candidate.node, 0) >= 0)?.start ??
    getTextLength(segments)
  );
};

export const getTextRect = (segments: TextSegment[], offset: number) => {
  const firstIndex = segments.findLastIndex(({ start }) => start <= offset);

  for (const { node, start } of segments.slice(Math.max(0, firstIndex))) {
    if (!listNodeRects(node).length) continue;

    const rect = getCharacterRect(node, Math.max(0, offset - start));
    if (rect) return rect;
  }

  return null;
};

export const listTextSegments = (root: Node) => {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const segments: TextSegment[] = [];

  let start = 0;

  while (walker.nextNode()) {
    const node = walker.currentNode as Text;

    segments.push({ node, start });
    start += node.length;
  }

  return segments;
};

export const makeTextRange = (segments: TextSegment[], start: number, end: number) => {
  if (!segments.length) return null;

  const from = findPoint(segments, start);
  const to = findPoint(segments, end);

  const range = from.node.ownerDocument.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);

  return range;
};
