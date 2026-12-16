/**
 * The address a sign-in failure or a sign-in limit counts against (security review 16.12 №2): IPv4 as is, IPv4-mapped
 * IPv6 (`::ffff:1.2.3.4`, `::ffff:102:304`) as its IPv4 address, other IPv6 by its /64 network (one customer's whole
 * block, so new addresses from it do not reset the count), 'unknown' when there is none.
 */
export function failureAddress(ip: string | undefined | null): string {
  if (!ip) return 'unknown'
  const v6 = ip.trim().toLowerCase().replace(/%.*$/, '')
  if (!v6.includes(':')) return v6
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(v6)
  if (dotted && /^(0*:)*:?ffff:$/.test(dotted[1].replace(/^::/, ':'))) return dotted[2]
  const [head, tail] = v6.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = (tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]).map((g) => parseInt(g || '0', 16) || 0)
  if (groups.length === 8 && groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.')
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}::/64`
}
