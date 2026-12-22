// The Chat card's pictures of spec documents (backend: domains/spec/preview.rs
// asks with spec-preview-request): drawn here one at a time and saved to the
// workspace's .jarwo/previews, where the PC chat and the phone read them.
import type { Store } from "@app/state/store";

/** `draw` makes the base64 PNG (components/doc-picture). */
export function bindSpecPreviews(store: Store, draw: (markdown: string, title: string, file: string) => Promise<string>): void {
  const backend = store.backend;
  let queue = Promise.resolve();
  backend.onSpecPreview((r) => {
    queue = queue.then(async () => {
      try {
        await backend.previewSave(r.root, r.stem, await draw(r.markdown, r.title, r.file));
      } catch {
        // Asked again on a later transcript (domains/spec/preview.rs).
      }
    });
  });
}
