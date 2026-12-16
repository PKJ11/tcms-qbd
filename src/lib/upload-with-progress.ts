// Upload a FormData body with real progress reporting.
//
// fetch() cannot report upload progress, and an un-caught fetch rejection
// (dropped connection, server reset, timeout) leaves the caller's UI frozen.
// XMLHttpRequest exposes upload.onprogress, and this wrapper always settles:
// it never rejects, so callers get one result object to branch on.

export interface UploadResponse<T = Record<string, unknown>> {
  ok:     boolean
  status: number          // 0 when the request never got an HTTP response
  data:   T & { message?: string }
}

export function uploadWithProgress<T = Record<string, unknown>>(
  url:         string,
  body:        FormData,
  onProgress?: (percent: number) => void,
): Promise<UploadResponse<T>> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)

    const fail = (message: string) =>
      resolve({ ok: false, status: 0, data: { message } as T & { message?: string } })

    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          onProgress(Math.round((e.loaded / e.total) * 100))
        }
      }
    }

    xhr.onload = () => {
      let data: T & { message?: string }
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        // Non-JSON reply, e.g. an HTML error page from the server or a proxy
        data = {
          message: xhr.status === 413
            ? 'The file is too large for the server to accept.'
            : `Upload failed (server returned status ${xhr.status}).`,
        } as T & { message?: string }
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data })
    }

    xhr.onerror   = () => fail('Upload failed: the connection to the server was lost. Please check your network and try again.')
    xhr.ontimeout = () => fail('Upload timed out. Please try again.')
    xhr.onabort   = () => fail('Upload was cancelled.')

    xhr.send(body)
  })
}
