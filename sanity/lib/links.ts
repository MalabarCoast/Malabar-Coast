export type PublicContentLink = {label: string; href: string; openInNewTab?: boolean; eyebrow?: string; description?: string}

export function isSafePublicHref(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const href = value.trim()
  if (!href || /[\\\u0000-\u001f\u007f]/.test(href)) return false
  if ((href.startsWith('/') && !href.startsWith('//')) || href.startsWith('#')) return true
  if (/^(mailto|tel):[^\s]+$/i.test(href)) return true

  try {
    return new URL(href).protocol === 'https:'
  } catch {
    return false
  }
}

export function sanitisePublicLink(value: Partial<PublicContentLink> | null | undefined): PublicContentLink | undefined {
  if (!value || typeof value.label !== 'string' || !value.label.trim() || !isSafePublicHref(value.href)) return undefined
  let href = value.href.trim()
  if (href.startsWith('/') || href.startsWith('https://')) {
    const url = new URL(href, 'https://www.malabarcoast.co.uk')
    if (['malabarcoast.co.uk', 'www.malabarcoast.co.uk'].includes(url.hostname)) {
      const pathname = url.pathname.replace(/\/+$/, '') || '/'
      if (pathname === '/$' || pathname === '/%24') return undefined
      href = `${pathname.toLowerCase() === '/payments-payments' ? '/payments' : pathname}${url.search}${url.hash}`
    }
  }
  return {
    label: value.label.trim(),
    href,
    openInNewTab: value.openInNewTab === true,
    eyebrow: typeof value.eyebrow === 'string' && value.eyebrow.trim() ? value.eyebrow.trim() : undefined,
    description: typeof value.description === 'string' && value.description.trim() ? value.description.trim() : undefined,
  }
}

// Social apps show a 1200 × 630 card and skip very large files, so ask the Sanity CDN for
// that size. Square or portrait artwork, such as the logo, is centred on the brand
// background instead of being cropped.
export function sharingImageUrl(value: string) {
  const [, width, height] = value.match(/-(\d+)x(\d+)\.\w+(?:\?|$)/) || []
  const landscape = Number(width) / Number(height) >= 1.3
  return withSanityImageOptions(value, {w: '1200', h: '630', fm: 'jpg', q: '82', ...(landscape ? {fit: 'crop'} : {fit: 'fill', bg: '071310'})})
}

// For CSS backgrounds, which cannot go through next/image.
export function backgroundImageUrl(value: string, width: number) {
  return withSanityImageOptions(value, {w: String(width), fit: 'max', auto: 'format', q: '78'})
}

function withSanityImageOptions(value: string, options: Record<string, string>) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return value
  }
  if (url.hostname !== 'cdn.sanity.io') return value
  for (const [name, option] of Object.entries(options)) url.searchParams.set(name, option)
  return url.toString()
}
