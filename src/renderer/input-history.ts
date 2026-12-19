// Previously submitted entries, walked with Up/Down. Position `entries.length` is the draft
// being typed; it's kept while browsing and restored when walking back down to it.
export class InputHistory {
  private readonly entries: string[];
  private position: number;
  private draft = '';

  // `entries`: saved history to start from, oldest first.
  constructor(entries: string[] = []) {
    this.entries = [...entries];
    this.position = this.entries.length;
  }

  snapshot(): string[] {
    return [...this.entries];
  }

  // Replaces `secret` with `mask` in every entry (pair()'s secret).
  redact(secret: string, mask: string): void {
    for (const [i, entry] of this.entries.entries()) this.entries[i] = entry.replaceAll(secret, mask);
  }

  push(code: string): void {
    if (this.entries.at(-1) !== code) this.entries.push(code);
    this.position = this.entries.length;
    this.draft = '';
  }

  // The older entry to show, or undefined at the oldest. `current` is the input's text.
  previous(current: string): string | undefined {
    return this.move(-1, current);
  }

  // The newer entry (or the draft) to show, or undefined at the draft.
  next(current: string): string | undefined {
    return this.move(1, current);
  }

  private move(step: number, current: string): string | undefined {
    const position = this.position + step;
    if (position < 0 || position > this.entries.length) return undefined;
    if (this.position === this.entries.length) this.draft = current;
    this.position = position;
    return position === this.entries.length ? this.draft : this.entries[position];
  }
}
