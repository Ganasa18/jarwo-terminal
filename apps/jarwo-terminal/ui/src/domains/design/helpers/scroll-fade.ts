// A scroll area without a scrollbar (the editor's side columns, as in Figma):
// its top or bottom edge fades while there is more to scroll to, so the owner
// still sees that it scrolls. Styles: .dw-fade in components/design-page/chrome.css.
export function scrollFade(box: HTMLElement): void {
  const mark = () => {
    box.classList.toggle("fade-top", box.scrollTop > 2);
    box.classList.toggle("fade-bottom", box.scrollTop + box.clientHeight < box.scrollHeight - 2);
  };
  box.classList.add("dw-fade");
  box.addEventListener("scroll", mark, { passive: true });
  new ResizeObserver(mark).observe(box);
  new MutationObserver(() => requestAnimationFrame(mark)).observe(box, { childList: true, subtree: true });
}
