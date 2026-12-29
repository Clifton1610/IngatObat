/**
 * Shrink a photo in the browser before upload: at most 1600 px on the long
 * side, re-encoded as JPEG. Re-encoding also drops EXIF metadata such as the
 * GPS location of where the photo was taken.
 */
export async function photoToJpegDataUrl(file: File, maxSide = 1600, quality = 0.85): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("File bukan gambar.");
  if (file.size > 25 * 1024 * 1024) throw new Error("Foto terlalu besar (maks. 25 MB).");
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    source = await new Promise<HTMLImageElement>((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Foto tidak bisa dibuka. Coba format JPG atau PNG.")); };
      img.src = url;
    });
  }
  const w = source.width;
  const h = source.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser tidak mendukung pemrosesan foto.");
  ctx.fillStyle = "#fff"; // transparent PNG screenshots -> white, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if ("close" in source) source.close();
  return canvas.toDataURL("image/jpeg", quality);
}
