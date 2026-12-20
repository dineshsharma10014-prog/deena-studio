/**
 * Deena Studio — save generated media to the user's device.
 *
 * Web/PWA limitation: browsers cannot silently write to the Android Gallery.
 * This helper downloads a user-selected output after an explicit tap. On Android
 * Chrome it normally appears in Downloads; the user can then save/move it to
 * Gallery/Photos. Native Android builds should use MediaStore for direct Gallery
 * insertion after the appropriate user action and permissions.
 */
export async function downloadToDevice({ url, filename = 'deena-studio-output', mimeType } = {}) {
  if (!url || typeof url !== 'string') throw new Error('A media URL is required.');
  const response = await fetch(url, { mode: 'cors' });
  if (!response.ok) throw new Error('Could not download this media. Please try again.');
  const blob = await response.blob();
  const type = mimeType || blob.type || 'application/octet-stream';
  const extension = type.includes('video') ? 'mp4'
    : type.includes('audio') ? 'mp3'
    : type.includes('png') ? 'png'
    : type.includes('jpeg') ? 'jpg'
    : 'bin';
  const safeName = String(filename).replace(/[^a-z0-9._-]+/gi, '-').slice(0, 80) || 'deena-studio-output';
  const objectUrl = URL.createObjectURL(new Blob([blob], { type }));
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = safeName.includes('.') ? safeName : `${safeName}.${extension}`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  return { downloaded: true, filename: link.download, bytes: blob.size, mimeType: type };
}

/**
 * Prefer native share sheet when supported so the user can choose Photos/Gallery
 * or another destination. Must be called from a direct user gesture.
 */
export async function shareToDevice({ url, filename = 'deena-studio-output' } = {}) {
  if (!url || typeof url !== 'string') throw new Error('A media URL is required.');
  const response = await fetch(url, { mode: 'cors' });
  if (!response.ok) throw new Error('Could not load this media.');
  const blob = await response.blob();
  const ext = blob.type.includes('video') ? 'mp4' : blob.type.includes('audio') ? 'mp3' : 'jpg';
  const file = new File([blob], filename.includes('.') ? filename : `${filename}.${ext}`, { type: blob.type || 'application/octet-stream' });
  if (navigator.canShare?.({ files: [file] }) && navigator.share) {
    await navigator.share({ files: [file], title: 'Deena Studio export' });
    return { shared: true };
  }
  return downloadToDevice({ url, filename, mimeType: blob.type });
}
