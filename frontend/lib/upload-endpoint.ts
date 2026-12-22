/**
 * The TUS upload target the API returns is an absolute provider URL (Bunny) or, with the local video driver in
 * development, a path on this site. tus-js-client needs an absolute URL, so resolve a path against the page origin.
 */
export const resolveUploadEndpoint = (endpoint: string, origin: string): string => new URL(endpoint, origin).toString();
