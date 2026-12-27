export function formatTimecode(us: number): string {
  const ms = Math.floor(us / 1000);
  const fraction =
    us % 1000 === 0
      ? String(ms % 1000).padStart(3, "0")
      : String(us % 1_000_000).padStart(6, "0");
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor(ms / 60_000) % 60;
  const seconds = Math.floor(ms / 1000) % 60;
  return (
    [hours, minutes, seconds]
      .map((value) => String(value).padStart(2, "0"))
      .join(":") +
    "." +
    fraction
  );
}
