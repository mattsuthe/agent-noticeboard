// Use the available window, including when a wide device shows a compact pane.
export function contentInset(width: number, fontScale = 1) {
  const edge = width < 375 || fontScale > 1.25 ? 12 : 20;
  return Math.max(edge, Math.round((width - 680) / 2));
}

export function screenLayout(width: number, fontScale: number) {
  const paddingHorizontal = contentInset(width, fontScale);
  const available = width - 2 * paddingHorizontal;
  return {
    content: { paddingHorizontal },
    compact: available / fontScale < 340,
    wrapTabs: available / fontScale < 280,
    cameraHeight: Math.min(350, available),
  };
}
