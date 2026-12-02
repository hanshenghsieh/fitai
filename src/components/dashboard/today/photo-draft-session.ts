/** Owns the one preview URL and the asynchronous work for the visible photo. */
export class PhotoDraftSession {
  private pending?: AbortController
  private previewUrl?: string

  start(): AbortSignal {
    this.pending?.abort()
    this.pending = new AbortController()
    return this.pending.signal
  }

  adoptPreview(request: AbortSignal, url: string): boolean {
    if (request.aborted) {
      if (url) URL.revokeObjectURL(url)
      return false
    }
    this.releasePreview()
    this.previewUrl = url
    return true
  }

  discard(): void {
    this.pending?.abort()
    this.pending = undefined
    this.releasePreview()
  }

  private releasePreview(): void {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl)
    this.previewUrl = undefined
  }
}
