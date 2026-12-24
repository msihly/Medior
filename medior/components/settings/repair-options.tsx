import { Card, Comp, NumInput, RepairCheckbox, View, ViewProps } from "medior/components";
import { RepairStore } from "medior/store";
import { colors } from "medior/utils/client";

const checkboxColumnProps: ViewProps = {
  column: true,
  margins: { left: "1rem" },
  spacing: "0.5rem",
};

export interface RepairOptionsProps {
  store: RepairStore;
}

export const RepairOptions = Comp(({ store }: RepairOptionsProps) => (
  <Card
    header="Select Issues to Repair"
    spacing="0.5rem"
    overflow="hidden auto"
    bgColor={colors.foregroundCard}
  >
    <RepairCheckbox
      label="Storage Reconciliation"
      description="Runs first, restoring verified paths and listing missing records and untracked files for removal or re-import below."
      checked={store.storage}
      setChecked={store.setStorage}
      disabled={store.isRunning}
    />

    <RepairCheckbox
      label="Mirror Reconciliation"
      description="Compares every mirror folder with storage and fixes the mirror, resuming where it stopped."
      checked={store.mirror}
      setChecked={store.setMirror}
      disabled={store.isRunning}
    />

    <RepairCheckbox
      label="Audio Analysis"
      description="Missing waveform, transcription, and audio similarity data for videos with audio, marking undecodable audio so later runs skip it."
      checked={store.audio.enabled}
      setChecked={store.audio.setEnabled}
      disabled={store.isRunning}
    />

    <View {...checkboxColumnProps}>
      <View row align="center">
        <RepairCheckbox
          label="Generate Missing Audio Similarity Vectors"
          description="Vectorizes the audio of videos without current vectors for Find Similar Audio, once the audio model is exported."
          checked={store.audio.similarity}
          setChecked={store.audio.setSimilarity}
          disabled={store.isRunning || !store.audio.enabled}
        />

        <NumInput
          placeholder="Max"
          adornment="hms"
          value={store.audio.similarityMaxDuration}
          valueDisplay={store.audio.similarityMaxDurationDisplay}
          setValueDisplay={store.audio.setSimilarityMaxDurationDisplay}
          disabled={store.isRunning || !store.audio.enabled || !store.audio.similarity}
          minValue={1}
          width="6.5rem"
          dense
        />
      </View>

      <View row align="center">
        <RepairCheckbox
          label="Regenerate Missing Transcriptions"
          description="Transcribes videos with audio that do not have a transcription."
          checked={store.audio.transcriptions}
          setChecked={store.audio.setTranscriptions}
          disabled={store.isRunning || !store.audio.enabled}
        />

        <NumInput
          placeholder="Max"
          adornment="hms"
          value={store.audio.maxDuration}
          valueDisplay={store.audio.maxDurationDisplay}
          setValueDisplay={store.audio.setMaxDurationDisplay}
          disabled={store.isRunning || !store.audio.enabled || !store.audio.transcriptions}
          minValue={1}
          width="6.5rem"
          dense
        />
      </View>

      <RepairCheckbox
        label="Regenerate Missing Waveforms"
        description="Generates waveforms for videos with audio that do not have one."
        checked={store.audio.waveforms}
        setChecked={store.audio.setWaveforms}
        disabled={store.isRunning || !store.audio.enabled}
      />
    </View>

    <RepairCheckbox
      label="Collections"
      description="Collection cleanup, file ordering, and membership repairs."
      checked={store.collections.enabled}
      setChecked={store.collections.setEnabled}
      disabled={store.isRunning}
    />

    <View {...checkboxColumnProps}>
      <RepairCheckbox
        label="Delete Empty Collections"
        description="Deletes collections with no files."
        checked={store.collections.deleteEmpty}
        setChecked={store.collections.setDeleteEmpty}
        disabled={store.isRunning || !store.collections.enabled}
      />

      <RepairCheckbox
        label="Delete Exact Duplicates"
        description="Removes duplicate collections, keeping one of each and leaving files unchanged."
        checked={store.collections.deleteDuplicates}
        setChecked={store.collections.setDeleteDuplicates}
        disabled={store.isRunning || !store.collections.enabled}
      />

      <RepairCheckbox
        label="Delete Subset Collections"
        description="Deletes collections fully contained in a larger one, leaving files unchanged."
        checked={store.collections.deleteSubsets}
        setChecked={store.collections.setDeleteSubsets}
        disabled={store.isRunning || !store.collections.enabled}
      />

      <RepairCheckbox
        label="Repair File Indexes"
        description="Removes invalid or repeated file IDs and closes gaps in file order."
        checked={store.collections.fileIndexes}
        setChecked={store.collections.setFileIndexes}
        disabled={store.isRunning || !store.collections.enabled}
      />

      <RepairCheckbox
        label="Synchronize File Membership"
        description="Rebuilds each file's collection IDs and removes stale memberships."
        checked={store.collections.fileMembership}
        setChecked={store.collections.setFileMembership}
        disabled={store.isRunning || !store.collections.enabled}
      />
    </View>

    <RepairCheckbox
      label="Ext. / Codecs"
      description="File extension, video metadata, and checksum history repairs."
      checked={store.files.enabled}
      setChecked={store.files.setEnabled}
      disabled={store.isRunning}
    />

    <View {...checkboxColumnProps}>
      <RepairCheckbox
        label="Repair Extensions"
        description="Corrects extensions to each file's format, fixes animated files missing a duration, and regenerates their thumbnails."
        checked={store.files.extensions}
        setChecked={store.files.setExtensions}
        disabled={store.isRunning || !store.files.enabled}
      />

      <RepairCheckbox
        label="Inspect Video Codecs"
        description="Reads missing video metadata and marks unreadable videos as corrupted."
        checked={store.files.codecs}
        setChecked={store.files.setCodecs}
        disabled={store.isRunning || !store.files.enabled}
      />

      <RepairCheckbox
        label="Repair Original Video Info"
        description="Fills missing original bitrate, size, and codec fields from stored metadata."
        checked={store.files.originalInfo}
        setChecked={store.files.setOriginalInfo}
        disabled={store.isRunning || !store.files.enabled}
      />

      <RepairCheckbox
        label="Record Previous Checksums"
        description="Records transformed files' earlier checksums from transform history so imports treat those versions as duplicates."
        checked={store.files.previousHashes}
        setChecked={store.files.setPreviousHashes}
        disabled={store.isRunning || !store.files.enabled}
      />
    </View>

    <RepairCheckbox
      label="Face Recognition"
      description="Finds older saved faces in their images again so they match new ones, keeping tags and logging any not found."
      checked={store.faces}
      setChecked={store.setFaces}
      disabled={store.isRunning}
    />

    <RepairCheckbox
      label="Indexes"
      description="Index definition synchronization and rebuilding."
      checked={store.indexes.enabled}
      setChecked={store.indexes.setEnabled}
      disabled={store.isRunning}
    />

    <View {...checkboxColumnProps}>
      <RepairCheckbox
        label="Synchronize Definitions"
        description="Creates missing indexes and removes obsolete index definitions."
        checked={store.indexes.sync}
        setChecked={store.indexes.setSync}
        disabled={store.isRunning || !store.indexes.enabled}
      />

      <RepairCheckbox
        label="Rebuild Existing Indexes"
        description="Pauses imports and transforms, then rebuilds indexes one at a time, slowing searches while each rebuilds."
        checked={store.indexes.rebuild}
        setChecked={store.indexes.setRebuild}
        disabled={store.isRunning || !store.indexes.enabled}
      />
    </View>

    <RepairCheckbox
      label="Media Program Membership"
      description="Rebuilds each file's media programs and program tags from current seasons, removing stale ones."
      checked={store.mediaPrograms}
      setChecked={store.setMediaPrograms}
      disabled={store.isRunning}
    />

    <RepairCheckbox
      label="Similarity Search Index"
      description="Builds the duplicate and similar-audio indexes, or compacts stored vectors and adds newly vectorized files."
      checked={store.similarity.enabled}
      setChecked={store.similarity.setEnabled}
      disabled={store.isRunning}
    />

    <View {...checkboxColumnProps}>
      <RepairCheckbox
        label="Generate Missing Vectors"
        description="Generates similarity vectors for files without one and migrates legacy vectors before indexing."
        checked={store.similarity.vectors}
        setChecked={store.similarity.setVectors}
        disabled={store.isRunning || !store.similarity.enabled}
      />
    </View>

    <RepairCheckbox
      label="Tags"
      description="Tag label, relationship, and cached metadata repairs."
      checked={store.tags.enabled}
      setChecked={store.tags.setEnabled}
      disabled={store.isRunning}
    />

    <View {...checkboxColumnProps}>
      <RepairCheckbox
        label="Decode Labels"
        description="Replaces encoded HTML entities in tag labels with readable text."
        checked={store.tags.decodeLabels}
        setChecked={store.tags.setDecodeLabels}
        disabled={store.isRunning || !store.tags.enabled}
      />

      <RepairCheckbox
        label="Merge Duplicate Labels and Aliases"
        description="Merges tags with overlapping labels or aliases, ignoring case, then refreshes hierarchy and metadata."
        checked={store.tags.mergeDuplicates}
        setChecked={store.tags.setMergeDuplicates}
        disabled={store.isRunning || !store.tags.enabled}
      />

      <RepairCheckbox
        label="Clean Labels and Aliases"
        description="Replaces underscores with spaces, applies title casing to labels and aliases, then merges overlapping tags."
        checked={store.tags.cleanNames}
        setChecked={store.tags.setCleanNames}
        disabled={store.isRunning || !store.tags.enabled}
      />

      <RepairCheckbox
        label="Repair Hierarchy"
        description="Repairs parent/child relationships and cached ancestors, and trims spaces around labels and aliases."
        checked={store.tags.hierarchy}
        setChecked={store.tags.setHierarchy}
        disabled={store.isRunning || !store.tags.enabled}
      />

      <RepairCheckbox
        label="Regenerate Metadata"
        description="Recalculates tag counts, sizes, and thumbnails."
        checked={store.tags.metadata}
        setChecked={store.tags.setMetadata}
        disabled={store.isRunning || !store.tags.enabled}
      />

      <RepairCheckbox
        label="Remap Colors to Palette"
        description="Replaces tag colors that are not in the palette with the closest palette color."
        checked={store.tags.remapColors}
        setChecked={store.tags.setRemapColors}
        disabled={store.isRunning || !store.tags.enabled}
      />
    </View>

    <RepairCheckbox
      label="Thumbnails"
      description="Thumbnail files, paths, and NTFS metadata, including affected tag thumbnails."
      checked={store.thumbnails.enabled}
      setChecked={store.thumbnails.setEnabled}
      disabled={store.isRunning}
    />

    <View {...checkboxColumnProps}>
      <RepairCheckbox
        label="Repair Paths"
        description="Corrects malformed thumbnail paths."
        checked={store.thumbnails.paths}
        setChecked={store.thumbnails.setPaths}
        disabled={store.isRunning || !store.thumbnails.enabled}
      />

      <RepairCheckbox
        label="Regenerate Missing Thumbnails"
        description="Generates thumbnails for files without thumbnail data."
        checked={store.thumbnails.missing}
        setChecked={store.thumbnails.setMissing}
        disabled={store.isRunning || !store.thumbnails.enabled}
      />

      <RepairCheckbox
        label="Store NTFS Ordering Metadata"
        description="Repairs missing thumbnails and stores their NTFS volume and file IDs."
        checked={store.thumbnails.ntfsMetadata}
        setChecked={store.thumbnails.setNtfsMetadata}
        disabled={store.isRunning || !store.thumbnails.enabled}
      />
    </View>
  </Card>
));
