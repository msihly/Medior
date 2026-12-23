import { Field, LabelColumns } from "medior/components";
import * as BackupInputs from "./backup-inputs";
import * as Checkbox from "./checkbox";
import * as ColorPicker from "./color-picker";
import * as Dropdown from "./dropdown";
import * as ExtColumn from "./ext-column";
import * as FolderInput from "./folder-input";
import * as FolderSize from "./folder-size";
import * as FontDropdown from "./font-dropdown";
import * as Group from "./group";
import * as HomeTabs from "./home-tabs";
import * as Input from "./input";
import * as ListInput from "./list-input";
import * as MirrorStatus from "./mirror-status";
import * as NumInput from "./num-input";
import * as PlayerFields from "./player-fields";
import * as ProgramTagLabels from "./program-tag-labels";
import * as RatingLevels from "./rating-levels";
import * as SecretInput from "./secret-input";
import * as Section from "./section";
import * as SortMenu from "./sort-menu";
import * as SourceOrder from "./source-order";
import * as StorageInputs from "./storage-inputs";
import * as StorageStatus from "./storage-status";
import * as SubtitleStyleFields from "./subtitle-style-fields";
import * as TagInput from "./tag-input";
import * as Warning from "./warning";

export const Settings = {
  ...BackupInputs,
  ...Checkbox,
  ...ColorPicker,
  ...Dropdown,
  ...ExtColumn,
  Field,
  ...FolderInput,
  ...FolderSize,
  ...FontDropdown,
  ...Group,
  ...HomeTabs,
  ...Input,
  LabelColumns,
  ...ListInput,
  ...MirrorStatus,
  ...NumInput,
  ...PlayerFields,
  ...ProgramTagLabels,
  ...RatingLevels,
  ...SecretInput,
  ...Section,
  ...SortMenu,
  ...SourceOrder,
  ...StorageInputs,
  ...StorageStatus,
  ...SubtitleStyleFields,
  ...TagInput,
  ...Warning,
};
