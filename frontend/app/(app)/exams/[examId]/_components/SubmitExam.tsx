import { Loader2, Send } from "lucide-react";
import { ConfirmDialog } from "@/components/custom/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { errorMessage } from "./sendAnswers";

interface Props {
  disabled: boolean;
  busy: boolean;
  /** The window has closed, or the sheet already went by itself: nothing is left to ask. */
  closed: boolean;
  questions: number;
  unanswered: number;
  /** Rejects when the sheet was not accepted. */
  onSubmit: () => Promise<void>;
}

/** An exam is sent once, so the button asks first and says what is still empty. */
export function SubmitExam({ disabled, busy, closed, questions, unanswered, onSubmit }: Props) {
  const button = (
    <Button disabled={disabled} size="lg" className="w-full sm:w-auto">
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
      Submit exam
    </Button>
  );
  // Leaving out the dialog also closes one that is open when time runs out.
  if (closed) return button;

  return (
    <ConfirmDialog
      trigger={button}
      title="Submit your exam?"
      description={
        <>
          {unanswered > 0 && (
            <p className="font-medium text-foreground">
              {unanswered} of {questions} questions {unanswered === 1 ? "has" : "have"} no answer.
            </p>
          )}
          <p>You can submit once and cannot change your answers afterwards.</p>
        </>
      }
      confirmLabel="Submit answers"
      destructive={false}
      onConfirm={onSubmit}
      describeError={errorMessage}
      fallbackError="Could not submit. Try again."
    />
  );
}
