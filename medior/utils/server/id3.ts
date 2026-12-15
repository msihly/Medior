import fs from "fs/promises";

const FRAME_HEADER_SIZE = 10;
const TAG_HEADER_SIZE = 10;

const POPM_RATINGS: [byte: number, rating: number][] = [
  [1, 2],
  [13, 1],
  [54, 3],
  [64, 4],
  [118, 5],
  [128, 6],
  [186, 7],
  [196, 8],
  [242, 9],
  [255, 9],
];

const TEXT_ENCODINGS: Record<number, { encoding: BufferEncoding; terminator: Buffer }> = {
  0: { encoding: "latin1", terminator: Buffer.from([0]) },
  1: { encoding: "utf16le", terminator: Buffer.from([0, 0]) },
  2: { encoding: "utf16le", terminator: Buffer.from([0, 0]) },
  3: { encoding: "utf8", terminator: Buffer.from([0]) },
};

const V3_COMPRESSED = 0x80;
const V3_ENCRYPTED = 0x40;
const V3_GROUPED = 0x20;

const V4_GROUPED = 0x40;
const V4_COMPRESSED = 0x08;
const V4_ENCRYPTED = 0x04;
const V4_UNSYNCHRONISED = 0x02;
const V4_LENGTH_INDICATED = 0x01;

const readFrameSize = (buffer: Buffer, offset: number) =>
  buffer.subarray(offset, offset + 4).some((byte) => byte & 0x80)
    ? buffer.readUInt32BE(offset)
    : readSyncSafe(buffer, offset);

const readSyncSafe = (buffer: Buffer, offset: number) =>
  (buffer[offset] << 21) |
  (buffer[offset + 1] << 14) |
  (buffer[offset + 2] << 7) |
  buffer[offset + 3];

const resynchronise = (buffer: Buffer) => {
  const restored = Buffer.alloc(buffer.length);
  let length = 0;

  for (let index = 0; index < buffer.length; index++) {
    restored[length++] = buffer[index];

    if (buffer[index] === 0xff && buffer[index + 1] === 0x00) index++;
  }

  return restored.subarray(0, length);
};

const readPopularimeterRating = (content: Buffer) => {
  const emailEnd = content.indexOf(0);
  return emailEnd < 0 || emailEnd + 1 >= content.length ? null : content[emailEnd + 1];
};

const decodeText = (bytes: Buffer, encodingByte: number) => {
  const byteOrderMark = encodingByte === 1 ? bytes.toString("hex", 0, 2) : "";
  const body = byteOrderMark === "feff" || byteOrderMark === "fffe" ? bytes.subarray(2) : bytes;
  const text =
    encodingByte === 2 || byteOrderMark === "feff"
      ? Buffer.from(body.subarray(0, body.length & ~1)).swap16()
      : body;

  return text.toString(TEXT_ENCODINGS[encodingByte].encoding).replace(/\0+$/, "");
};

const findTerminator = (content: Buffer, terminator: Buffer) => {
  for (let index = 1; index + terminator.length <= content.length; index += terminator.length)
    if (content.subarray(index, index + terminator.length).equals(terminator)) return index;

  return -1;
};

const readId3Frames = async (
  filePath: string,
  frameId: string,
  readFrame: (content: Buffer) => boolean,
) => {
  const file = await fs.open(filePath, "r");

  try {
    const header = Buffer.alloc(TAG_HEADER_SIZE);
    const { bytesRead } = await file.read(header, 0, TAG_HEADER_SIZE, 0);

    if (bytesRead < TAG_HEADER_SIZE || header.toString("latin1", 0, 3) !== "ID3") return;

    const version = header[3];
    const tagFlags = header[5];
    const tagSize = Math.min(readSyncSafe(header, 6), (await file.stat()).size - TAG_HEADER_SIZE);

    if (version !== 3 && version !== 4) return;

    const isTagUnsynchronised = (tagFlags & 0x80) !== 0;
    let tag: Buffer = null;

    if (isTagUnsynchronised) {
      tag = Buffer.alloc(tagSize);
      await file.read(tag, 0, tagSize, TAG_HEADER_SIZE);

      if (version === 3) tag = resynchronise(tag);
    }

    const read = async (offset: number, length: number) => {
      if (tag) return tag.subarray(offset, offset + length);
      else {
        const buffer = Buffer.alloc(length);
        const res = await file.read(buffer, 0, length, TAG_HEADER_SIZE + offset);

        return buffer.subarray(0, res.bytesRead);
      }
    };

    const tagLength = tag ? tag.length : tagSize;
    let offset = 0;

    if (tagFlags & 0x40) {
      const extended = await read(0, 4);
      if (extended.length < 4) return;

      offset = version === 4 ? readSyncSafe(extended, 0) : extended.readUInt32BE(0) + 4;
    }

    while (offset + FRAME_HEADER_SIZE <= tagLength) {
      const frameHeader = await read(offset, FRAME_HEADER_SIZE);

      if (frameHeader.length < FRAME_HEADER_SIZE || frameHeader[0] === 0) break;

      const id = frameHeader.toString("latin1", 0, 4);
      const size = version === 4 ? readFrameSize(frameHeader, 4) : frameHeader.readUInt32BE(4);
      const flags = frameHeader[9];

      if (offset + FRAME_HEADER_SIZE + size > tagLength) break;

      if (id === frameId) {
        const isUnreadable =
          version === 4
            ? (flags & (V4_COMPRESSED | V4_ENCRYPTED)) !== 0
            : (flags & (V3_COMPRESSED | V3_ENCRYPTED)) !== 0;
        const skippedCount =
          version === 4
            ? ((flags & V4_GROUPED) !== 0 ? 1 : 0) + ((flags & V4_LENGTH_INDICATED) !== 0 ? 4 : 0)
            : (flags & V3_GROUPED) !== 0
              ? 1
              : 0;

        const isFrameUnsynchronised =
          version === 4 && (isTagUnsynchronised || (flags & V4_UNSYNCHRONISED) !== 0);

        if (!isUnreadable) {
          const content = (await read(offset + FRAME_HEADER_SIZE, size)).subarray(skippedCount);

          if (readFrame(isFrameUnsynchronised ? resynchronise(content) : content)) return;
        }
      }

      offset += FRAME_HEADER_SIZE + size;
    }
  } finally {
    await file.close();
  }
};

const readPopularimeterByte = async (filePath: string) => {
  let rating: number = null;

  await readId3Frames(filePath, "POPM", (content) => {
    rating = readPopularimeterRating(content);

    return !!rating;
  });

  return rating;
};

export const readId3Rating = async (filePath: string) => {
  const byte = await readPopularimeterByte(filePath);
  if (!byte) return null;

  return POPM_RATINGS.reduce((closest, entry) =>
    Math.abs(entry[0] - byte) < Math.abs(closest[0] - byte) ? entry : closest,
  )[1];
};

export const readId3UserTexts = async (filePath: string) => {
  const texts = new Map<string, string>();

  await readId3Frames(filePath, "TXXX", (content) => {
    const encodingByte = content[0];
    const terminator = TEXT_ENCODINGS[encodingByte]?.terminator;
    const descriptionEnd = terminator ? findTerminator(content, terminator) : -1;

    if (descriptionEnd > 0)
      texts.set(
        decodeText(content.subarray(1, descriptionEnd), encodingByte),
        decodeText(content.subarray(descriptionEnd + terminator.length), encodingByte),
      );

    return false;
  });

  return texts;
};
