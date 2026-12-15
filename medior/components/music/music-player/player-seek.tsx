import { useState } from "react";
import { Comp, Slider, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { dayjs, Fmt } from "medior/utils/common";
import { PlayerSizeProps } from "./player-size";

const formatCompactTime = (seconds: number) => {
  const time = dayjs.duration(seconds, "s");

  return time.asHours() >= 1
    ? `${Math.floor(time.asHours())}:${time.format("mm:ss")}`
    : time.format("m:ss");
};

export const PlayerSeek = Comp(({ isCompact = false }: PlayerSizeProps) => {
  const stores = useStores();
  const store = stores.music.player;

  const { css } = useClasses(null);

  const [dragTime, setDragTime] = useState<number>(null);

  const time = dragTime ?? Math.min(store.currentTime, store.duration);
  const formatTime = isCompact ? formatCompactTime : Fmt.duration;
  const fontSize = isCompact ? "0.75rem" : "0.85em";
  const timeWidth = isCompact ? `${formatCompactTime(store.duration).length}ch` : "4.5rem";

  const handleCommit = (value: number) => {
    setDragTime(null);
    store.seek(value);
  };

  return (
    <View row flex={1} align="center" minWidth={0} spacing="0.6rem">
      <Text
        flex="none"
        width={timeWidth}
        textAlign="right"
        color={colors.custom.lightGrey}
        fontSize={fontSize}
        className={css.time}
      >
        {formatTime(time)}
      </Text>

      <Slider
        value={time}
        min={0}
        max={store.duration || 1}
        step={0.1}
        setValue={setDragTime}
        onCommit={handleCommit}
        color={store.coverTheme?.accent}
        flex={1}
      />

      <Text
        flex="none"
        width={timeWidth}
        color={colors.custom.lightGrey}
        fontSize={fontSize}
        className={css.time}
      >
        {formatTime(store.duration)}
      </Text>
    </View>
  );
});

const useClasses = makeClasses({
  time: {
    fontVariantNumeric: "tabular-nums",
  },
});
