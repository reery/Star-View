/** A link in generated Info text: `[label](kind:target)`, or `[label](tool)`. Splitting by it puts the links at the odd indices. */
export const INFO_LINK = /(\[[^\]]+\]\([a-z]+(?::[^)]+)?\))/

export const infoLink = (label: string, reference: string) => `[${label}](${reference})`

/** Splits text into plain parts and links, each with its label and reference. */
export function parseInfoLinks(text: string): (string | { label: string; reference: string })[] {
  return text.split(INFO_LINK).map((part, index) => {
    if (index % 2 === 0) return part
    const separator = part.lastIndexOf('](')
    return { label: part.slice(1, separator), reference: part.slice(separator + 2, -1) }
  })
}
