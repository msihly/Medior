export type NativeWorkerProgress<Detail = never> = (
  message: string,
  percent?: number,
  detail?: Detail,
) => void;

export const registerNativeWorker = <Input, Output, Detail = never>(
  handler: (input: Input, onProgress: NativeWorkerProgress<Detail>) => Promise<Output>,
) => {
  process.on("disconnect", () => process.exit(1));

  process.on("message", async ({ id, input }: { id: string; input: Input }) => {
    try {
      const data = await handler(input, (message, percent, detail) =>
        process.send({ id, progress: { detail, message, percent } }),
      );

      process.send({ data, id });
    } catch (error) {
      process.send({ error: error?.message ?? String(error), id });
    }
  });
};
