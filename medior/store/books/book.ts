import autoBind from "auto-bind";
import { ExtendedModel, model } from "mobx-keystone";
import { _Book } from "medior/store/_generated";

@model("medior/Book")
export class Book extends ExtendedModel(_Book, {}) {
  onInit() {
    autoBind(this);
  }

  get authorNames() {
    return this.authors.map((author) => author.name).join("; ");
  }

  get lastFileId() {
    return this.positions.at(-1)?.fileId ?? null;
  }

  getPosition(fileId: string) {
    return this.positions.find((position) => position.fileId === fileId) ?? null;
  }

  getResumeFileId(parts: { id: string }[]) {
    const lastFileId = this.lastFileId;
    const index = parts.findIndex(({ id }) => id === lastFileId);

    return index >= 0 && this.getPosition(lastFileId).percent === 100
      ? parts[(index + 1) % parts.length].id
      : lastFileId;
  }
}
