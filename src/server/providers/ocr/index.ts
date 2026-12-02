/**
 * Reads text out of photos so phone numbers painted on walls or typed on images
 * can be caught (see moderateMediaText). Candidates for production: Google Cloud
 * Vision, AWS Textract, or tesseract.js in a background worker.
 *
 * Until one is configured, `none` returns no text: photos are accepted, and the
 * listing text guard + strikes still apply. Choosing a real OCR is a launch item.
 */
export interface OcrProvider {
  readonly name: string;
  extractText(image: Buffer): Promise<string>;
}

export class NoOcr implements OcrProvider {
  readonly name = "none";
  async extractText(): Promise<string> {
    return "";
  }
}

/** Test double: returns whatever text is queued. */
export class FakeOcr implements OcrProvider {
  readonly name = "fake";
  next = "";
  async extractText(): Promise<string> {
    const t = this.next;
    this.next = "";
    return t;
  }
}

const store = globalThis as unknown as { __citeOcr?: OcrProvider };

export function getOcr(): OcrProvider {
  return (store.__citeOcr ??= new NoOcr());
}

export function setOcr(p: OcrProvider) {
  store.__citeOcr = p;
}
