import {
  EpubArchive,
  EpubPackage,
  getIsEpubProtected,
  openEpub,
  readBookChapters,
  readEpubPackage,
  resolveEpubPath,
} from "medior/utils/server/epub";
import { decodeXml } from "medior/utils/server/xml";
import { BookSource } from "./types";

export interface EpubSection {
  anchors: Record<string, number>;
  html: string;
  text: string;
}

export interface EpubSource extends BookSource {
  getPercent: (section: number, fraction: number) => number;
  kind: "epub";
  loadSection: (section: number) => Promise<EpubSection>;
}

export const READER_STYLE_ID = "medior-reader-style";

export const WEB_LINK_REGEX = /^https?:/i;

const BLOCKED_ELEMENTS =
  "applet, base, embed, frame, frameset, iframe, link, meta, noembed, noframes, object, plaintext, script, style, template, xmp";

const CONTENT_POLICY =
  "default-src 'none'; font-src blob: data:; img-src blob: data:; media-src blob: data:; style-src 'unsafe-inline'";

const CSS_IMPORT_REGEX = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/gi;

const CSS_URL_REGEX = /url\(\s*(["']?)([^"')]+)\1\s*\)/gi;

const MAX_IMPORT_DEPTH = 5;

const NAMED_ENTITY_REGEX = /&(?!(?:amp|apos|gt|lt|quot);)([a-z][a-z\d]*);/gi;

const PACKED_URL_REGEX = /^(?:#|data:)/i;

const REMOVED_ATTRIBUTES = [
  "action",
  "background",
  "data-fragment",
  "data-section",
  "data-url",
  "formaction",
  "ping",
  "poster",
  "srcset",
];

const SELF_CLOSED_REGEX =
  /<(?!(?:area|br|col|hr|img|input|link|meta|source|track|wbr)\b)([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)\/>/gi;

const URL_SCHEME_REGEX = /^[a-z][a-z\d+.-]*:|^\/\//i;

const decodeNamedEntities = (source: string) => {
  const names = [...new Set([...source.matchAll(NAMED_ENTITY_REGEX)].map(([entity]) => entity))];
  const characters = new Map(
    names.map((entity) => [
      entity,
      new DOMParser().parseFromString(entity, "text/html").documentElement.textContent,
    ]),
  );

  return source.replace(NAMED_ENTITY_REGEX, (entity) => characters.get(entity));
};

const parseHtml = (html: string) => new DOMParser().parseFromString(html, "text/html");

const makeHtmlPage = (page: Document) => {
  const walker = page.createTreeWalker(
    page,
    NodeFilter.SHOW_CDATA_SECTION |
      NodeFilter.SHOW_COMMENT |
      NodeFilter.SHOW_PROCESSING_INSTRUCTION,
  );
  const nodes: CharacterData[] = [];

  while (walker.nextNode()) nodes.push(walker.currentNode as CharacterData);

  for (const node of nodes) {
    if (node.nodeType === Node.CDATA_SECTION_NODE) node.replaceWith(node.data);
    else node.remove();
  }

  const htmlPage = document.implementation.createHTMLDocument("");
  const root = htmlPage.importNode(page.documentElement, true);

  return parseHtml(`<!doctype html>${root.outerHTML}`);
};

const parsePage = (source: string) => {
  const page = new DOMParser().parseFromString(
    decodeNamedEntities(source),
    "application/xhtml+xml",
  );

  return page.querySelector("parsererror")
    ? parseHtml(source.replace(SELF_CLOSED_REGEX, "<$1$2></$1>"))
    : makeHtmlPage(page);
};

const readSectionText = (html: string) => {
  const { body } = parseHtml(html);
  const walker = body.ownerDocument.createTreeWalker(
    body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  const anchors: EpubSection["anchors"] = {};

  let text = "";

  while (walker.nextNode()) {
    const node = walker.currentNode;

    if (node.nodeType === Node.TEXT_NODE) text += (node as Text).data;
    else {
      const element = node as Element;
      const names = [element.id, element.localName === "a" ? element.getAttribute("name") : null];

      for (const name of names.filter(Boolean)) anchors[name] ??= text.length;
    }
  }

  return { anchors, text };
};

const replaceAsync = async (
  text: string,
  regex: RegExp,
  replace: (match: RegExpMatchArray) => Promise<string>,
) => {
  const matches = [...text.matchAll(regex)];
  const replacements = await Promise.all(matches.map(replace));

  let index = 0;

  return text.replace(regex, () => replacements[index++]);
};

const makeSectionLoader = (archive: EpubArchive, epub: EpubPackage, withAssets: boolean) => {
  const assetUrls = new Map<string, Promise<string | null>>();
  const mediaTypes = new Map(epub.items.map((item) => [item.path, item.mediaType]));

  const loadAsset = (assetPath: string) => {
    const loadUrl = async () => {
      if (!withAssets) return null;

      const content = await archive.read(assetPath);

      return (
        content &&
        URL.createObjectURL(
          new Blob([new Uint8Array(content)], { type: mediaTypes.get(assetPath) ?? "" }),
        )
      );
    };

    if (!assetUrls.has(assetPath)) assetUrls.set(assetPath, loadUrl());

    return assetUrls.get(assetPath);
  };

  const loadLinkedUrl = async (fromPath: string, href: string) => {
    if (PACKED_URL_REGEX.test(href)) return href;
    else if (URL_SCHEME_REGEX.test(href)) return null;
    else return loadAsset(resolveEpubPath(fromPath, href));
  };

  const loadCss = async (css: string, fromPath: string, depth = 0): Promise<string> => {
    const imported = await replaceAsync(css, CSS_IMPORT_REGEX, async ([, href, media]) => {
      if (URL_SCHEME_REGEX.test(href) || depth >= MAX_IMPORT_DEPTH) return "";

      const importPath = resolveEpubPath(fromPath, href);
      const content = await archive.read(importPath);
      if (!content) return "";

      const nested = await loadCss(decodeXml(content), importPath, depth + 1);

      return media.trim() ? `@media ${media.trim()} { ${nested} }` : nested;
    });

    return replaceAsync(imported, CSS_URL_REGEX, async ([match, , href]) => {
      if (href.startsWith("blob:")) return match;

      const url = await loadLinkedUrl(fromPath, href.trim());

      return `url("${url ?? "data:,"}")`;
    });
  };

  const loadStyles = async (page: Document, pagePath: string) => {
    const styles = await Promise.all(
      [...page.querySelectorAll("link, style")].map(async (element) => {
        if (element.localName === "style") return loadCss(element.textContent, pagePath);

        const href = element.getAttribute("href");
        const isStylesheet = /\bstylesheet\b/i.test(element.getAttribute("rel") ?? "");
        if (!href || !isStylesheet || URL_SCHEME_REGEX.test(href)) return "";

        const cssPath = resolveEpubPath(pagePath, href);
        const content = await archive.read(cssPath);

        return content ? loadCss(decodeXml(content), cssPath) : "";
      }),
    );

    return styles.filter(Boolean);
  };

  const cleanElement = async (element: Element, pagePath: string) => {
    for (const { name } of [...element.attributes])
      if (/^on/i.test(name) || REMOVED_ATTRIBUTES.includes(name.toLowerCase()))
        element.removeAttribute(name);

    const style = element.getAttribute("style");
    if (/url\(/i.test(style ?? "")) element.setAttribute("style", await loadCss(style, pagePath));

    const href = element.getAttribute("href") ?? element.getAttribute("xlink:href");

    if (element.matches("a, area")) {
      element.removeAttribute("href");
      element.removeAttribute("target");
      element.removeAttribute("xlink:href");

      if (href && WEB_LINK_REGEX.test(href)) element.setAttribute("data-url", href);
      else if (href && !URL_SCHEME_REGEX.test(href)) {
        const section = epub.spinePaths.indexOf(resolveEpubPath(pagePath, href));
        const fragment = href.split("#")[1];

        if (section >= 0) element.setAttribute("data-section", String(section));

        if (fragment) element.setAttribute("data-fragment", fragment);
      }
    } else if (href) {
      const url = await loadLinkedUrl(pagePath, href);

      element.removeAttribute("xlink:href");

      if (url) element.setAttribute("href", url);
      else element.removeAttribute("href");
    }

    const src = element.getAttribute("src");

    if (src) {
      const url = await loadLinkedUrl(pagePath, src);

      if (url) element.setAttribute("src", url);
      else element.removeAttribute("src");
    }
  };

  const loadSvgPage = async (pagePath: string) => {
    const page = document.implementation.createHTMLDocument("");
    const image = page.createElement("img");

    image.setAttribute("src", await loadAsset(pagePath));
    page.body.append(image);

    return page;
  };

  const loadPage = async (pagePath: string) => {
    const content = await archive.read(pagePath);
    if (!content) throw new Error("This part of the EPUB is missing.");

    const source = parsePage(decodeXml(content));
    const styles = withAssets ? await loadStyles(source, pagePath) : [];
    const body = source.querySelector("body") ?? source.documentElement;

    for (const element of body.querySelectorAll(BLOCKED_ELEMENTS)) element.remove();

    await Promise.all(
      [...new Set([source.documentElement, body, ...body.querySelectorAll("*")])].map((element) =>
        cleanElement(element, pagePath),
      ),
    );

    const page = document.implementation.createHTMLDocument("");
    page.body.append(...[...body.childNodes].map((node) => page.importNode(node, true)));

    for (const css of styles) {
      const style = page.createElement("style");
      style.textContent = css.replaceAll("</", "<\\/");
      page.head.append(style);
    }

    for (const [from, to] of [
      [source.documentElement, page.documentElement],
      [body, page.body],
    ])
      for (const name of ["class", "dir", "id", "lang", "style"]) {
        const value = from.getAttribute(name) ?? from.getAttribute(`xml:${name}`);
        if (value) to.setAttribute(name, value);
      }

    return page;
  };

  const buildSection = async (section: number): Promise<EpubSection> => {
    const pagePath = epub.spinePaths[section];
    const page =
      mediaTypes.get(pagePath) === "image/svg+xml"
        ? await loadSvgPage(pagePath)
        : await loadPage(pagePath);

    const policy = page.createElement("meta");
    policy.setAttribute("http-equiv", "Content-Security-Policy");
    policy.setAttribute("content", CONTENT_POLICY);
    page.head.prepend(policy);

    const readerStyle = page.createElement("style");
    readerStyle.id = READER_STYLE_ID;
    page.head.append(readerStyle);

    const html = `<!doctype html>${page.documentElement.outerHTML}`;

    return { ...readSectionText(html), html };
  };

  const sections = new Map<number, Promise<EpubSection>>();

  const loadSection = (section: number) => {
    if (!sections.has(section)) {
      const loading = buildSection(section);

      loading.catch(() => sections.delete(section));
      sections.set(section, loading);
    }

    return sections.get(section);
  };

  const revokeAssets = async () => {
    for (const url of await Promise.allSettled(assetUrls.values()))
      if (url.status === "fulfilled" && url.value) URL.revokeObjectURL(url.value);
  };

  return { loadSection, revokeAssets };
};

export const openEpubSource = async (filePath: string): Promise<EpubSource> => {
  const archive = await openEpub(filePath);

  try {
    if (await getIsEpubProtected(archive))
      throw new Error("This EPUB is copy protected and can't be opened.");

    const epub = await readEpubPackage(archive);
    if (!epub.spinePaths.length) throw new Error("This EPUB has no pages.");

    const chapters = await readBookChapters(archive, epub);
    const pages = makeSectionLoader(archive, epub, true);
    const texts = makeSectionLoader(archive, epub, false);
    const sizes = epub.spinePaths.map((pagePath) => Math.max(1, archive.getSize(pagePath)));
    const totalSize = sizes.reduce((total, size) => total + size, 0);

    return {
      chapters,
      close: () => {
        pages.revokeAssets();
        archive.close();
      },
      getPercent: (section, fraction) => {
        const readSize = sizes.slice(0, section).reduce((total, size) => total + size, 0);

        return (100 * (readSize + sizes[section] * fraction)) / totalSize;
      },
      getPlace: async ({ fragment, section }) => ({
        offset: fragment ? ((await texts.loadSection(section)).anchors[fragment] ?? 0) : 0,
        section,
      }),
      getText: async (section) => (await texts.loadSection(section)).text,
      kind: "epub",
      loadSection: pages.loadSection,
      sectionCount: epub.spinePaths.length,
    };
  } catch (error) {
    archive.close();
    throw error;
  }
};
