// Captures are large base64 strings. Share pending reads and retain only a
// small recent set, bounded by both entry count and string bytes (UTF-16).
export class CaptureCache {
  private entries = new Map<string, { promise: Promise<string>; bytes: number }>();
  private bytes = 0;

  constructor(private readonly read: (path: string) => Promise<string>, private readonly maxEntries = 8, private readonly maxBytes = 8 * 1024 * 1024) {}

  get(path: string): Promise<string> {
    const old = this.entries.get(path);
    if (old) {
      this.entries.delete(path);
      this.entries.set(path, old);
      return old.promise;
    }
    const entry = { promise: Promise.resolve(""), bytes: 0 };
    entry.promise = this.read(path).then((value) => {
      if (this.entries.get(path) === entry) {
        entry.bytes = value.length * 2;
        this.bytes += entry.bytes;
        this.trim();
      }
      return value;
    }, (error) => {
      if (this.entries.get(path) === entry) this.remove(path);
      throw error;
    });
    this.entries.set(path, entry);
    this.trim();
    return entry.promise;
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }

  private remove(path: string): void {
    this.bytes -= this.entries.get(path)?.bytes ?? 0;
    this.entries.delete(path);
  }

  private trim(): void {
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) this.remove(this.entries.keys().next().value!);
  }
}
