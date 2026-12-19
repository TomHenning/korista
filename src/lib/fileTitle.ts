/**
 * A file's name as shown in the app: without the extension, and with underscores as spaces
 * (files uploaded before names were kept as typed have underscores for spaces).
 */
export function fileTitle(filename: string): string {
  const dot = filename.lastIndexOf('.');
  const name = (dot > 0 ? filename.slice(0, dot) : filename).replaceAll('_', ' ').trim();
  return name || filename;
}
