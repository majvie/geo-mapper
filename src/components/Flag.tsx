/** Flag images, because Windows shows country letters instead of flag emojis. */
const FILES = import.meta.glob<string>('/node_modules/flag-icons/flags/4x3/??.svg', {
  query: '?url&no-inline', import: 'default', eager: true,
})
const flagUrl = (code: string) => FILES[`/node_modules/flag-icons/flags/4x3/${code.toLowerCase()}.svg`]

export function preloadFlag(code: string) {
  new Image().src = flagUrl(code)
}

export function Flag({ code, alt = '' }: { code: string; alt?: string }) {
  return <img className="flag" src={flagUrl(code)} alt={alt} width={24} height={18} />
}
