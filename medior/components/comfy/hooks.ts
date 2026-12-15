import { useEffect, useRef, useState } from "react";
import { toast } from "medior/utils/client";
import { MomoMediaReference } from "medior/utils/common";
import { rpc } from "medior/utils/server";

export const useClock = (isTicking: boolean) => {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!isTicking) return;

    const interval = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(interval);
  }, [isTicking]);

  return now;
};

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

export const useComfyMedia = (route: string, isWanted = true) => {
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [path, setPath] = useState<string>(null);

  const retry = () => setAttempt(attempt + 1);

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

export const useFullscreen = () => {
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isFullscreenRef = useRef(false);

  isFullscreenRef.current = isFullscreen;

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) setIsFullscreen(false);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      if (isFullscreenRef.current && document.fullscreenElement) exitFullscreen();
    };
  }, []);

  const exitFullscreen = async () => {
    try {
      await document.exitFullscreen();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const toggleFullscreen = async () => {
    if (isFullscreen) await exitFullscreen();
    else {
      try {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } catch (error) {
        toast.error(error.message);
      }
    }
  };

  return { isFullscreen, toggleFullscreen };
};
