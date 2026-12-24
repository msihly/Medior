export const RATING_HOTKEY_KEYS = [
  "rate1",
  "rate2",
  "rate3",
  "rate4",
  "rate5",
  "rate6",
  "rate7",
  "rate8",
  "rate9",
] as const;

export type RatingHotkeyKey = (typeof RATING_HOTKEY_KEYS)[number];

export type RatingHotkeys = Record<RatingHotkeyKey, string>;

export type FileHotkeys = RatingHotkeys & {
  deleteFiles: string;
  detectFaces: string;
  editTags: string;
  fileAbove: string;
  fileBelow: string;
  fileInfo: string;
  nextFile: string;
  previousFile: string;
  selectAll: string;
};

export interface ItemNavHotkeys {
  itemAbove: string;
  itemBelow: string;
  nextItem: string;
  previousItem: string;
}

export interface NavHotkeys {
  above: string;
  below: string;
  next: string;
  previous: string;
}

export type SelectionHotkeys = ItemNavHotkeys & RatingHotkeys & { selectAll: string };

export interface Hotkeys {
  bookReader: {
    nextFile: string;
    nextPage: string;
    previousFile: string;
    previousPage: string;
  };
  books: ItemNavHotkeys & { selectAll: string };
  carousel: RatingHotkeys & {
    addBookmark: string;
    deleteFiles: string;
    detectFaces: string;
    editTags: string;
    fileInfo: string;
    nextFile: string;
    nextFrame: string;
    playPause: string;
    previousFile: string;
    previousFrame: string;
    seekBackward30Seconds: string;
    seekBackward3Seconds: string;
    seekForward30Seconds: string;
    seekForward3Seconds: string;
    volumeDown: string;
    volumeUp: string;
  };
  collectionEditor: Omit<FileHotkeys, "deleteFiles"> & {
    removeFiles: string;
  };
  collectionManager: ItemNavHotkeys;
  home: FileHotkeys;
  importManager: ItemNavHotkeys;
  mediaPrograms: SelectionHotkeys;
  mediaTransformer: ItemNavHotkeys;
  music: SelectionHotkeys;
  tagManager: SelectionHotkeys;
}

const ITEM_NAV_HOTKEY_DEFAULTS: ItemNavHotkeys = {
  itemAbove: "ArrowUp",
  itemBelow: "ArrowDown",
  nextItem: "ArrowRight",
  previousItem: "ArrowLeft",
};

const RATING_HOTKEY_DEFAULTS: RatingHotkeys = {
  rate1: "1",
  rate2: "2",
  rate3: "3",
  rate4: "4",
  rate5: "5",
  rate6: "6",
  rate7: "7",
  rate8: "8",
  rate9: "9",
};

const FILE_HOTKEY_DEFAULTS = {
  detectFaces: "F",
  editTags: "T",
  fileAbove: "ArrowUp",
  fileBelow: "ArrowDown",
  fileInfo: "I",
  nextFile: "ArrowRight",
  previousFile: "ArrowLeft",
  ...RATING_HOTKEY_DEFAULTS,
};

const SELECTION_HOTKEY_DEFAULTS: SelectionHotkeys = {
  ...ITEM_NAV_HOTKEY_DEFAULTS,
  ...RATING_HOTKEY_DEFAULTS,
  selectAll: "Ctrl+A",
};

export const DEFAULT_HOTKEYS: Hotkeys = {
  bookReader: {
    nextFile: "Ctrl+ArrowRight",
    nextPage: "ArrowRight",
    previousFile: "Ctrl+ArrowLeft",
    previousPage: "ArrowLeft",
  },
  books: { ...ITEM_NAV_HOTKEY_DEFAULTS, selectAll: "Ctrl+A" },
  carousel: {
    addBookmark: "B",
    deleteFiles: "Delete",
    detectFaces: "F",
    editTags: "T",
    fileInfo: "I",
    nextFile: "ArrowRight",
    nextFrame: "Alt+ArrowRight",
    playPause: "Space",
    previousFile: "ArrowLeft",
    previousFrame: "Alt+ArrowLeft",
    ...RATING_HOTKEY_DEFAULTS,
    seekBackward30Seconds: "Ctrl+ArrowLeft",
    seekBackward3Seconds: "Shift+ArrowLeft",
    seekForward30Seconds: "Ctrl+ArrowRight",
    seekForward3Seconds: "Shift+ArrowRight",
    volumeDown: "ArrowDown",
    volumeUp: "ArrowUp",
  },
  collectionEditor: {
    ...FILE_HOTKEY_DEFAULTS,
    removeFiles: "Delete",
    selectAll: "Ctrl+A",
  },
  collectionManager: { ...ITEM_NAV_HOTKEY_DEFAULTS },
  home: { deleteFiles: "Delete", ...FILE_HOTKEY_DEFAULTS, selectAll: "Ctrl+A" },
  importManager: { ...ITEM_NAV_HOTKEY_DEFAULTS },
  mediaPrograms: { ...SELECTION_HOTKEY_DEFAULTS },
  mediaTransformer: { ...ITEM_NAV_HOTKEY_DEFAULTS },
  music: { ...SELECTION_HOTKEY_DEFAULTS },
  tagManager: { ...SELECTION_HOTKEY_DEFAULTS },
};

interface HotkeyEvent {
  altKey: boolean;
  ctrlKey: boolean;
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
}

const normalizeKey = (key: string) => (key === " " ? "space" : key.toLowerCase());

export const getFileNavHotkeys = (
  hotkeys: Pick<FileHotkeys, "fileAbove" | "fileBelow" | "nextFile" | "previousFile">,
): NavHotkeys => ({
  above: hotkeys.fileAbove,
  below: hotkeys.fileBelow,
  next: hotkeys.nextFile,
  previous: hotkeys.previousFile,
});

export const getHotkey = ({ altKey, ctrlKey, key, metaKey, shiftKey }: HotkeyEvent) => {
  if (["Alt", "Control", "Meta", "Shift"].includes(key)) return null;
  else if (key === "Backspace") return "";
  else
    return [
      ctrlKey ? "Ctrl" : null,
      altKey ? "Alt" : null,
      shiftKey ? "Shift" : null,
      metaKey ? "Meta" : null,
      key === " " ? "Space" : key.length === 1 ? key.toUpperCase() : key,
    ]
      .filter(Boolean)
      .join("+");
};

export const getHotkeyRating = (event: HotkeyEvent, hotkeys: RatingHotkeys) => {
  const index = RATING_HOTKEY_KEYS.findIndex((key) => matchesHotkey(event, hotkeys[key]));

  return index < 0 ? null : index + 1;
};

export const getItemNavHotkeys = (hotkeys: ItemNavHotkeys): NavHotkeys => ({
  above: hotkeys.itemAbove,
  below: hotkeys.itemBelow,
  next: hotkeys.nextItem,
  previous: hotkeys.previousItem,
});

export const getNavHotkeyKey = (event: HotkeyEvent, hotkeys: NavHotkeys) =>
  (Object.keys(hotkeys) as (keyof NavHotkeys)[]).find((key) =>
    matchesHotkey(event, hotkeys[key]),
  ) ?? null;

export const matchesHotkey = (event: HotkeyEvent, hotkey: string) => {
  if (!hotkey) return false;

  const parts = hotkey.split("+");
  const key = hotkey.endsWith("+") ? "+" : parts.at(-1);

  return (
    event.altKey === parts.includes("Alt") &&
    event.ctrlKey === parts.includes("Ctrl") &&
    event.metaKey === parts.includes("Meta") &&
    event.shiftKey === parts.includes("Shift") &&
    normalizeKey(event.key) === normalizeKey(key)
  );
};
