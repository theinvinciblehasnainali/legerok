import { CheckCircle2, Eye } from "lucide-react";

interface MatchPreviewProps {
  total: number;
  matching: number;
  /** Records the trigger matches but the stop conditions silence. */
  silenced?: number;
  hasTrigger: boolean;
  /** Custom wording for the headline, given matching and total counts. */
  phrase?: (matching: number, total: number) => string;
}

/**
 * Live "what would this rule do right now?" summary, shared by all rule
 * kinds that are driven by conditions.
 */
export function MatchPreview({
  total,
  matching,
  silenced = 0,
  hasTrigger,
  phrase,
}: MatchPreviewProps) {
  const headline = phrase
    ? phrase(matching, total)
    : `Matches ${matching} of ${total} ${total === 1 ? "record" : "records"} right now`;
  return (
    <div className="flex items-start gap-2.5 rounded-xl border bg-muted/30 px-3 py-2.5 text-sm">
      {matching > 0 ? (
        <Eye className="size-4 mt-0.5 text-primary shrink-0" />
      ) : (
        <CheckCircle2 className="size-4 mt-0.5 text-muted-foreground shrink-0" />
      )}
      <div className="space-y-0.5">
        <p className="font-medium">
          {!hasTrigger ? "Add a condition to see a preview." : headline}
        </p>
        {hasTrigger && silenced > 0 && (
          <p className="text-xs text-muted-foreground">
            {silenced} more {silenced === 1 ? "record is" : "records are"}{" "}
            silenced by your stop conditions.
          </p>
        )}
      </div>
    </div>
  );
}
