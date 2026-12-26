// Only an unambiguous mailbox is usable as an address. A display name never proves identity.
export function mailboxOf(from: string): string {
  const line = from.trim();
  const address = line.match(/^[^<>\r\n]*<\s*([^<>\s]+)\s*>$/)?.[1] ?? line;
  return /^[^\s<>@",;]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address) ? address.toLowerCase() : "";
}
export function matchesSender(from: string, filter?: string): boolean {
  const wanted = filter?.trim().toLowerCase();
  if (!wanted) return true;
  const address = mailboxOf(from);
  if (wanted.includes("@") && !wanted.startsWith("@")) return !!address && address === mailboxOf(wanted);
  if (wanted.startsWith("@") || /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(wanted)) return !!address && address.split("@")[1] === wanted.replace(/^@/, "");
  return from.toLowerCase().includes(wanted);
}
