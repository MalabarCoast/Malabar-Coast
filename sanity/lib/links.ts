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
