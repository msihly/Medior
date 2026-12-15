import autoBind from "auto-bind";
import { computed } from "mobx";
import { ExtendedModel, model, prop } from "mobx-keystone";
import { TagSchema } from "medior/_generated/server";
import { _MediaProgram } from "medior/store/_generated";
import {
  countMissingEpisodes,
  getMediaProgramEpisodeIds,
  getMediaProgramMissingEpisodes,
} from "medior/utils/common";

@model("medior/MediaProgram")
export class MediaProgram extends ExtendedModel(_MediaProgram, {
  genres: prop<TagSchema[]>(() => []).withSetter(),
  tags: prop<TagSchema[]>(() => []).withSetter(),
}) {
  onInit() {
    autoBind(this);
  }

  @computed
  get episodeCounts() {
    const missing = countMissingEpisodes(
      getMediaProgramMissingEpisodes(this.meta, this.seasons),
      this.missingMarks,
    );

    return {
      total: this.fileCount + missing.total,
      watched: this.watchedIdSet.size + missing.watched,
    };
  }

  @computed
  get episodeIds() {
    return getMediaProgramEpisodeIds(this.seasons);
  }

  @computed
  get watchedIdSet() {
    return new Set(this.isRewatching ? this.rewatchedFileIds : this.watchedFileIds);
  }
}
