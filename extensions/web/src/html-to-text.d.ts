declare module 'html-to-text' {
  export interface HtmlToTextSelector {
    selector: string
    format: string
  }

  export interface HtmlToTextOptions {
    wordwrap?: number | false
    selectors?: readonly HtmlToTextSelector[]
  }

  export function convert(html: string, options?: HtmlToTextOptions): string
}
