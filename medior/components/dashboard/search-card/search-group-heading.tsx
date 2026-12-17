import { Chip, Comp, DASHBOARD_HOVER_ONLY_CLASS, IconButton, Text, View } from "medior/components";
import { DashboardSource, Fmt } from "medior/utils/common";

interface SearchGroupHeadingProps {
  count: number | null;
  label: string;
  onOpen: (source: DashboardSource) => void;
  source: DashboardSource;
}

export const SearchGroupHeading = Comp(
  ({ count, label, onOpen, source }: SearchGroupHeadingProps) => {
    const handleOpen = () => onOpen(source);

    return (
      <View row align="center" spacing="0.5rem" padding={{ all: "0 0.3rem" }}>
        <Text flex={1} minWidth={0} fontWeight={600}>
          {label || "Saved Search"}
        </Text>

        {count !== null && <Chip label={Fmt.commas(count)} />}

        <IconButton
          name="OpenInNew"
          tooltip="Open in Its View"
          onClick={handleOpen}
          className={DASHBOARD_HOVER_ONLY_CLASS}
        />
      </View>
    );
  },
);
