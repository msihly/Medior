import { useState } from "react";
import {
  Button,
  Checkbox,
  Comp,
  Dropdown,
  DropdownOption,
  Input,
  Modal,
  RepairOptions,
  Settings,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { derefMobx, toast } from "medior/utils/client";
import { DashboardOperation, DashboardSearchType, DashboardTool } from "medior/utils/common";
import type { ReencodeCandidateType } from "medior/utils/server/config";
import { SEARCH_TYPE_OPTIONS, useSavedSearchOptions } from "./card-editor-modal";

const KIND_OPTIONS: DropdownOption<"operation" | "search">[] = [
  { label: "Operation", value: "operation" },
  { label: "Saved Search", value: "search" },
];

export const OPERATION_LABELS: Record<DashboardOperation, string> = {
  balance: "Balance Now",
  duplicates: "Find Duplicates Scan",
  importer: "Run Importer",
  reencode: "Auto-Queue Re-encodes",
  repair: "Repair Database",
  sync: "Sync Now",
};

const REENCODE_TYPES = [
  { label: "GIFs", value: "gif" },
  { label: "Images", value: "image" },
  { label: "Videos", value: "video" },
] as const;

const TOOL_OPTIONS: Partial<Record<DashboardSearchType, DropdownOption<DashboardTool>[]>> = {
  File: [
    { label: "Carousel", value: "carousel" },
    { label: "Files", value: "files" },
  ],
  FileCollection: [
    { label: "Collection Manager", value: "collectionManager" },
    { label: "Collection Triager", value: "triager" },
  ],
  MediaProgram: [{ label: "Media Programs", value: "mediaPrograms" }],
  Tag: [{ label: "Tag Manager", value: "tagManager" }],
};

export const TASK_SEARCH_TYPES = Object.keys(TOOL_OPTIONS) as DashboardSearchType[];

export const TaskEditorModal = Comp(() => {
  const stores = useStores();
  const store = stores.dashboard;

  const [isSaving, setIsSaving] = useState(false);

  const savedSearches = useSavedSearchOptions();

  const draft = store.taskDraft;
  const searchType = draft.source?.searchType ?? "File";
  const searchTypeOptions = SEARCH_TYPE_OPTIONS.filter(({ value }) =>
    TASK_SEARCH_TYPES.includes(value),
  );
  const savedSearchOptions = savedSearches
    .filter((savedSearch) => savedSearch.searchType === searchType)
    .map(({ id, label }) => ({ label, value: id }));

  const getPickTitle = (previousPickTitle: string, pickTitle: string) =>
    !draft.title || draft.title === previousPickTitle ? pickTitle : draft.title;

  const handleClose = () => store.closeTaskDraft();

  const handleOperationChange = (operation: DashboardOperation) =>
    store.updateTaskDraft({
      operation,
      title: getPickTitle(OPERATION_LABELS[draft.operation], OPERATION_LABELS[operation]),
    });

  const handleSave = async () => {
    setIsSaving(true);

    const res = await store.saveTaskDraft();
    if (!res.success) toast.error(res.error);

    setIsSaving(false);
  };

  const handleSavedSearchChange = (savedSearchId: string) => {
    const getLabel = (id: string) =>
      savedSearches.find((savedSearch) => savedSearch.id === id)?.label;

    store.updateTaskDraft({
      source: { savedSearchId, searchType },
      title: getPickTitle(getLabel(draft.source?.savedSearchId), getLabel(savedSearchId) ?? ""),
    });
  };

  const handleSearchTypeChange = (nextType: DashboardSearchType) =>
    store.updateTaskDraft({
      source: { savedSearchId: "", searchType: nextType },
      tool: TOOL_OPTIONS[nextType][0].value,
    });

  const toggleReencodeType = (type: ReencodeCandidateType, isChecked: boolean) => {
    const types: ReencodeCandidateType[] = derefMobx(draft.reencodeTypes ?? []);

    store.updateTaskDraft({
      reencodeTypes: isChecked ? [...types, type] : types.filter((other) => other !== type),
    });
  };

  return (
    <Modal.Container
      isLoading={isSaving}
      onClose={handleClose}
      height={draft.operation === "repair" ? "90%" : "auto"}
      width={draft.operation === "repair" ? "70rem" : "44rem"}
    >
      <Modal.Header>
        <Text preset="title">{"Add Task"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section flex="none" maxWidth="none">
          <Settings.Field label="Kind" wide>
            <Dropdown
              options={KIND_OPTIONS}
              value={draft.kind}
              setValue={(kind) => store.updateTaskDraft({ kind })}
            />
          </Settings.Field>

          <Settings.Field label="Title" wide>
            <Input value={draft.title} setValue={(title) => store.updateTaskDraft({ title })} />
          </Settings.Field>

          {draft.kind === "search" ? (
            <>
              <Settings.Field label="Search" wide>
                <View row flex={1} minWidth={0} spacing="0.5rem">
                  <Dropdown
                    options={searchTypeOptions}
                    value={searchType}
                    setValue={handleSearchTypeChange}
                    width="12rem"
                  />

                  <Dropdown
                    options={savedSearchOptions}
                    value={draft.source?.savedSearchId ?? ""}
                    setValue={handleSavedSearchChange}
                    placeholder="Saved Search"
                  />
                </View>
              </Settings.Field>

              <Settings.Field
                label="Start Opens"
                description="Progress counts down the saved search's results, and the task is done once none are left."
                wide
              >
                <Dropdown
                  options={TOOL_OPTIONS[searchType]}
                  value={draft.tool ?? TOOL_OPTIONS[searchType][0].value}
                  setValue={(tool) => store.updateTaskDraft({ tool })}
                />
              </Settings.Field>
            </>
          ) : (
            <>
              <Settings.Field
                label="Operation"
                description="Runs on its own when it reaches the front of the queue while the queue runs."
                wide
              >
                <Dropdown
                  options={Object.entries(OPERATION_LABELS).map(([value, label]) => ({
                    label,
                    value: value as DashboardOperation,
                  }))}
                  value={draft.operation ?? ""}
                  setValue={handleOperationChange}
                  placeholder="Operation"
                />
              </Settings.Field>

              {draft.operation === "reencode" && (
                <Settings.Field label="File Types" wide>
                  <View row spacing="0.5rem">
                    {REENCODE_TYPES.map(({ label, value }) => (
                      <Checkbox
                        key={value}
                        label={label}
                        checked={(draft.reencodeTypes ?? []).includes(value)}
                        setChecked={(isChecked) => toggleReencodeType(value, isChecked)}
                        flex="none"
                        width="auto"
                      />
                    ))}
                  </View>
                </Settings.Field>
              )}
            </>
          )}
        </Settings.Section>

        {draft.kind === "operation" && draft.operation === "repair" && store.repairDraft && (
          <View column flex={1} minHeight="30rem">
            <RepairOptions store={store.repairDraft} />
          </View>
        )}
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} />

        <Button text="Add" icon="Add" onClick={handleSave} disabled={!draft.title.trim()} />
      </Modal.Footer>
    </Modal.Container>
  );
});
