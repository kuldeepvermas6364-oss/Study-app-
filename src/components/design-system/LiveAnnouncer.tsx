interface LiveAnnouncerProps {
  politeMessage: string;
  assertiveMessage?: string;
}

export function LiveAnnouncer({ politeMessage, assertiveMessage = '' }: LiveAnnouncerProps) {
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {politeMessage}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {assertiveMessage}
      </div>
    </>
  );
}
