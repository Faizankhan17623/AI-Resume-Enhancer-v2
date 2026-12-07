// shared across all 12 templates sir, per 2026-12-07 audit — was copy-pasted byte-identical into
// every one of them
export const getInitials = (name) => {
  if (!name) return ''
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')
}
