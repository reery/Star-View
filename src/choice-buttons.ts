/** A labeled group of toggle buttons with one pressed, or all of them for null; each keeps its value under `key` in its dataset. */
export function choiceButtons(key: string, label: string, pressed: string | null, choices: readonly (readonly [value: string, name: string, title?: string])[]): HTMLElement {
  const group = Object.assign(document.createElement('span'), { className: 'unit-options graph-scale' })
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', label)
  group.append(...choices.map(([value, name, title]) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name })
    if (title) button.title = title
    button.dataset[key] = value
    button.setAttribute('aria-pressed', String(pressed === null || value === pressed))
    return button
  }))
  return group
}
