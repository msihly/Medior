import { getActions } from "medior/generator/actions/generators";
import { makeStoreDefaultValue } from "medior/generator/utils";
import { Fmt } from "medior/utils/common";

export class ModelStore {
  private name: ModelSearchStore["name"];
  private props: ModelSearchStore["props"] = [];
  private tagFields: ModelSearchStore["tagFields"] = [];
  private transformResultsFn: string = null;
  private withCarouselIds: boolean = false;
  private withChangeTracking: boolean = false;
  private withTags: boolean = false;

  constructor(
    name: ModelSearchStore["name"],
    options: {
      defaultPageSize: string;
      defaultSort: string;
      tagFields?: ModelSearchStore["tagFields"];
      transformResultsFn?: string;
      withCarouselIds?: boolean;
      withChangeTracking?: boolean;
      withTags?: boolean;
    },
  ) {
    this.name = name;
    this.tagFields = options.tagFields ?? [];
    this.transformResultsFn = options.transformResultsFn;
    this.withCarouselIds = options.withCarouselIds;
    this.withChangeTracking = options.withChangeTracking;
    this.withTags = options.withTags;

    if (this.withCarouselIds)
      this.addProp("carouselFileIds", "string[]", "() => []", { notFilterProp: true });

    this.addProp("forcePages", "boolean", "false", { notFilterProp: true });
    this.addProp("hasChanges", "boolean", "false", { notFilterProp: true });
    this.addProp("ids", "string[]", "() => []", {
      objPath: ["_id", "$in"],
      objValue: "objectIds(args.ids)",
    });
    this.addProp("isLoading", "boolean", "false", { notFilterProp: true });
    this.addProp("isPageCountLoading", "boolean", "false", { notFilterProp: true });
    this.addProp("isSelecting", "boolean", "false", { notFilterProp: true });
    this.addProp("loadId", "number", "0", { notFilterProp: true });
    this.addProp("page", "number", "1", { notFilterProp: true });
    this.addProp("pageCount", "number", "1", { notFilterProp: true });
    this.addProp("pageSize", "number", options.defaultPageSize, { notFilterProp: true });
    this.addProp("results", `Stores.${this.name}[]`, "() => []", { notFilterProp: true });
    this.addProp("selectedIds", "string[]", "() => []", { notFilterProp: true });
    this.addProp("selectionId", "number", "0", { notFilterProp: true });
    this.addProp("sortValue", "SortMenuProps['value']", options.defaultSort);
  }

  public addProp(...args: Parameters<typeof this.makeProp>) {
    this.props.push(this.makeProp(...args));

    if (
      args[3]?.filterGroup &&
      !this.props.some((prop) => prop.name === `${args[3].filterGroup}Mode`)
    )
      this.addProp(`${args[3].filterGroup}Mode`, '"optional" | "required"', '"required"', {
        notTrackedFilter: true,
      });
  }

  public addDateRangeProp(name: string, { isDateOnly = false }: { isDateOnly?: boolean } = {}) {
    this.addProp(`${name}End`, "string", '""', {
      filterGroup: name,
      objPath: [name, "$lte"],
      objValue: isDateOnly
        ? `args.${name}End`
        : `dayjs(args.${name}End).endOf("day").toISOString()`,
    });
    this.addProp(`${name}LastDays`, "number", "null", {
      condition: `args.${name}LastDays > 0`,
      filterGroup: name,
      objPath: [name, "$gte"],
      objValue: `dayjs().subtract(args.${name}LastDays, "day")${isDateOnly ? '.format("YYYY-MM-DD")' : ".toISOString()"}`,
    });
    this.addProp(`${name}Start`, "string", '""', {
      condition: `!!args.${name}Start && !(args.${name}LastDays > 0)`,
      filterGroup: name,
      objPath: [name, "$gte"],
      objValue: isDateOnly
        ? `args.${name}Start`
        : `dayjs(args.${name}Start).startOf("day").toISOString()`,
    });
  }

  public addNumRangeProp(name: string, expression?: string) {
    const capName = Fmt.capitalize(name);

    this.addProp(`max${capName}`, "number", "null", {
      filterGroup: name,
      objPath: [expression ? "$expr" : name, "$lte"],
      objValue: expression ? `[${expression}, args.max${capName}]` : `args.max${capName}`,
    });
    this.addProp(`min${capName}`, "number", "null", {
      filterGroup: name,
      objPath: [expression ? "$expr" : name, "$gte"],
      objValue: expression ? `[${expression}, args.min${capName}]` : `args.min${capName}`,
    });
  }

  public addLogOpProp(
    name: string,
    options: { objPath?: ModelSearchProp["objPath"]; objValue?: ModelSearchProp["objValue"] } = {},
  ) {
    this.addProp(
      name,
      "{ logOp: LogicalOp | '', value: number }",
      "() => ({ logOp: '', value: 0 })",
      {
        condition: `args.${name}?.logOp && args.${name}?.value != null`,
        filterGroup: name,
        objPath: [name, `~logicOpsToMongo(args.${name}.logOp)`],
        objValue: `args.${name}.value`,
        setter: `${this.makeSetterProp(
          `${name}Op`,
          ["val: LogicalOp | ''"],
          `this.${name}.logOp = val;\n\nif(val === '') this.${name}.value = 0;`,
        )}\n
            ${this.makeSetterProp(`${name}Value`, ["val: number"], `this.${name}.value = val;`)}`,
        ...options,
      },
    );
  }

  public addTagCategoryFiltersProp(objValue: string) {
    this.addProp("categoryFilters", "Stores.TagCategoryFilterRow[]", "() => []", {
      customActionProps: [
        {
          condition: "args.tagCategoryFilters?.length",
          name: "tagCategoryFilters",
          objPath: ["$and"],
          objValue,
          type: "TagCategoryFilter[]",
        },
      ],
      filterTransform: "tagCategoryFilters: Stores.toTagCategoryFilters(this.categoryFilters)",
      noInterface: true,
    });
  }

  public addTagOptsProp(
    idName: string,
    ancestorsName: string,
    {
      label = "Tag",
      name = "tags",
      withRequired = true,
    }: { label?: string; name?: string; withRequired?: boolean } = {},
  ) {
    let transformArgs = "";
    if (!withRequired) transformArgs = `, false, "${label}", true`;
    else if (label !== "Tag") transformArgs = `, false, "${label}"`;

    this.addProp(name, "Stores.TagOption[]", "() => []", {
      customActionProps: [
        {
          condition: `args.excludedDesc${label}Ids?.length`,
          name: `excludedDesc${label}Ids`,
          objPath: [ancestorsName, "$nin"],
          objValue: `objectIds(args.excludedDesc${label}Ids)`,
          type: "string[]",
        },
        {
          condition: `args.excluded${label}Ids?.length`,
          name: `excluded${label}Ids`,
          objPath: [idName, "$nin"],
          objValue: `objectIds(args.excluded${label}Ids)`,
          type: "string[]",
        },
        {
          condition: `args.optional${label}Ids?.length`,
          name: `optional${label}Ids`,
          objPath: [idName, "$in"],
          objValue: `objectIds(args.optional${label}Ids)`,
          type: "string[]",
        },
        {
          condition: `args.requiredDesc${label}Ids?.length`,
          name: `requiredDesc${label}Ids`,
          objPath: [ancestorsName, "$all"],
          objValue: `objectIds(args.requiredDesc${label}Ids)`,
          type: "string[]",
        },
        ...(withRequired
          ? [
              {
                condition: `args.required${label}Ids?.length`,
                name: `required${label}Ids`,
                objPath: [idName, "$all"],
                objValue: `objectIds(args.required${label}Ids)`,
                type: "string[]",
              },
            ]
          : []),
      ],
      filterTransform: `...getRootStore<Stores.RootStore>(this)?.tag?.tagSearchOptsToIds(this.${name}${transformArgs})`,
      noInterface: true,
    });
  }

  public getModel() {
    return {
      name: this.name,
      props: this.props,
      tagFields: this.tagFields,
      transformResultsFn: this.transformResultsFn,
      withCarouselIds: this.withCarouselIds,
      withChangeTracking: this.withChangeTracking,
      withTags: this.withTags,
    };
  }

  public makeProp(
    name: string,
    type: string,
    defaultValue: string,
    props: Omit<ModelSearchProp, "defaultValue" | "name" | "type"> = {},
  ) {
    return { ...props, defaultValue, name, type };
  }

  public makeSetterProp(name: string, args: string[], body: string) {
    return `@modelAction\nset${Fmt.capitalize(name)}(${args.join(", ")}) {\n${body}\n}`;
  }
}

const createSchemaItem = (storeName: string, props: ModelDefProperty[]) => {
  const makeProps = () =>
    [...props]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        (prop) =>
          `${prop.name}: prop<${prop.storeType || prop.type}>(${makeStoreDefaultValue(prop)})`,
      )
      .join(",\n");

  const makeUpdateAction = () =>
    `@modelAction
    update(updates: Partial<ModelCreationData<this>>) {
      applySnapshot(this, { ...getSnapshot(this), ...updates });
    }`;

  return `@model("medior/_${storeName}")
    export class _${storeName} extends Model({ ${makeProps()} }) {
      ${makeUpdateAction()}
    }`;
};

const createSchemaStore = async (modelDef: ModelDef) => {
  const schemaStoreMap = await makeSchemaStoreMap(modelDef.name);
  const storeName = `_${modelDef.name}Store`;

  const makeAsyncAction = (type: string, args: { fnName: string; typeName: string }) =>
    `@modelFlow\n${type}${modelDef.name} = asyncAction(async (args: Types.${args.typeName}) => {
      this.setIsLoading(true);

      try {
        const res = await rpc.${args.fnName}({ args });
        if (!res.success) throw new Error(res.error);
        return res.data;
      } finally {
        this.setIsLoading(false);
      }
    });`;

  return `@model("medior/${storeName}")
    export class ${storeName} extends Model({ isLoading: prop<boolean>(false).withSetter() }) {
      ${makeAsyncAction("create", schemaStoreMap.create)}\n
      ${makeAsyncAction("delete", schemaStoreMap.delete)}\n
      ${makeAsyncAction("update", schemaStoreMap.update)}\n
    }`;
};

export const createSearchStore = (def: ModelSearchStore) => {
  const storeName = `_${def.name}Search`;

  const savedSearchProps: ModelSearchProp[] = [
    {
      defaultValue: `false`,
      name: "isDeleteModalOpen",
      setter: null,
      type: "boolean",
    },
    {
      defaultValue: `false`,
      name: "isSaveModalOpen",
      setter: null,
      type: "boolean",
    },
    {
      defaultValue: `() => []`,
      name: "savedSearches",
      setter: null,
      type: "Stores.SavedSearch[]",
    },
    {
      defaultValue: `""`,
      name: "selectedSavedSearchId",
      setter: null,
      type: "string",
    },
  ];

  const props = [
    ...def.props,
    {
      defaultValue: `null`,
      name: "cachedFilterProps",
      noInterface: true,
      notFilterProp: true,
      notTrackedFilter: true,
      type: "object | null",
    },
    {
      defaultValue: `null`,
      name: "pendingFilterProps",
      noInterface: true,
      notFilterProp: true,
      notTrackedFilter: true,
      type: "object | null",
    },
  ].sort((a, b) => a.name.localeCompare(b.name));

  const makeProps = () =>
    [...props, ...savedSearchProps]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        (prop) =>
          `${prop.name}: prop<${prop.type}>(${prop.defaultValue})${!prop.setter ? ".withSetter()" : ""}`,
      )
      .join(",\n");

  const makeCustomSetters = () =>
    props
      .filter((prop) => prop.setter)
      .map((prop) => prop.setter)
      .join("\n\n");

  const makeAddResultAction = () =>
    `@modelAction\n_addResult(result: ModelCreationData<Stores.${def.name}>) { this.results.push(new Stores.${def.name}(result)); }`;

  const makeDeleteResultsAction = () =>
    `@modelAction\n_deleteResults(ids: string[]) { const removedIds = new Set(ids);\n\nthis.results = this.results.filter((d) => !removedIds.has(d.id)); }`;

  const makeResetAction = () =>
    `@modelAction\nreset() { ${props.map((prop) => (["loadId", "selectionId"].includes(prop.name) ? `this.${prop.name} += 1;` : `this.${prop.name} = ${prop.defaultValue.replace("() => ", "")};`)).join("\n")} }`;

  const makeCancelLoadAction = () =>
    `@modelAction
    cancelLoad() {
      this.loadId += 1;
      this.isLoading = false;
      this.isPageCountLoading = false;
      this.pendingFilterProps = null;
      this.selectionId += 1;
      this.isSelecting = false;
    }`;

  const makeCancelSelectionAction = () =>
    `@modelAction
    cancelSelection() {
      this.selectionId += 1;
      this.isSelecting = false;
    }`;

  const makeApplySearchPropsAction = () =>
    `@modelAction
    applySearchProps(searchProps: Record<string, any>) {
      this.reset();

      Object.entries(searchProps).forEach(([key, value]) => {
        if (key in this) this[key] = value;
      });

      this.cachedFilterProps = null;
      this.hasChanges = true;
      this.page = 1;
      (this as any).afterApplySearchProps?.(searchProps);
    }`;

  const makeToggleSelectedAction = () =>
    `@modelAction
    toggleSelected(selected: { id: string; isSelected?: boolean }[], withToast = false) {
      if (!selected?.length) return;

      const previous = this.selectedIdSet;
      const next = applySelectionChanges(this.selectedIds, selected);

      this.selectedIds = next;

      if (withToast) {
        const nextSet = new Set(next);
        const addedCount = next.filter((id) => !previous.has(id)).length;
        const removedCount = [...previous].filter((id) => !nextSet.has(id)).length;

        if (addedCount && removedCount) toast.success(\`Selected \${getCountLabel(addedCount, "item")} and deselected \${getCountLabel(removedCount, "item")}\`);
        else if (addedCount) toast.success(\`Selected \${getCountLabel(addedCount, "item")}\`);
        else if (removedCount) toast.success(\`Deselected \${getCountLabel(removedCount, "item")}\`);
      }
    }`;

  const makeApplySavedSearchAction = () =>
    `@modelFlow
    applySavedSearch = asyncAction(async (id: string) => {
      if (!this.savedSearches.some((s) => s.id === id)) {
        const loadRes = await this.loadSavedSearches();
        if (!loadRes.success) throw new Error(loadRes.error);
      }

      const savedSearch = this.savedSearches.find((s) => s.id === id);
      if (!savedSearch) return;

      this.applySearchProps(derefMobx(savedSearch.filterProps));
      this.setSelectedSavedSearchId(id);

      const filterRes = await this.loadFiltered({ noCache: true, page: 1 });
      if (!filterRes.success) throw new Error(filterRes.error);
    });`;

  const makeDeleteSavedSearchAction = () =>
    `@modelFlow
    deleteSavedSearch = asyncAction(async (id: string = this.selectedSavedSearchId) => {
      if (!id) return;

      const res = await rpc.deleteSavedSearch({ args: { ids: [id] } });
      if (!res.success) throw new Error(res.error);

      const loadRes = await this.loadSavedSearches();
      if (!loadRes.success) throw new Error(loadRes.error);

      if (this.selectedSavedSearchId === id) this.setSelectedSavedSearchId("");

      this.setIsDeleteModalOpen(false);
      toast.warn("Saved search deleted");
    });`;

  const makeGetShiftSelectedAction = () =>
    `@modelFlow
    getShiftSelected = asyncAction(
      async ({ id, selectedIds }: { id: string; selectedIds: string[] }) => {
        const range = getSelectionRange({
          clickedId: id,
          orderedIds: this.results.map((r) => r.id),
          selectedIds,
        });

        if (range) return range;

        const selectionId = this.selectionId + 1;

        this.setSelectionId(selectionId);
        this.setIsSelecting(true);

        try {
          const res = await rpc.getShiftSelected${def.name}({
            ...(this.cachedFilterProps ?? this.getFilterProps()),
            clickedId: id,
            selectedIds,
          });

          if (selectionId !== this.selectionId) return null;

          if (!res.success) throw new Error(res.error);

          return res.data;
        } catch (error) {
          if (selectionId === this.selectionId) throw error;

          return null;
        } finally {
          if (selectionId === this.selectionId) this.setIsSelecting(false);
        }
      }
    );`;

  const makeHandleSelectAction = () =>
    `@modelFlow
    handleSelect = asyncAction(async ({ hasCtrl, hasShift, id }: { hasCtrl: boolean; hasShift: boolean; id: string }) => {
      if (hasShift) {
        const res = await this.getShiftSelected({ id, selectedIds: this.selectedIds });
        if (!res?.success) throw new Error(res.error);

        if (res.data) {
          this.toggleSelected([
            ...res.data.idsToDeselect.map((i) => ({ id: i, isSelected: false })),
            ...res.data.idsToSelect.map((i) => ({ id: i, isSelected: true })),
          ]);
        }
      } else if (hasCtrl) {
        this.toggleSelected([{ id, isSelected: !this.getIsSelected(id) }]);
      } else if (this.selectedIds.length === 1 && this.getIsSelected(id)) {
        this.setSelectedIds([]);
      } else {
        this.setSelectedIds([id]);
      }
    });`;

  const makeSelectAllInQueryAction = () =>
    `@modelFlow
    selectAllInQuery = asyncAction(async (${def.withCarouselIds ? "limit?: number" : ""}) => {
      const filterProps = this.cachedFilterProps ?? this.getFilterProps();
      const selectionId = this.selectionId + 1;

      this.setSelectionId(selectionId);
      this.setIsSelecting(true);

      try {
        ${
          def.withCarouselIds
            ? `const res = await rpc.listFileSearchIds({ ...filterProps, forcePages: this.forcePages, limit });`
            : `
        const countRes = await rpc.getFiltered${def.name}Count({
          ...filterProps,
          curMaxPage: this.pageCount,
          forcePages: this.forcePages,
          page: this.page,
          pageSize: this.pageSize,
          withFull: true,
        });

        if (selectionId !== this.selectionId) return null;

        if (!countRes.success) throw new Error(countRes.error);

        if (countRes.data.count === 0) return 0;

        const res = await rpc.listFiltered${def.name}({
          ...filterProps,
          forcePages: this.forcePages,
          page: 1,
          pageSize: countRes.data.count,
          select: { _id: 1 },
        });
        `
        }

        if (selectionId !== this.selectionId) return null;

        if (!res.success) throw new Error(res.error);

        ${
          def.withCarouselIds
            ? `this.setSelectedIds([...new Set([...this.selectedIds, ...res.data])]);`
            : `this.toggleSelected(res.data.map(({ id }) => ({ id, isSelected: true })));`
        }

        return res.data.length;
      } catch (error) {
        if (selectionId === this.selectionId) throw error;

        return null;
      } finally {
        if (selectionId === this.selectionId) this.setIsSelecting(false);
      }
    });`;

  const makeLoadFilteredAction = () =>
    `@modelFlow
    loadFiltered = asyncAction(async ({ noCache, page, toLastPage, withFullCount, withPageCount = true }: {
      noCache?: boolean;
      page?: number;
      toLastPage?: boolean;
      withFullCount?: boolean;
      withPageCount?: boolean;
    } = {}) => {
      const loadId = this.loadId + 1;

      this.setLoadId(loadId);
      this.setIsLoading(true);
      this.setIsPageCountLoading(true);

      try {
        const pendingFilterProps = this.pendingFilterProps;
        const shouldCacheFilterProps = noCache || !(pendingFilterProps ?? this.cachedFilterProps);
        const filterProps = shouldCacheFilterProps
          ? this.getFilterProps()
          : (pendingFilterProps ?? this.cachedFilterProps);

        if (shouldCacheFilterProps) this.cancelSelection();

        if (noCache) this.setPendingFilterProps(derefMobx(filterProps));

        const exactCount = withFullCount || toLastPage;
        let nextPageCount = this.pageCount;

        if (exactCount) {
          const countRes = await rpc.getFiltered${def.name}Count({
            ...filterProps,
            curMaxPage: this.pageCount,
            forcePages: this.forcePages,
            page,
            pageSize: this.pageSize,
            withFull: true
          });

          if (loadId !== this.loadId) return;

          if (!countRes.success) throw new Error(countRes.error);

          nextPageCount = countRes.data.pageCount;
        }

        const newPage = toLastPage
          ? Math.max(nextPageCount, 1)
          : exactCount
            ? Math.min(page ?? this.page, Math.max(nextPageCount, 1))
            : page ?? this.page;

        const itemsRes = await rpc.listFiltered${def.name}({
          ...filterProps,
          forcePages: this.forcePages,
          page: newPage,
          pageSize: this.pageSize,
        });

        if (loadId !== this.loadId) return;

        if (!itemsRes.success) throw new Error(itemsRes.error);

        let items = ${def.withCarouselIds ? `itemsRes.data.items as ModelCreationData<Stores.${def.name}>[]` : "itemsRes.data"};

        ${
          !def.withTags
            ? ""
            : `const tagIds = [...new Set(items.flatMap((item) => ${
                def.tagFields?.length
                  ? `[item.tagIds, ${def.tagFields.map((field) => `item.${field.idsName}`).join(", ")}].flat()`
                  : "item.tagIds"
              }))];

              if (tagIds.length) {
                const tagRes = await rpc.listTag({ filter: { id: tagIds } });

                if (loadId !== this.loadId) return;

                if (!tagRes.success) throw new Error(tagRes.error);

                const selectTags = makeTagSelector(tagRes.data);

                items = items.map((item) => ({ ...item, ${(def.tagFields ?? [])
                  .map((field) => `${field.name}: selectTags(item.${field.idsName}), `)
                  .join("")}tags: selectTags(item.tagIds) }));
              }`
        }

        this.setResults(items.map((result) => new Stores.${def.name}(result)));
        ${def.withCarouselIds ? "this.setCarouselFileIds(itemsRes.data.carouselFileIds);" : ""}

        if (shouldCacheFilterProps || pendingFilterProps)
          this.setCachedFilterProps(derefMobx(filterProps));

        this.setPendingFilterProps(null);

        if (exactCount) {
          this.setPageCount(nextPageCount);
          this.setIsPageCountLoading(false);
        }

        this.setPage(newPage);
        this.setIsLoading(false);

        if (noCache || pendingFilterProps) this.setHasChanges(false);

        if (!exactCount && !withPageCount) this.setIsPageCountLoading(false);
        else if (!exactCount) {
          (async () => {
            try {
              const countRes = await rpc.getFiltered${def.name}Count({
                ...filterProps,
                curMaxPage: this.pageCount,
                forcePages: this.forcePages,
                page: newPage,
                pageSize: this.pageSize,
                withFull: false
              });

              if (loadId !== this.loadId) return;

              this.setIsPageCountLoading(false);

              if (!countRes.success) console.error(countRes.error);
              else this.setPageCount(countRes.data.pageCount);
            } catch (error) {
              if (loadId !== this.loadId) return;

              this.setIsPageCountLoading(false);
              console.error(error);
            }
          })();
        }

        return items;
      } catch (error) {
        if (loadId !== this.loadId) return;

        this.setPendingFilterProps(null);

        this.setIsLoading(false);
        this.setIsPageCountLoading(false);

        throw error;
      }
    });`;

  const makeLoadSavedSearchesAction = () =>
    `@modelFlow
    loadSavedSearches = asyncAction(async () => {
      const res = await rpc.listSavedSearch({
        args: {
          filter: { searchType: "${def.name}" },
          page: 1,
          pageSize: 1000,
          sort: { label: "asc" },
          withCount: false,
        },
      });
      if (!res.success) throw new Error(res.error);

      this.setSavedSearches(res.data.items.map((result) => new Stores.SavedSearch(result)));

      return res.data.items;
    });`;

  const makeSaveSavedSearchAction = () =>
    `@modelFlow
    saveSavedSearch = asyncAction(async (label: string) => {
      const trimmedLabel = label.trim();
      if (!trimmedLabel) throw new Error("Saved search label is required");

      const existing = this.savedSearches.find((s) => s.label === trimmedLabel);
      const filterProps = this.getSearchProps();
      let res: Awaited<ReturnType<typeof rpc.createSavedSearch | typeof rpc.updateSavedSearch>>;

      if (existing)
        res = await rpc.updateSavedSearch({
          args: { id: existing.id, updates: { filterProps } },
        });
      else
        res = await rpc.createSavedSearch({
          args: {
            dateCreated: dayjs().toISOString(),
            filterProps,
            label: trimmedLabel,
            searchType: "${def.name}",
          },
        });

      if (!res.success) throw new Error(res.error);

      const loadRes = await this.loadSavedSearches();
      if (!loadRes.success) throw new Error(loadRes.error);

      this.setSelectedSavedSearchId(existing?.id ?? res.data.id);
      this.setIsSaveModalOpen(false);
      toast.success(existing ? "Saved search updated" : "Saved search created");

      return res.data;
    });`;

  const makeCachedFilterPropsGetter = () =>
    `getCachedFilterProps() {
      if (!this.cachedFilterProps) this.setCachedFilterProps(derefMobx(this.getFilterProps()));

      return this.cachedFilterProps;
    }`;

  const makeFilterPropsGetter = () =>
    `getFilterProps() {
      return {
        ${props
          .filter((prop) => !prop.notFilterProp)
          .map((prop) => prop.filterTransform ?? `${prop.name}: this.${prop.name}`)
          .join(",\n")}
      };
    }`;

  const makeSearchPropsGetter = () =>
    `getSearchProps() {
      return derefMobx({
        ${props
          .filter((prop) => !prop.notFilterProp)
          .map((prop) => `${prop.name}: this.${prop.name}`)
          .join(",\n")}
      });
    }`;

  const makeIsSelectedGetter = () =>
    `getIsSelected(id: string) { return this.selectedIdSet.has(id); }`;

  const makeResultGetter = () => `getResult(id: string) { return this.resultsById.get(id); }`;

  return `@model("medior/${storeName}")
    export class ${storeName} extends Model({ ${makeProps()} }) {
      onInit() {
        autoBind(this);
        ${
          def.withChangeTracking
            ? `
        reaction(
          () => this.getFilterProps(),
          () => this.setHasChanges(true),
        );`
            : ""
        }
      }

      ${makeAddResultAction()}\n
      ${makeApplySearchPropsAction()}\n
      ${makeCancelLoadAction()}\n
      ${makeCancelSelectionAction()}\n
      ${makeCustomSetters()}\n
      ${makeDeleteResultsAction()}\n
      ${makeResetAction()}\n
      ${makeToggleSelectedAction()}\n
      ${makeApplySavedSearchAction()}\n
      ${makeDeleteSavedSearchAction()}\n
      ${makeGetShiftSelectedAction()}\n
      ${makeHandleSelectAction()}\n
      ${makeSelectAllInQueryAction()}\n
      ${makeLoadFilteredAction()}\n
      ${makeLoadSavedSearchesAction()}\n
      ${makeSaveSavedSearchAction()}\n
      @computed({ keepAlive: true })
      get resultsById() { return new Map(this.results.map((result) => [result.id, result])); }

      @computed({ keepAlive: true })
      get selectedIdSet() { return new Set(this.selectedIds); }

      ${makeCachedFilterPropsGetter()}\n
      ${makeFilterPropsGetter()}\n
      ${makeIsSelectedGetter()}\n
      ${makeResultGetter()}\n
      ${makeSearchPropsGetter()}\n
    }`;
};

const makeFnAndTypeNames = (modelActions: string[], rawName: string) => {
  const prefix = `${modelActions.includes(rawName) ? "" : "_"}`;

  return { fnName: `${prefix}${rawName}`, typeName: `${prefix}${Fmt.capitalize(rawName)}Input` };
};

const makeSchemaStoreMap = async (upperName: string) => {
  const actions = await getActions();

  return {
    create: makeFnAndTypeNames(actions.model, `create${upperName}`),
    delete: makeFnAndTypeNames(actions.model, `delete${upperName}`),
    update: makeFnAndTypeNames(actions.model, `update${upperName}`),
  };
};

export const makeSortDef = (modelDef: ModelDef) => {
  return `"${modelDef.name}": [${modelDef.properties
    .filter((prop) => prop.sort)
    .sort((a, b) => a.sort.label.localeCompare(b.sort.label))
    .map(
      (prop) =>
        `{ attribute: "${prop.name}",
           icon: "${prop.sort.icon}",${prop.sort.iconProps ? ` iconProps: ${JSON.stringify(prop.sort.iconProps)},` : ""}
           label: "${prop.sort.label}" }`,
    )
    .join(", ")}]`;
};

export const makeStoreDef = async (modelDef: ModelDef) => {
  const includedProps = modelDef.properties.filter((prop) => !prop.excludeFromStore);
  const schemaToStoreProps = modelDef.properties.filter((prop) => prop.schemaToStoreName);

  const makeSchemaStores = () =>
    schemaToStoreProps
      .map((prop) =>
        createSchemaItem(prop.schemaToStoreName, prop.schemaType as ModelDefProperty[]),
      )
      .join("\n");

  return `${createSchemaItem(modelDef.name, includedProps)}\n
    ${makeSchemaStores()}\n
    ${modelDef.withActions !== false ? await createSchemaStore(modelDef) : ""}`;
};
