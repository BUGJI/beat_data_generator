/** Pick the child button under a delegated glass button click. */
export function pickDelegatedButton(
  buttons: Iterable<HTMLElement>,
  clientX: number | undefined,
  clientY: number | undefined,
): HTMLElement | null {
  if (clientX === undefined || clientY === undefined) return null;
  for (const button of buttons) {
    const r = button.getBoundingClientRect();
    if (
      clientX >= r.left &&
      clientX <= r.right &&
      clientY >= r.top &&
      clientY <= r.bottom
    ) {
      return button;
    }
  }
  return null;
}
