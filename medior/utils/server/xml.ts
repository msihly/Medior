export interface XmlNode {
  attributes: Record<string, string>;
  children: XmlNode[];
  content: { text: string };
  name: string;
  textEnd: number;
  textStart: number;
}

interface XmlToken {
  attributes?: string;
  closedName?: string;
  end: number;
  name?: string;
  text?: string;
}

const ATTRIBUTE_REGEX = /(?<![^\s=/"'])([^\s=/"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const CDATA_START = "<![CDATA[";

const DECLARATION_MARK_REGEX = /[>[]/g;

const DECLARED_ENCODING_REGEX = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([\w.:-]+)["']/i;

const ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  rdquo: "”",
  rsquo: "’",
};

const SECTIONS = [
  { endRegex: /-->/g, start: "<!--" },
  { endRegex: /\]\]>/g, start: CDATA_START },
  { endRegex: /\?>/g, start: "<?" },
];

const SUBSET_END_REGEX = /\]\s*>/g;

const TAG_END_REGEX = />/g;

const TAG_MARK_REGEX = /["'>]/g;

const TAG_NAME_REGEX = /[^\s/<>"']+/y;

const decodeEntities = (text: string) =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, entity: string) => {
    if (!entity.startsWith("#")) return ENTITIES[entity.toLowerCase()] ?? match;

    const isHex = entity[1].toLowerCase() === "x";
    const code = parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);

    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });

const getLocalName = (name: string) => name.slice(name.indexOf(":") + 1).toLowerCase();

const readAttributes = (source: string) => {
  const attributes: XmlNode["attributes"] = {};

  for (const [, name, doubleQuoted, singleQuoted] of source.matchAll(ATTRIBUTE_REGEX))
    attributes[getLocalName(name)] = decodeEntities(doubleQuoted ?? singleQuoted);

  return attributes;
};

const makeTokenReader = (source: string) => {
  const marks = new Map<RegExp, RegExpExecArray | null>();
  let hasPairedQuotes = true;

  const findMark = (regex: RegExp, from: number) => {
    if (!marks.has(regex) || marks.get(regex)?.index < from) {
      regex.lastIndex = from;
      marks.set(regex, regex.exec(source));
    }

    return marks.get(regex);
  };

  const findTagEnd = (from: number) => {
    let position = from;

    while (hasPairedQuotes) {
      TAG_MARK_REGEX.lastIndex = position;

      const mark = TAG_MARK_REGEX.exec(source);
      if (mark?.[0] === ">") return mark.index;

      const quoteEnd = mark ? source.indexOf(mark[0], mark.index + 1) : -1;

      if (quoteEnd < 0) hasPairedQuotes = false;
      else position = quoteEnd + 1;
    }

    return findMark(TAG_END_REGEX, from)?.index ?? -1;
  };

  const readClosingTag = (index: number): XmlToken | null => {
    if (!source.startsWith("</", index)) return null;

    const mark = findMark(TAG_END_REGEX, index + 2);

    return (
      mark && {
        closedName: getLocalName(source.slice(index + 2, mark.index).trim()),
        end: mark.index + 1,
      }
    );
  };

  const readDeclaration = (index: number): XmlToken | null => {
    if (!source.startsWith("<!", index)) return null;

    const mark = findMark(DECLARATION_MARK_REGEX, index + 2);
    const endMark = mark?.[0] === "[" ? findMark(SUBSET_END_REGEX, mark.index + 1) : mark;

    return endMark && { end: endMark.index + endMark[0].length };
  };

  const readOpeningTag = (index: number): XmlToken | null => {
    TAG_NAME_REGEX.lastIndex = index + 1;

    const name = TAG_NAME_REGEX.exec(source)?.[0];
    if (!name) return null;

    const attributesStart = index + 1 + name.length;
    const tagEnd = findTagEnd(attributesStart);
    if (tagEnd < 0) return null;

    return {
      attributes: source.slice(attributesStart, tagEnd),
      end: tagEnd + 1,
      name: getLocalName(name),
    };
  };

  const readSection = (index: number): XmlToken | null => {
    const section = SECTIONS.find(({ start }) => source.startsWith(start, index));
    if (!section) return null;

    const contentStart = index + section.start.length;
    const mark = findMark(section.endRegex, contentStart);

    return (
      mark && {
        end: mark.index + mark[0].length,
        text: section.start === CDATA_START ? source.slice(contentStart, mark.index) : "",
      }
    );
  };

  const readText = (index: number): XmlToken => {
    const nextTag = source.indexOf("<", index);
    const end = nextTag < 0 ? source.length : nextTag;

    return { end, text: decodeEntities(source.slice(index, end)) };
  };

  return (index: number): XmlToken =>
    source[index] === "<"
      ? (readSection(index) ??
        readDeclaration(index) ??
        readClosingTag(index) ??
        readOpeningTag(index) ?? { end: index + 1 })
      : readText(index);
};

export const decodeXml = (buffer: Buffer) => {
  let encoding: string;

  if (buffer[0] === 0xff && buffer[1] === 0xfe) encoding = "utf-16le";
  else if (buffer[0] === 0xfe && buffer[1] === 0xff) encoding = "utf-16be";
  else
    encoding =
      buffer.toString("latin1", 0, 256).match(DECLARED_ENCODING_REGEX)?.[1].toLowerCase() ??
      "utf-8";

  try {
    return new TextDecoder(encoding).decode(buffer);
  } catch {
    return new TextDecoder("utf-8").decode(buffer);
  }
};

export const findXmlNode = (
  node: XmlNode,
  name: string,
  isMatch: (node: XmlNode) => boolean = () => true,
): XmlNode | null => {
  for (const child of node?.children ?? []) {
    if (child.name === name && isMatch(child)) return child;

    const found = findXmlNode(child, name, isMatch);
    if (found) return found;
  }

  return null;
};

export const getXmlText = (node: XmlNode | null | undefined): string =>
  node ? node.content.text.slice(node.textStart, node.textEnd).replace(/\s+/g, " ").trim() : "";

export const listXmlNodes = (node: XmlNode | null | undefined, name: string) =>
  (node?.children ?? []).filter((child) => child.name === name);

export const parseXml = (source: string): XmlNode => {
  const content = { text: "" };
  const openCounts = new Map<string, number>();
  const readToken = makeTokenReader(source);

  const makeNode = (name: string, attributes: XmlNode["attributes"]): XmlNode => ({
    attributes,
    children: [],
    content,
    name,
    textEnd: Infinity,
    textStart: content.text.length,
  });

  const root = makeNode("", {});
  const open = [root];

  const closeNodes = (closedName: string) => {
    let node: XmlNode;

    do {
      node = open.pop();
      node.textEnd = content.text.length;
      openCounts.set(node.name, openCounts.get(node.name) - 1);
    } while (node.name !== closedName);
  };

  const openNode = (name: string, attributes: string) => {
    const node = makeNode(name, readAttributes(attributes));

    open.at(-1).children.push(node);

    if (/\/\s*$/.test(attributes)) node.textEnd = node.textStart;
    else {
      open.push(node);
      openCounts.set(name, (openCounts.get(name) ?? 0) + 1);
    }
  };

  let index = 0;

  while (index < source.length) {
    const { attributes, closedName, end, name, text } = readToken(index);

    if (text !== undefined) content.text += text;
    else if (name !== undefined) openNode(name, attributes);
    else if (openCounts.get(closedName)) closeNodes(closedName);

    index = end;
  }

  return root;
};
