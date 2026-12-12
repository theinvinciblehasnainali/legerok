import { useEffect, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { ProviderGuide } from "../guides";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";

type PlaybackState = "playing" | "paused" | "ended";

interface ProviderGuideModalProps {
  open: boolean;
  guide: ProviderGuide | null;
  onClose: () => void;
}

export function ProviderGuideModal({
  open,
  guide,
  onClose,
}: ProviderGuideModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [missingVideos, setMissingVideos] = useState<{ [src: string]: boolean }>(
    {}
  );
  const [playbackState, setPlaybackState] = useState<PlaybackState>("playing");
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open, guide?.provider]);

  useEffect(() => {
    setPlaybackState("playing");
  }, [stepIndex, open]);

  useEffect(() => {
    if (!open || !guide) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight") {
        setStepIndex((i) => Math.min(guide!.steps.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        setStepIndex((i) => Math.max(0, i - 1));
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, guide, onClose]);

  const totalSteps = guide?.steps.length ?? 0;
  const currentStep = guide?.steps[stepIndex];
  const isVideoMissing = currentStep
    ? Boolean(missingVideos[currentStep.videoSrc])
    : false;

  async function handleOpenExternal(url: string) {
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  function handleTogglePlayback() {
    const video = videoRef.current;
    if (!video) return;

    if (playbackState === "ended") {
      video.currentTime = 0;
      void video.play();
    } else if (video.paused) {
      void video.play();
    } else {
      video.pause();
    }
  }

  return (
    <Modal
      open={open && Boolean(guide)}
      onClose={onClose}
      zIndexClass="z-50"
      backdropClassName="bg-black/60 backdrop-blur-[2px]"
    >
      {guide && currentStep && (
        <Card className="w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">
        <CardHeader className="flex flex-row items-start justify-between gap-4 border-b pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle>{guide.title}</CardTitle>
              <span className="text-xs px-2 py-0.5 rounded-full bg-primary/15 text-primary font-medium">
                Step {stepIndex + 1} of {totalSteps}
              </span>
            </div>
            <CardDescription className="text-xs">
              {guide.subtitle}
            </CardDescription>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </CardHeader>

        <CardContent className="flex-1 overflow-y-auto space-y-5 pt-5">
          {/* Navigable 16:9 Video Carousel Stage */}
          <div className="relative flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={stepIndex === 0}
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              tooltip="Previous step"
              className="shrink-0"
            >
              <ChevronLeft className="size-4" />
            </Button>

            <div className="relative flex-1 aspect-video rounded-2xl overflow-hidden border border-border bg-muted/40 flex items-center justify-center">
              {isVideoMissing ? (
                <div className="p-6 text-center space-y-2 max-w-sm">
                  <Film className="size-8 mx-auto text-muted-foreground/50" />
                  <p className="text-sm font-medium text-foreground">
                    Video Clip Placeholder — Step {stepIndex + 1}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Drop your short clip at{" "}
                    <code className="px-1.5 py-0.5 rounded bg-muted text-foreground">
                      {currentStep.expectedFile}
                    </code>{" "}
                    and it will play here automatically.
                  </p>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    key={currentStep.videoSrc}
                    src={currentStep.videoSrc}
                    autoPlay
                    muted
                    playsInline
                    preload="auto"
                    onPlay={() => setPlaybackState("playing")}
                    onPause={() => {
                      if (
                        videoRef.current &&
                        !videoRef.current.ended
                      ) {
                        setPlaybackState("paused");
                      }
                    }}
                    onEnded={() => setPlaybackState("ended")}
                    onError={() =>
                      setMissingVideos((prev) => ({
                        ...prev,
                        [currentStep.videoSrc]: true,
                      }))
                    }
                    className="w-full h-full object-contain bg-black"
                  />

                  <Tooltip
                    content={
                      playbackState === "playing"
                        ? "Pause"
                        : playbackState === "ended"
                          ? "Replay"
                          : "Play"
                    }
                    side="top"
                    className="absolute bottom-3 right-3"
                  >
                    <button
                      type="button"
                      onClick={handleTogglePlayback}
                      aria-label={
                        playbackState === "playing"
                          ? "Pause video"
                          : playbackState === "ended"
                            ? "Replay video"
                            : "Play video"
                      }
                      className="size-9 rounded-full bg-black/70 hover:bg-black/85 text-white flex items-center justify-center shadow-md backdrop-blur-sm transition-colors"
                    >
                      {playbackState === "playing" ? (
                        <Pause className="size-4" />
                      ) : playbackState === "ended" ? (
                        <RotateCcw className="size-4" />
                      ) : (
                        <Play className="size-4 ml-0.5" />
                      )}
                    </button>
                  </Tooltip>
                </>
              )}
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={stepIndex === totalSteps - 1}
              onClick={() =>
                setStepIndex((i) => Math.min(totalSteps - 1, i + 1))
              }
              tooltip="Next step"
              className="shrink-0"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          {/* Written Instructions for Current Step */}
          <div className="rounded-2xl border bg-muted/20 p-4 space-y-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold">
                {stepIndex + 1}. {currentStep.title}
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {currentStep.description}
              </p>
            </div>

            {currentStep.actionLabel && currentStep.actionUrl && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleOpenExternal(currentStep.actionUrl!)}
              >
                <ExternalLink className="size-3.5" />
                {currentStep.actionLabel}
              </Button>
            )}
          </div>
        </CardContent>

        <CardFooter className="flex items-center justify-between border-t pt-4">
          {/* Step Progress Dots */}
          <div className="flex items-center gap-1.5">
            {guide.steps.map((s, idx) => (
              <button
                key={s.title}
                type="button"
                aria-label={`Go to step ${idx + 1}`}
                onClick={() => setStepIndex(idx)}
                className={`h-2 rounded-full transition-all ${
                  idx === stepIndex
                    ? "w-6 bg-primary"
                    : "w-2 bg-muted-foreground/30 hover:bg-muted-foreground/50"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={stepIndex === 0}
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            >
              <ChevronLeft className="size-4" />
              Back
            </Button>
            {stepIndex < totalSteps - 1 ? (
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  setStepIndex((i) => Math.min(totalSteps - 1, i + 1))
                }
              >
                Next
                <ChevronRight className="size-4" />
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={onClose}>
                Done
              </Button>
            )}
          </div>
        </CardFooter>
      </Card>
      )}
    </Modal>
  );
}
