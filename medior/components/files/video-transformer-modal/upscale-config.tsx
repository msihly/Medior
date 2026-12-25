import { useEffect, useState } from "react";
import { Card, Comp, Settings, View } from "medior/components";
import { useStores } from "medior/store";
import { makeClasses, useCancellableLoad } from "medior/utils/client";
import { UPSCALE_EXTS, UPSCALE_SCALES } from "medior/utils/common";
import { ConfigKey, rpc } from "medior/utils/server";

const MODE_OPTIONS = [
  { label: "Copy", value: "copy" },
  { label: "Replace", value: "replace" },
];

const SCALE_KEY = "file.upscale.scale" as ConfigKey;

const SCALE_OPTIONS = UPSCALE_SCALES.map((scale) => ({ label: `×${scale}`, value: String(scale) }));

export const UpscaleConfig = Comp(() => {
  const stores = useStores();
  const settings = stores.home.settings;

  const { css } = useClasses(null);

  const load = useCancellableLoad();

  const [models, setModels] = useState<string[]>([]);
  const [vaes, setVaes] = useState<string[]>([]);

  const ext = settings.getConfigByKey<string>("file.upscale.imageExt");
  const imageExts = settings.getConfigByKey<string[]>("file.imageExts");
  const model = settings.getConfigByKey<string>("file.upscale.model");
  const vae = settings.getConfigByKey<string>("file.upscale.vae");

  const extOptions = UPSCALE_EXTS.filter((value) => value === ext || imageExts.includes(value)).map(
    (value) => ({ label: value.toUpperCase(), value }),
  );

  useEffect(() => {
    load.run(async (signal) => {
      const res = await rpc.listUpscaleModels();
      signal.throwIfAborted();

      if (res.success) {
        setModels(res.data.models);
        setVaes(res.data.vaes);
      }
    });
  }, []);

  const handleScaleChange = (value: string) => settings.update({ [SCALE_KEY]: Number(value) });

  return (
    <Card header="Upscale">
      <View row wrap="wrap" spacing="0.5rem" className={css.fields}>
        <Settings.Dropdown
          header="Scale"
          configKey={SCALE_KEY}
          options={SCALE_OPTIONS}
          value={String(settings.getConfigByKey<number>(SCALE_KEY))}
          setValue={handleScaleChange}
          width="8rem"
          dense
        />

        <Settings.NumInput
          header="Creativity"
          configKey="file.upscale.creativity"
          minValue={0}
          maxValue={8}
          dense
        />

        <Settings.Dropdown
          header="Mode"
          configKey="file.upscale.mode"
          options={MODE_OPTIONS}
          width="8rem"
          dense
        />

        <Settings.Dropdown
          header="Output Format"
          configKey="file.upscale.imageExt"
          options={extOptions}
          width="8rem"
          dense
        />

        <Settings.NumInput
          header="JPG Quality"
          configKey="file.upscale.imageJpgQuality"
          disabled={ext === "png"}
          minValue={1}
          maxValue={100}
          dense
        />

        <Settings.Dropdown
          header="Model"
          configKey="file.upscale.model"
          options={getFileOptions(models, model)}
          width="20rem"
          dense
        />

        <Settings.Dropdown
          header="VAE"
          configKey="file.upscale.vae"
          options={getFileOptions(vaes, vae)}
          width="20rem"
          dense
        />
      </View>
    </Card>
  );
});

const getFileOptions = (names: string[], selected: string) =>
  [...new Set([...(selected ? [selected] : []), ...names])]
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ label: name, value: name }));

const useClasses = makeClasses({
  fields: {
    rowGap: "0.5rem",
  },
});
