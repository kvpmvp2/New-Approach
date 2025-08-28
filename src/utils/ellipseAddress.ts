export function ellipseAddress(addr?: string | null, width = 6) {
  if (!addr) return ''
  if (addr.length <= width * 2) return addr
  return `${addr.slice(0, width)}…${addr.slice(-width)}`
}
