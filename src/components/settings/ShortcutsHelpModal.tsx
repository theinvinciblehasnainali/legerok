import { APP_SHORTCUT_GROUPS } from "@/lib/shortcuts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { Keyboard, X } from "lucide-react";

interface ShortcutsHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsHelpModal({ open, onClose }: ShortcutsHelpModalProps) {
  return (
    <Modal open={open} onClose={onClose} zIndexClass="z-50">
      <Card className="w-full max-w-lg max-h-[85vh] flex flex-col shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between border-b pb-3 shrink-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Keyboard className="size-4 text-primary" />
            Keyboard Shortcuts
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            tooltip="Close"
          >
            <X className="size-4" />
          </Button>
        </CardHeader>

        <CardContent className="overflow-y-auto py-4 space-y-5">
          {APP_SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.title}
              </h3>
              <div className="divide-y rounded-xl border border-border bg-muted/20">
                {group.items.map((item) => (
                  <div
                    key={`${group.title}-${item.description}`}
                    className="flex items-center justify-between gap-4 px-3 py-2 text-sm"
                  >
                    <span className="text-foreground/90">
                      {item.description}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-md border border-border bg-background text-[11px] font-mono font-medium text-foreground shadow-2xs"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </Modal>
  );
}
