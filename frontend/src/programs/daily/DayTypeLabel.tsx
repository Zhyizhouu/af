export function DayTypeLabel({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="self-start rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs">{text}</p>;
}
