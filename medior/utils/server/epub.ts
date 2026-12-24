import path from "path";
import { buffer } from "stream/consumers";
import yauzl from "yauzl";
import { BookChapter, FileBook, makeFileBook, parseBookSeriesIndex } from "medior/utils/common";
import {
  decodeXml,
  findXmlNode,
  getXmlText,
  listXmlNodes,
  parseXml,
  XmlNode,
} from "medior/utils/server/xml";

export interface EpubArchive {
  close: () => void;
  getSize: (entryPath: string) => number;
  read: (entryPath: string) => Promise<Buffer | null>;
}

export interface EpubItem {
  id: string;
  mediaType: string;
  path: string;
  properties: string[];
}

export interface EpubPackage {
  items: EpubItem[];
  metadata: XmlNode;
  ncxPath: string | null;
  path: string;
  root: XmlNode;
  spinePaths: string[];
}

interface ZipEntry {
  fileName: string;
  uncompressedSize: number;
}

const CONTAINER_PATH = "META-INF/container.xml";

const ENCRYPTION_PATH = "META-INF/encryption.xml";

const FONT_OBFUSCATIONS = ["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"];

const MAX_ENTRY_SIZE = 256 * 1024 * 1024;

const readXml = async (archive: EpubArchive, entryPath: string) => {
  const content = await archive.read(entryPath);

  return content && parseXml(decodeXml(content));
};

export const openEpub = async (filePath: string): Promise<EpubArchive> => {
  const zip = await yauzl.openPromise(filePath, { autoClose: false });
  const entries = new Map<string, ZipEntry>();

  try {
    for await (const entry of zip.eachEntry()) entries.set(entry.fileName.toLowerCase(), entry);
  } catch (error) {
    zip.close();
    throw error;
  }

  const getEntry = (entryPath: string) => entries.get(entryPath.toLowerCase());

  return {
    close: () => zip.close(),
    getSize: (entryPath) => getEntry(entryPath)?.uncompressedSize ?? 0,
    read: async (entryPath) => {
      const entry = getEntry(entryPath);
      if (!entry) return null;
      if (entry.uncompressedSize > MAX_ENTRY_SIZE)
        throw new Error(`${path.posix.basename(entryPath)} is too large to read.`);

      return buffer(await zip.openReadStreamPromise(entry));
    },
  };
};

export const resolveEpubPath = (fromPath: string, href: string) => {
  const target = href.split(/[?#]/)[0];
  let decoded = target;

  try {
    decoded = decodeURIComponent(target);
  } catch {
    decoded = target;
  }

  return decoded
    ? path.posix
        .normalize(path.posix.join(path.posix.dirname(fromPath), decoded))
        .replace(/^(?:\.{0,2}\/)+/, "")
    : fromPath;
};

export const getIsEpubProtected = async (archive: EpubArchive) => {
  const encryption = await readXml(archive, ENCRYPTION_PATH);

  return listXmlNodes(findXmlNode(encryption, "encryption"), "encrypteddata").some((data) => {
    const algorithm = findXmlNode(data, "encryptionmethod")?.attributes.algorithm;

    return !FONT_OBFUSCATIONS.includes(algorithm);
  });
};

export const readEpubPackage = async (archive: EpubArchive): Promise<EpubPackage> => {
  const container = await readXml(archive, CONTAINER_PATH);
  const packagePath = findXmlNode(container, "rootfile")?.attributes["full-path"];
  if (!packagePath) throw new Error("This EPUB doesn't list its contents.");

  const root = findXmlNode(await readXml(archive, packagePath), "package");
  if (!root) throw new Error("This EPUB's contents can't be read.");

  const items = listXmlNodes(findXmlNode(root, "manifest"), "item")
    .filter(({ attributes }) => attributes.href)
    .map(({ attributes }): EpubItem => ({
      id: attributes.id,
      mediaType: attributes["media-type"] ?? "",
      path: resolveEpubPath(packagePath, attributes.href),
      properties: attributes.properties?.split(/\s+/) ?? [],
    }));

  const itemsById = new Map(items.map((item) => [item.id, item]));
  const spine = findXmlNode(root, "spine");

  return {
    items,
    metadata: findXmlNode(root, "metadata"),
    ncxPath:
      itemsById.get(spine?.attributes.toc)?.path ??
      items.find((item) => item.mediaType === "application/x-dtbncx+xml")?.path ??
      null,
    path: packagePath,
    root,
    spinePaths: listXmlNodes(spine, "itemref")
      .map(({ attributes }) => itemsById.get(attributes.idref)?.path)
      .filter(Boolean),
  };
};

const getRefinement = (metadata: XmlNode, id: string | undefined, property: string) =>
  id
    ? getXmlText(
        listXmlNodes(metadata, "meta").find(
          ({ attributes }) =>
            attributes.refines === `#${id}` &&
            attributes.property?.replace(/^.*:/, "") === property,
        ),
      )
    : "";

const getNamedMeta = (metadata: XmlNode, name: string) =>
  listXmlNodes(metadata, "meta").find(({ attributes }) => attributes.name === name)?.attributes
    .content ?? null;

const readEpubSeries = (metadata: XmlNode): FileBook["series"] => {
  const collection = listXmlNodes(metadata, "meta").find(
    (node) =>
      node.attributes.property === "belongs-to-collection" &&
      getRefinement(metadata, node.attributes.id, "collection-type") !== "set",
  );
  const calibreName = getNamedMeta(metadata, "calibre:series");

  if (calibreName)
    return {
      index: parseBookSeriesIndex(getNamedMeta(metadata, "calibre:series_index")),
      name: calibreName,
    };
  else if (collection)
    return {
      index: parseBookSeriesIndex(
        getRefinement(metadata, collection.attributes.id, "group-position"),
      ),
      name: getXmlText(collection),
    };
  else return null;
};

const findCoverPath = async (archive: EpubArchive, epub: EpubPackage) => {
  const images = epub.items.filter((item) => item.mediaType.startsWith("image/"));
  const coverId = getNamedMeta(epub.metadata, "cover");

  const image =
    images.find((item) => item.properties.includes("cover-image")) ??
    images.find((item) => item.id === coverId) ??
    images.find((item) => coverId && item.path.endsWith(coverId));
  if (image) return image.path;

  const guideHref = listXmlNodes(findXmlNode(epub.root, "guide"), "reference").find(
    ({ attributes }) => /cover/i.test(attributes.type ?? ""),
  )?.attributes.href;

  if (guideHref) {
    const guidePath = resolveEpubPath(epub.path, guideHref);
    if (images.some((item) => item.path === guidePath)) return guidePath;

    const page = await readXml(archive, guidePath);
    const source =
      findXmlNode(page, "img")?.attributes.src ?? findXmlNode(page, "image")?.attributes.href;

    if (source) return resolveEpubPath(guidePath, source);
  }

  return images.find((item) => /cover/i.test(`${item.id} ${item.path}`))?.path ?? null;
};

export const readEpubDocument = async (filePath: string) => {
  const archive = await openEpub(filePath);

  try {
    const epub = await readEpubPackage(archive);
    const coverPath = await findCoverPath(archive, epub);
    const cover = coverPath ? await archive.read(coverPath) : null;

    const creators = listXmlNodes(epub.metadata, "creator");
    const writers = creators.filter(({ attributes }) => {
      const role = attributes.role ?? getRefinement(epub.metadata, attributes.id, "role");

      return !role || role === "aut";
    });

    const book = makeFileBook({
      credits: (writers.length ? writers : creators).map(getXmlText).filter(Boolean),
      hasCover: !!cover,
      hasText: true,
      series: readEpubSeries(epub.metadata),
      title: getXmlText(listXmlNodes(epub.metadata, "title")[0]) || null,
    });

    return { book, cover };
  } finally {
    archive.close();
  }
};

const makeChapter = ({
  depth,
  fromPath,
  href,
  label,
  spinePaths,
}: {
  depth: number;
  fromPath: string;
  href: string | undefined;
  label: string;
  spinePaths: string[];
}): BookChapter | null => {
  const section = href ? spinePaths.indexOf(resolveEpubPath(fromPath, href)) : -1;

  return section < 0 || !label
    ? null
    : { depth, fragment: href.split("#")[1] || null, label, section };
};

const readNavChapters = (
  navPath: string,
  list: XmlNode | undefined,
  spinePaths: string[],
  depth = 0,
): BookChapter[] =>
  listXmlNodes(list, "li").flatMap((item) => {
    const heading = item.children.filter((child) => child.name !== "ol");
    const link = findXmlNode({ ...item, children: heading }, "a");
    const chapter = makeChapter({
      depth,
      fromPath: navPath,
      href: link?.attributes.href,
      label: getXmlText(link),
      spinePaths,
    });

    return [
      ...(chapter ? [chapter] : []),
      ...readNavChapters(navPath, listXmlNodes(item, "ol")[0], spinePaths, depth + 1),
    ];
  });

const readNcxChapters = (
  ncxPath: string,
  node: XmlNode,
  spinePaths: string[],
  depth = 0,
): BookChapter[] =>
  listXmlNodes(node, "navpoint").flatMap((point) => {
    const chapter = makeChapter({
      depth,
      fromPath: ncxPath,
      href: listXmlNodes(point, "content")[0]?.attributes.src,
      label: getXmlText(listXmlNodes(point, "navlabel")[0]),
      spinePaths,
    });

    return [
      ...(chapter ? [chapter] : []),
      ...readNcxChapters(ncxPath, point, spinePaths, depth + 1),
    ];
  });

export const readBookChapters = async (
  archive: EpubArchive,
  { items, ncxPath, spinePaths }: EpubPackage,
) => {
  const navPath = items.find((item) => item.properties.includes("nav"))?.path;
  const nav =
    navPath &&
    findXmlNode(await readXml(archive, navPath), "nav", ({ attributes }) =>
      (attributes.type ?? "toc").split(/\s+/).includes("toc"),
    );
  const navChapters = nav ? readNavChapters(navPath, findXmlNode(nav, "ol"), spinePaths) : [];

  if (navChapters.length || !ncxPath) return navChapters;
  else
    return readNcxChapters(
      ncxPath,
      findXmlNode(await readXml(archive, ncxPath), "navmap"),
      spinePaths,
    );
};
