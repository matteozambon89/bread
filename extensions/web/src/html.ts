import { convert } from 'html-to-text'

// Not a trust boundary. The model still receives the page text.
export function htmlToText(source: string, maxChars: number): string {
  const text = convert(source, {
    wordwrap: false,
    selectors: [
      { selector: 'script', format: 'skip' },
      { selector: 'style', format: 'skip' },
    ],
  })
  return text.slice(0, maxChars)
}
