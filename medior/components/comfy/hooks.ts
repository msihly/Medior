import { useEffect, useState } from "react";
import { MomoMediaReference } from "medior/utils/common";
import { rpc } from "medior/utils/server";

/** The time now, advancing every second while a clock is shown, so live durations count up between queue updates. */
export const useClock = (isTicking: boolean) => {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!isTicking) return;

    const interval = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(interval);
  }, [isTicking]);

  return now;
};

/**
 * A job's input or output file from ComfyUI's folders, downloaded once it's wanted and again for each version of the job, to show without Medior having it.
 * The version changes when the file may have, such as the job's last update or revision.
 */
export const useComfyFile = ({
  isWanted,
  jobId,
  media,
  version,
}: {
  isWanted: boolean;
  jobId: string;
  media: MomoMediaReference;
  version: number;
}) => {
  const [error, setError] = useState("");
  const [path, setPath] = useState<string>(null);

  const key = media
    ? `${jobId}/${version}/${media.type}/${media.subfolder}/${media.filename}`
    : null;

  useEffect(() => {
    setError("");
    setPath(null);

    if (!key || !isWanted) return;

    let isCancelled = false;

    (async () => {
      const res = await rpc.getMomoFile({
        jobId,
        media: { filename: media.filename, subfolder: media.subfolder, type: media.type },
        version,
      });
      if (isCancelled) return;

      if (!res.success) setError(res.error);
      else setPath(res.data);
    })();

    return () => {
      isCancelled = true;
    };
  }, [key, isWanted]);

  return { error, path };
};

/**
 * A job's input thumbnail or SAM mask preview, downloaded from ComfyUI once it's wanted, and again on retry.
 * momo-minimax defers thumbnails while ComfyUI is busy, so a pending one is asked for again when ComfyUI says to.
 */
export const useComfyMedia = (route: string, isWanted = true) => {
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [path, setPath] = useState<string>(null);

  const retry = () => setAttempt(attempt + 1);

  // Each load shows nothing of the previous one's media or error while it runs.
  useEffect(() => {
    setError("");
    setIsPending(false);
    setPath(null);

    if (!route || !isWanted) return;

    let isCancelled = false;
    let retryTimer: ReturnType<typeof setTimeout>;

    const load = async () => {
      const res = await rpc.getMomoMedia({ route });
      if (isCancelled) return;

      if (!res.success) {
        setError(res.error);
        setIsPending(false);
      } else if (res.data.isPending) {
        setIsPending(true);
        retryTimer = setTimeout(load, res.data.retryAfter * 1000);
      } else {
        setError("");
        setIsPending(false);
        setPath(res.data.path);
      }
    };

    load();

    return () => {
      isCancelled = true;
      clearTimeout(retryTimer);
    };
  }, [attempt, route, isWanted]);

  return { error, isPending, path, retry };
};
