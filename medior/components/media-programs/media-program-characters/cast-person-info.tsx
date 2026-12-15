import { Comp, Text, View } from "medior/components";
import { MediaProgramCastPerson } from "medior/utils/common";
import { CastPhoto } from "./cast-photo";

interface CastPersonInfoProps {
  isEnd?: boolean;
  onClick?: () => void;
  person: MediaProgramCastPerson;
  subtitle: string | null;
}

export const CastPersonInfo = Comp(
  ({ isEnd = false, onClick, person, subtitle }: CastPersonInfoProps) => (
    <View
      row
      flex={isEnd ? "none" : 1}
      align="center"
      justify={isEnd ? "flex-end" : "flex-start"}
      minWidth={0}
      spacing="0.5rem"
      onClick={onClick}
      cursor={onClick ? "pointer" : undefined}
    >
      {!isEnd && <CastPhoto path={person.imagePath} />}

      <View column minWidth={0} align={isEnd ? "flex-end" : "flex-start"}>
        <Text fontSize="0.85em" fontWeight={600} tooltip={person.name}>
          {person.name}
        </Text>

        {subtitle && (
          <Text preset="sub-text" fontSize="0.75em">
            {subtitle}
          </Text>
        )}
      </View>

      {isEnd && <CastPhoto path={person.imagePath} />}
    </View>
  ),
);
