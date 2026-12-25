import { randomUUID } from "crypto";
import { PipelineStage } from "mongoose";
import { fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { checkBackgroundExecution } from "medior/server/database/background-execution";
import { runJobQueue, startJob } from "medior/server/database/jobs";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import { metadataSaveOptions, metadataWriteOptions } from "medior/server/database/metadata-work";
import {
  createSourceTag,
  findSourceTag,
  loadTagDirectory,
  TagDirectory,
} from "medior/server/database/tag-directory";
import {
  AUDIOBOOK_EXT,
  BOOK_EXTS,
  BOOK_FINISHED_PERCENT,
  BookDetail,
  BookGroup,
  BookGroupKind,
  BookPosition,
  BookSeriesInfo,
  BookStatus,
  dayjs,
  getBookAuthorKey,
  getBookParts,
  getBookSeriesKey,
  getBookTitleKey,
  isDeepEqual,
  makeRegexSearchClauses,
  parseBookAuthors,
  sumArray,
  TAG_NAME_COLLATION,
  TagSourceId,
} from "medior/utils/common";
import {
  getConfig,
  getIsBook,
  leanModelToJson,
  makeAction,
  objectIds,
  socket,
} from "medior/utils/server";
import { workSignal } from "medior/utils/server/work-signal";

type BookAuthor = models.BookSchema["authors"][number];

type BookBookmark = models.BookSchema["bookmarks"][number];

type BookFile = Pick<models.FileSchema, "book" | "duration" | "ext" | "id" | "originalName">;

type BookHighlight = models.BookSchema["highlights"][number];

type BookReferences = Pick<models.BookSchema, "bookmarks" | "highlights" | "positions">;

type BookUpdates = Partial<Omit<models.BookSchema, "dateCreated" | "id">>;

type ReadBook = BookReferences & Pick<models.BookSchema, "dateRead">;

const DETAILS: BookDetail[] = ["authors", "name", "series"];

const EMPTY_REFERENCES: BookReferences = { bookmarks: [], highlights: [], positions: [] };

const getReadStatus = (status: BookStatus, percent: number, isLastPart = true): BookStatus => {
  if (isLastPart && percent >= BOOK_FINISHED_PERCENT) return "finished";
  else if (status === "unread" && percent > 0) return "reading";
  else return status;
};

const getReadFields = (
  files: BookFile[],
  { fileId, percent }: BookPosition,
  status: BookStatus,
): Pick<models.BookSchema, "progress" | "status"> => {
  const parts = getBookParts(files);
  const index = parts.findIndex(({ id }) => id === fileId);
  const totalDuration = sumArray(parts, ({ duration }) => duration ?? 0);
  if (index < 0 || !totalDuration)
    return { progress: percent, status: getReadStatus(status, percent) };

  const heardDuration =
    sumArray(parts.slice(0, index), ({ duration }) => duration ?? 0) +
    ((parts[index].duration ?? 0) * percent) / 100;

  return {
    progress: (heardDuration / totalDuration) * 100,
    status: getReadStatus(status, percent, index === parts.length - 1),
  };
};

const listBooks = async (filter: Record<string, unknown>) =>
  (await models.BookModel.find(filter).sort({ _id: 1 }).lean()).map((book) =>
    leanModelToJson<models.BookSchema>(JSON.parse(JSON.stringify(book))),
  );

const findBook = async (id: string) => {
  const [book] = await listBooks({ _id: id });
  if (!book) throw new Error("Book not found");

  return book;
};

const findFileBook = async (fileId: string) => {
  const [book] = await listBooks({ fileIds: fileId });
  if (!book) throw new Error("This file isn't in a book");

  return book;
};

const listBookFiles = async (fileIds: string[]): Promise<BookFile[]> => {
  const files = await models.FileModel.find({
    _id: { $in: objectIds(fileIds) },
    ext: { $in: BOOK_EXTS },
  })
    .select({ book: 1, duration: 1, ext: 1, originalName: 1 })
    .lean();

  const filesById = new Map(files.map((file) => [String(file._id), file]));

  return [...new Set(fileIds)]
    .filter((fileId) => filesById.has(fileId))
    .map((fileId) => ({ ...filesById.get(fileId), id: fileId }));
};

const getLatestPositions = (positions: BookPosition[]) => {
  const fileIds = positions.map(({ fileId }) => fileId);

  return positions.filter(({ fileId }, index) => fileIds.lastIndexOf(fileId) === index);
};

const getUniqueMarks = <Mark extends { id: string }>(marks: Mark[]) => {
  const ids = marks.map(({ id }) => id);

  return marks.filter(({ id }, index) => ids.indexOf(id) === index);
};

const mergeReferences = (target: ReadBook, sources: ReadBook[]): BookReferences => {
  const books = [target, ...sources];
  const booksByDateRead = [...books].sort((a, b) =>
    (a.dateRead ?? "").localeCompare(b.dateRead ?? ""),
  );

  return {
    bookmarks: getUniqueMarks(books.flatMap(({ bookmarks }) => bookmarks)),
    highlights: getUniqueMarks(books.flatMap(({ highlights }) => highlights)),
    positions: getLatestPositions(booksByDateRead.flatMap(({ positions }) => positions)),
  };
};

const moveReferences = (
  { bookmarks, highlights, positions }: BookReferences,
  fileId: string,
  replacementId: string,
): BookReferences => {
  const moveMark = <Mark extends { fileId: string }>(mark: Mark) =>
    mark.fileId === fileId ? { ...mark, fileId: replacementId } : mark;

  return {
    bookmarks: bookmarks.map(moveMark),
    highlights: highlights.map(moveMark),
    positions: getLatestPositions(positions.map(moveMark)),
  };
};

const pickReferences = (
  { bookmarks, highlights, positions }: BookReferences,
  fileIds: string[],
): BookReferences => {
  const isPicked = ({ fileId }: { fileId: string }) => fileIds.includes(fileId);

  return {
    bookmarks: bookmarks.filter(isPicked),
    highlights: highlights.filter(isPicked),
    positions: positions.filter(isPicked),
  };
};

const makeAuthors = async (names: string[], saved: BookAuthor[] = []): Promise<BookAuthor[]> => {
  const keys = names.map(getBookAuthorKey);
  const tagged = await models.BookModel.find({
    "authors.key": { $in: keys },
    "authors.tagId": { $type: "string" },
  })
    .select({ authors: 1 })
    .lean();

  const tagIds = new Map(
    [...tagged.flatMap((book) => book.authors), ...saved]
      .filter((author) => author.tagId)
      .map((author) => [author.key, author.tagId]),
  );

  return names.map((name, index) => ({
    key: keys[index],
    name,
    tagId: tagIds.get(keys[index]) ?? null,
  }));
};

const makeSeries = (series: BookSeriesInfo | null): models.BookSchema["series"] =>
  series ? { index: series.index, key: getBookSeriesKey(series.name), name: series.name } : null;

const makeBookFields = async (
  files: BookFile[],
  references: BookReferences,
  saved?: models.BookSchema,
) => {
  const details = files.map((file) => file.book).filter(Boolean);
  const edited = new Set(saved?.editedFields);

  const authors = edited.has("authors")
    ? saved.authors
    : await makeAuthors(details.find((book) => book.authors.length)?.authors ?? [], saved?.authors);
  const name = edited.has("name")
    ? saved.name
    : (details.find((book) => book.title)?.title ?? files[0].originalName ?? "Untitled");
  const series = edited.has("series")
    ? saved.series
    : makeSeries(details.find((book) => book.series)?.series ?? null);

  return {
    ...pickReferences(
      references,
      files.map((file) => file.id),
    ),
    authorName: authors.map((author) => author.name).join(", "),
    authors,
    coverFileId: (files.find((file) => file.book?.hasCover) ?? files[0]).id,
    fileIds: files.map((file) => file.id),
    isAudiobook: files.every((file) => file.ext === AUDIOBOOK_EXT),
    key: getBookTitleKey(name),
    name,
    series,
  } satisfies BookUpdates;
};

const getChangedPartFields = (
  saved: models.BookSchema,
  files: BookFile[],
  positions: BookPosition[],
  knownFileIds: string[],
): BookUpdates => {
  const fileIds = files.map(({ id }) => id);
  const parts = getBookParts(files);
  const position = positions.at(-1);

  const isListening = parts.some(({ id }) => id === position?.fileId);
  if (!isListening || isDeepEqual(saved.fileIds, fileIds)) return {};

  const hasNewPart =
    parts.length > 1 &&
    fileIds.length > saved.fileIds.length &&
    parts.some(({ id }) => !knownFileIds.includes(id));

  return getReadFields(files, position, hasNewPart ? "reading" : saved.status);
};

const getIsLastPositionLost = (
  { positions }: models.BookSchema,
  fileIds: string[],
  references: BookReferences,
) => {
  const lastFileId = positions.at(-1)?.fileId;

  return (
    references.positions.some(({ fileId }) => fileId === lastFileId) &&
    !fileIds.includes(lastFileId)
  );
};

const getRemainingReadFields = (files: BookFile[], positions: BookPosition[]): BookUpdates =>
  positions.length
    ? getReadFields(files, positions.at(-1), "unread")
    : { dateRead: null, progress: 0, status: "unread" };

const getChangedFields = (saved: models.BookSchema, fields: BookUpdates): BookUpdates =>
  Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => !isDeepEqual(saved[key] ?? null, value)),
  );

const saveBook = async (saved: models.BookSchema, fields: BookUpdates, withDate = true) => {
  const updates = getChangedFields(saved, fields);
  if (!Object.keys(updates).length) return saved;

  if (withDate) updates.dateModified = dayjs().toISOString();

  await models.BookModel.updateOne({ _id: saved.id }, { $set: updates }, metadataWriteOptions());

  socket.emitVolatile("onBookUpdated", { id: saved.id, updates });

  return { ...saved, ...updates };
};

const writeBook = async (
  saved: models.BookSchema,
  fileIds: string[],
  references: BookReferences = saved,
  knownFileIds = saved.fileIds,
) => {
  const files = await listBookFiles(fileIds);

  if (files.length) {
    const fields = await makeBookFields(files, references, saved);

    return saveBook(saved, {
      ...fields,
      ...(getIsLastPositionLost(saved, fields.fileIds, references)
        ? getRemainingReadFields(files, fields.positions)
        : getChangedPartFields(saved, files, fields.positions, knownFileIds)),
    });
  } else {
    await models.BookModel.deleteOne({ _id: saved.id }, metadataWriteOptions());
    socket.emitVolatile("onBookDeleted", { ids: [saved.id] });

    return null;
  }
};

const createFileBook = async (file: BookFile, references: ReadBook = EMPTY_REFERENCES) => {
  const dateCreated = dayjs().toISOString();
  const progress = references.positions[0]?.percent ?? 0;
  const book: Omit<models.BookSchema, "id"> = {
    ...(await makeBookFields([file], references)),
    dateCreated,
    dateModified: dateCreated,
    dateRead: references.positions.length ? (references.dateRead ?? null) : null,
    editedFields: [],
    progress,
    status: getReadStatus("unread", progress),
  };

  const res = await new models.BookModel(book).save(metadataSaveOptions());
  const created = { ...book, id: String(res._id) };

  socket.emitVolatile("onBookCreated", created);

  return created;
};

const findMatchingBook = async ({ book }: BookFile) => {
  if (!book?.key || !book.authors.length) return null;

  const authorKeys = new Set(book.authors.map(getBookAuthorKey));
  const [named] = (await listBooks({ key: book.key })).filter((candidate) =>
    candidate.authors.some((author) => authorKeys.has(author.key)),
  );
  if (named) return named;

  const files = (
    await models.FileModel.find({ "book.key": book.key }).select({ book: 1 }).lean()
  ).filter((file) => file.book.authors.some((name) => authorKeys.has(getBookAuthorKey(name))));

  const [linked] = await listBooks({ fileIds: { $in: files.map((file) => file._id) } });

  return linked ?? null;
};

const getLastReadBook = (books: models.BookSchema[]) =>
  books.reduce((latest, book) => ((book.dateRead ?? "") > (latest.dateRead ?? "") ? book : latest));

const absorbBooks = async (
  target: models.BookSchema,
  books: models.BookSchema[],
  readBooks = books,
) => {
  if (!readBooks.length) return target;

  const editedFields = [...target.editedFields];
  const edits: BookUpdates = {};

  for (const book of books) {
    for (const field of DETAILS) {
      if (editedFields.includes(field) || !book.editedFields.includes(field)) continue;

      Object.assign(edits, { [field]: book[field] });
      editedFields.push(field);
    }
  }

  const latest = getLastReadBook([target, ...readBooks]);

  return saveBook(target, {
    ...edits,
    dateRead: latest.dateRead ?? null,
    editedFields,
    progress: latest.progress,
    status: latest.status,
  });
};

const moveFilesToBook = async (target: models.BookSchema, fileIds: string[]) => {
  const sources = await listBooks({ _id: { $ne: target.id }, fileIds: { $in: fileIds } });
  const emptied = sources.filter((source) =>
    source.fileIds.every((fileId) => fileIds.includes(fileId)),
  );

  const readSources = sources.filter(
    (source) => emptied.includes(source) || fileIds.includes(source.positions.at(-1)?.fileId),
  );

  const updated = await writeBook(
    await absorbBooks(target, emptied, readSources),
    [...target.fileIds, ...fileIds],
    mergeReferences(
      target,
      sources.map((source) =>
        readSources.includes(source) ? source : { ...source, dateRead: null },
      ),
    ),
    getLastReadBook([target, ...readSources]).fileIds,
  );

  for (const source of sources)
    await writeBook(
      source,
      source.fileIds.filter((fileId) => !fileIds.includes(fileId)),
    );

  return updated;
};

const addFileTags = async (tagIdsByFile: Map<string, string[]>) => {
  for (const [fileId, addedTagIds] of tagIdsByFile) {
    if (!addedTagIds.length) continue;

    const res = await actions.editFileTags({ addedTagIds, fileIds: [fileId] });
    if (!res.success) throw new Error(res.error);
  }
};

const getAuthorTagId = async (author: BookAuthor, getDirectory: () => Promise<TagDirectory>) => {
  const { categoryId } = getConfig().books.authors;

  if (author.tagId && (await models.TagModel.exists({ _id: author.tagId }))) return author.tagId;
  else if (!categoryId) return null;
  else {
    const directory = await getDirectory();
    const sourceId: TagSourceId = { id: author.key, kind: "author", source: "books" };
    const tagId =
      (await findSourceTag(directory, author.name, sourceId)) ??
      (await createSourceTag(directory, { name: author.name, parentIds: [categoryId], sourceId }));

    await withMetadataMutation(async () => {
      for (const book of await listBooks({ "authors.key": author.key }))
        await saveBook(
          book,
          {
            authors: book.authors.map((bookAuthor) =>
              bookAuthor.key === author.key ? { ...bookAuthor, tagId } : bookAuthor,
            ),
          },
          false,
        );
    });

    return tagId;
  }
};

const makeDirectoryLoader = () => {
  let directory: Promise<TagDirectory> = null;

  return () => (directory ??= loadTagDirectory());
};

const tagBook = async (book: models.BookSchema, getDirectory: () => Promise<TagDirectory>) => {
  const tagIds: string[] = [];

  for (const author of book.authors) {
    const tagId = await getAuthorTagId(author, getDirectory);
    if (tagId) tagIds.push(tagId);
  }

  if (!tagIds.length) return;

  const files = await models.FileModel.find({ _id: { $in: objectIds(book.fileIds) } })
    .select({ tagIds: 1 })
    .lean();

  await addFileTags(
    new Map(
      files.map((file) => {
        const fileTagIds = new Set(file.tagIds.map(String));

        return [String(file._id), tagIds.filter((tagId) => !fileTagIds.has(tagId))];
      }),
    ),
  );
};

// @generator-ignore-export
export const regenBooksByFileIds = (fileIds: string[]) =>
  withMetadataMutation(async () => {
    if (!fileIds.length) return;

    const books = await listBooks({ fileIds: { $in: fileIds } });
    const bookedIds = new Set(books.flatMap((book) => book.fileIds));

    for (const book of books) await writeBook(book, book.fileIds);

    for (const file of await listBookFiles(fileIds.filter((fileId) => !bookedIds.has(fileId)))) {
      if (!file.book || !getIsBook(file.ext)) continue;

      const match = await findMatchingBook(file);

      if (match) await writeBook(match, [...match.fileIds, file.id]);
      else await createFileBook(file);
    }
  });

// @generator-ignore-export
export const replaceBookFile = (fileId: string, replacementId: string) =>
  withMetadataMutation(async () => {
    const [source] = await listBooks({ fileIds: fileId });
    if (!source) return;

    const [target] = await listBooks({ fileIds: replacementId });

    if (!target)
      await writeBook(
        source,
        source.fileIds.map((id) => (id === fileId ? replacementId : id)),
        moveReferences(source, fileId, replacementId),
      );
    else if (target.id === source.id)
      await writeBook(source, source.fileIds, moveReferences(source, fileId, replacementId));
    else {
      const moved = moveReferences(pickReferences(source, [fileId]), fileId, replacementId);

      await writeBook(
        await absorbBooks(target, source.fileIds.length === 1 ? [source] : []),
        target.fileIds,
        mergeReferences(target, [{ ...moved, dateRead: source.dateRead }]),
      );
    }
  });

// @generator-ignore-export
export const replaceBookAuthorTag = async (tagId: string, replacementId: string | null) => {
  for (const book of await listBooks({ "authors.tagId": tagId }))
    await saveBook(
      book,
      {
        authors: book.authors.map((author) =>
          author.tagId === tagId ? { ...author, tagId: replacementId } : author,
        ),
      },
      false,
    );
};

// @generator-ignore-export
export const tagBookAuthors = async (fileIds: string[]) => {
  try {
    const getDirectory = makeDirectoryLoader();

    for (const book of await listBooks({ fileIds: { $in: fileIds } }))
      await tagBook(book, getDirectory);
  } catch (error) {
    checkBackgroundExecution();
    workSignal.getStore()?.throwIfAborted();

    fileLog(`Failed to tag the authors of books ${fileIds.join(", ")}: ${error.message}`, {
      type: "error",
    });
  }
};

export const addBookBookmark = makeAction(
  async (bookmark: Omit<BookBookmark, "dateCreated" | "id">) =>
    withMetadataMutation(async () => {
      const book = await findFileBook(bookmark.fileId);

      return saveBook(
        book,
        {
          bookmarks: [
            ...book.bookmarks,
            { ...bookmark, dateCreated: dayjs().toISOString(), id: randomUUID() },
          ],
        },
        false,
      );
    }),
);

export const addBookHighlight = makeAction(
  async (highlight: Omit<BookHighlight, "dateCreated" | "id">) =>
    withMetadataMutation(async () => {
      const book = await findFileBook(highlight.fileId);

      return saveBook(
        book,
        {
          highlights: [
            ...book.highlights,
            { ...highlight, dateCreated: dayjs().toISOString(), id: randomUUID() },
          ],
        },
        false,
      );
    }),
);

export const attachBookFiles = makeAction(
  async ({ fileIds, id }: { fileIds: string[]; id: string }) =>
    withMetadataMutation(async () => {
      const book = await findBook(id);
      const files = (await listBookFiles(fileIds)).filter((file) => getIsBook(file.ext));
      if (!files.length)
        throw new Error("Only M4B files and document types selected in Settings can be attached");

      return moveFilesToBook(
        book,
        files.map((file) => file.id),
      );
    }),
);

export const deleteBookMarks = makeAction(
  async ({ id, markIds }: { id: string; markIds: string[] }) =>
    withMetadataMutation(async () => {
      const book = await findBook(id);

      return saveBook(
        book,
        {
          bookmarks: book.bookmarks.filter((bookmark) => !markIds.includes(bookmark.id)),
          highlights: book.highlights.filter((highlight) => !markIds.includes(highlight.id)),
        },
        false,
      );
    }),
);

export const detachBookFile = makeAction(async ({ fileId, id }: { fileId: string; id: string }) =>
  withMetadataMutation(async () => {
    const book = await findBook(id);
    if (!book.fileIds.includes(fileId)) throw new Error("This file isn't in this book");
    if (book.fileIds.length < 2) throw new Error("A book needs at least one file");

    const [file] = await listBookFiles([fileId]);
    const [holder] = await listBooks({ _id: { $ne: id }, fileIds: fileId });
    const references = pickReferences(book, [fileId]);

    if (holder)
      await writeBook(
        holder,
        holder.fileIds,
        mergeReferences(holder, [{ ...references, dateRead: book.dateRead }]),
      );
    else if (file) await createFileBook(file, { ...references, dateRead: book.dateRead });

    return writeBook(
      book,
      book.fileIds.filter((bookFileId) => bookFileId !== fileId),
    );
  }),
);

export const getBookByFileId = makeAction(
  async ({ fileId }: { fileId: string }) => (await listBooks({ fileIds: fileId }))[0] ?? null,
);

export const linkBookAuthorTags = makeAction(async () => {
  if (!getConfig().books.authors.categoryId) return null;

  const books = await models.BookModel.find({ "authors.0": { $exists: true } })
    .select({ _id: 1 })
    .lean();
  const queue = books.map(({ _id }) => String(_id));

  return startJob({
    label: "Author Tag Linking",
    run: async (job) => {
      const getDirectory = makeDirectoryLoader();

      await runJobQueue(job, queue, async (id) => {
        const [book] = await listBooks({ _id: id });
        if (book) await tagBook(book, getDirectory);
      });
    },
    total: queue.length,
    type: "linkBookAuthorTags",
  });
});

export const listBookGroups = makeAction(
  async ({
    key,
    kind,
    name,
    page = 1,
    pageSize,
    sortValue = { isDesc: false, key: "name" },
  }: {
    key?: string;
    kind: BookGroupKind;
    name?: string;
    page?: number;
    pageSize: number;
    sortValue?: { isDesc: boolean; key: string };
  }) => {
    const field = kind === "author" ? "authors" : "series";
    const sortDir = sortValue.isDesc ? -1 : 1;
    const $sort: Record<string, -1 | 1> =
      sortValue.key === "bookCount" ? { bookCount: sortDir, name: 1 } : { name: sortDir };
    const nameClauses = name ? makeRegexSearchClauses([`${field}.name`], name) : [];
    const $match = {
      $and: [{ [`${field}.key`]: key ?? { $gt: "" } }, ...nameClauses],
    };

    const pipeline: PipelineStage[] = [
      { $match },
      { $sort: { "series.index": 1, name: 1, _id: 1 } },
      ...(kind === "author" ? [{ $unwind: "$authors" }, { $match }] : []),
      {
        $group: {
          _id: `$${field}.key`,
          bookCount: { $sum: 1 },
          coverFileId: { $first: "$coverFileId" },
          finishedCount: { $sum: { $cond: [{ $eq: ["$status", "finished"] }, 1, 0] } },
          name: { $first: `$${field}.name` },
          tagId: { $max: kind === "author" ? "$authors.tagId" : null },
        },
      },
    ];

    const [groups, [counted]] = await Promise.all([
      models.BookModel.aggregate<Omit<BookGroup, "key"> & { _id: string }>([
        ...pipeline,
        { $sort },
        { $skip: Math.max(0, page - 1) * pageSize },
        { $limit: pageSize },
      ])
        .collation(TAG_NAME_COLLATION)
        .allowDiskUse(true),
      models.BookModel.aggregate<{ count: number }>([...pipeline, { $count: "count" }])
        .collation(TAG_NAME_COLLATION)
        .allowDiskUse(true),
    ]);

    return {
      items: groups.map(({ _id, ...group }): BookGroup => ({
        ...group,
        coverFileId: group.coverFileId && String(group.coverFileId),
        key: _id,
      })),
      pageCount: Math.ceil((counted?.count ?? 0) / pageSize),
    };
  },
);

export const mergeBooks = makeAction(async ({ id, ids }: { id: string; ids: string[] }) =>
  withMetadataMutation(async () => {
    const target = await findBook(id);
    const sources = await listBooks({ _id: { $in: ids.filter((bookId) => bookId !== id) } });
    if (!sources.length) throw new Error("Select at least two books to merge");

    return moveFilesToBook(
      target,
      sources.flatMap((source) => source.fileIds),
    );
  }),
);

export const saveBookDetails = makeAction(
  async ({
    authors,
    id,
    name,
    series,
  }: {
    authors?: string;
    id: string;
    name?: string;
    series?: BookSeriesInfo | null;
  }) => {
    const book = await withMetadataMutation(async () => {
      const saved = await findBook(id);
      const updates: BookUpdates = {};
      const edited = new Set(saved.editedFields);

      if (authors !== undefined) {
        updates.authors = await makeAuthors(parseBookAuthors([authors]), saved.authors);
        updates.authorName = updates.authors.map((author) => author.name).join(", ");
        edited.add("authors");
      }

      if (name !== undefined) {
        if (!name.trim()) throw new Error("A title is required");

        updates.name = name.trim();
        updates.key = getBookTitleKey(updates.name);
        edited.add("name");
      }

      if (series !== undefined) {
        updates.series = makeSeries(
          series?.name.trim() ? { index: series.index, name: series.name.trim() } : null,
        );
        edited.add("series");
      }

      return saveBook(saved, { ...updates, editedFields: [...edited].sort() });
    });

    if (authors !== undefined) await tagBookAuthors(book.fileIds);

    return book;
  },
);

export const saveBookPosition = makeAction(async (position: BookPosition) =>
  withMetadataMutation(async () => {
    const [book] = await listBooks({ fileIds: position.fileId });
    if (!book) return null;

    const files = book.fileIds.length > 1 ? await listBookFiles(book.fileIds) : [];

    return saveBook(
      book,
      {
        ...getReadFields(files, position, book.status),
        dateRead: dayjs().toISOString(),
        positions: [...book.positions.filter(({ fileId }) => fileId !== position.fileId), position],
      },
      false,
    );
  }),
);

export const setBookStatus = makeAction(
  async ({ ids, status }: { ids: string[]; status: BookStatus }) =>
    withMetadataMutation(async () => {
      for (const book of await listBooks({ _id: { $in: ids } }))
        await saveBook(
          book,
          status === "unread" ? { dateRead: null, positions: [], progress: 0, status } : { status },
          false,
        );
    }),
);

export const updateBookHighlight = makeAction(
  async ({ color, highlightId, id }: { color: string; highlightId: string; id: string }) =>
    withMetadataMutation(async () => {
      const book = await findBook(id);

      return saveBook(
        book,
        {
          highlights: book.highlights.map((highlight) =>
            highlight.id === highlightId ? { ...highlight, color } : highlight,
          ),
        },
        false,
      );
    }),
);
